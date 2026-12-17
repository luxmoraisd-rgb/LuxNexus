import random
import re
from datetime import datetime, timezone
from bson import ObjectId
from django.db import transaction
from django.db.models import Q
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from gridfs import GridFSBucket
from gridfs.errors import NoFile

from AppCore.Auth.role_permissions import (
    get_effective_role,
    RoleCapabilityPermission,
    RoleModulePermission,
)
from AppCore.Inbox.notifications import notify_project_created
from ..db import get_database, get_projects_collection
from ..models import serialize_project
from ..serializers.serializer import ProjectSerializer
from ...project_access import (
    exclude_trashed_project_sprints,
    exclude_trashed_project_tasks,
    get_accessible_projects,
    is_project_admin,
    project_is_trashed,
    project_member_identities,
    project_is_assigned_to,
    require_admin,
    require_project_access,
    require_project_management_access,
)


def get_query_id(pk):
    """Attempt to parse pk into an ObjectId or return string."""
    if not pk:
        return None
    if ObjectId.is_valid(pk):
        return ObjectId(pk)
    return str(pk)


def _active_project_query(query):
    return {"$and": [query, {"deleted_at": None}]}


def validate_project_members(member_ids):
    invalid_ids = [member_id for member_id in member_ids if not ObjectId.is_valid(member_id)]
    if invalid_ids:
        raise ValidationError({"members": ["Select valid app members."]})

    object_ids = [ObjectId(member_id) for member_id in member_ids]
    existing_ids = {
        str(user["_id"])
        for user in get_database().users.find(
            {"_id": {"$in": object_ids}},
            {"_id": 1},
        )
    }
    if existing_ids != set(member_ids):
        raise ValidationError({"members": ["One or more selected members do not exist."]})


def _member_identities(user):
    return {
        str(value).strip().casefold()
        for value in (
            user.get("_id"),
            user.get("employee_id"),
            user.get("email"),
            user.get("username"),
        )
        if value
    }


def _assignment_identities(value):
    if isinstance(value, dict):
        return {
            identity
            for key in (
                "id", "_id", "user_id", "userId", "member_id", "memberId",
                "employee_id", "employeeId", "email", "username", "name",
                "full_name", "fullName", "user", "member", "employee",
            )
            for identity in _assignment_identities(value.get(key))
        }
    if isinstance(value, (list, tuple, set)):
        return {
            identity
            for item in value
            for identity in _assignment_identities(item)
        }
    return {str(value).strip().casefold()} if value else set()


def _serialize_member(user):
    return {
        "id": str(user.get("_id", "")),
        "name": " ".join(
            part.strip()
            for part in (user.get("first_name", ""), user.get("last_name", ""))
            if part and part.strip()
        ) or user.get("username", ""),
        "email": user.get("email", ""),
        "employee_id": user.get("employee_id", ""),
        "role": user.get("role", "user"),
        "department": user.get("department", ""),
        "job_title": user.get("job_title", user.get("jobTitle", "")),
    }


def delete_project_data(database, project):
    project_ids = {
        str(value)
        for value in (project.get("_id"), project.get("id"), project.get("key"))
        if value is not None and str(value).strip()
    }

    from AppCore.Backlog.models import Sprint as BacklogSprint, Task as BacklogTask
    from AppCore.ActiveSprint.models import Sprint as ActiveSprint, Task as ActiveTask

    backlog_related_sprint_ids = list(
        BacklogTask.all_objects.filter(project_id__in=project_ids)
        .exclude(sprint_id__isnull=True)
        .values_list("sprint_id", flat=True)
    )
    active_related_sprint_ids = list(
        ActiveTask.all_objects.filter(project_id__in=project_ids)
        .exclude(sprint_id__isnull=True)
        .values_list("sprint_id", flat=True)
    )
    backlog_sprints = BacklogSprint.objects.filter(
        Q(project_id__in=project_ids) | Q(pk__in=backlog_related_sprint_ids)
    )
    active_sprints = ActiveSprint.objects.filter(
        Q(project_id__in=project_ids) | Q(pk__in=active_related_sprint_ids)
    )
    backlog_sprint_ids = list(backlog_sprints.values_list("id", flat=True))
    active_sprint_ids = list(active_sprints.values_list("id", flat=True))
    backlog_tasks = BacklogTask.all_objects.filter(
        Q(project_id__in=project_ids)
        | Q(project_id="", sprint_id__in=backlog_sprint_ids)
    )
    active_tasks = ActiveTask.all_objects.filter(
        Q(project_id__in=project_ids)
        | Q(project_id="", sprint_id__in=active_sprint_ids)
    )
    backlog_task_ids = [str(task_id) for task_id in backlog_tasks.values_list("id", flat=True)]
    active_task_ids = [str(task_id) for task_id in active_tasks.values_list("id", flat=True)]
    all_task_ids = backlog_task_ids + active_task_ids
    if all_task_ids:
        assets = list(
            database.board_assets.find({"task_id": {"$in": all_task_ids}})
        )
        archive_assets = [
            asset
            for asset in assets
            if asset.get("kind") == "archive" and asset.get("gridfs_id")
        ]
        if archive_assets:
            bucket = GridFSBucket(database, bucket_name="board_assets")
            for asset in archive_assets:
                try:
                    bucket.delete(asset["gridfs_id"])
                except NoFile:
                    pass
        database.board_assets.delete_many({"task_id": {"$in": all_task_ids}})
        database.backlog_task_comments.delete_many(
            {"task_id": {"$in": all_task_ids}}
        )

    with transaction.atomic():
        backlog_tasks.delete()
        active_tasks.delete()
        backlog_sprints.delete()
        active_sprints.delete()

    goal_sources = [
        {"source_type": "project", "source_id": {"$in": list(project_ids)}},
        {
            "source_type": "sprint",
            "source_id": {
                "$in": [str(sprint_id) for sprint_id in backlog_sprint_ids + active_sprint_ids]
            },
        },
        {
            "source_type": "task",
            "source_id": {"$in": backlog_task_ids + active_task_ids},
        },
    ]
    database.goals.delete_many({"auto_goal": True, "$or": goal_sources})

    project_refs = list(project_ids)
    project_refs.extend(
        ObjectId(value) for value in project_ids if ObjectId.is_valid(value)
    )
    database.allocations.delete_many({"project": {"$in": project_refs}})


class ProjectViewSet(viewsets.ViewSet):
    permission_classes = [IsAuthenticated, RoleModulePermission, RoleCapabilityPermission]
    role_capabilities = {
        "GET": "view_tasks",
        "POST": "manage_portfolios",
        "PATCH": "manage_portfolios",
        "PUT": "manage_portfolios",
        "DELETE": "manage_portfolios",
    }

    @property
    def collection(self):
        return get_projects_collection()

    def list(self, request):
        """List all workspace projects with optional search and category filters."""
        query = {"deleted_at": None}
        category = request.query_params.get("category")
        if category and category.lower() != "all":
            query["category"] = {"$regex": f"^{re.escape(category)}$", "$options": "i"}

        search = request.query_params.get("search")
        if search:
            escaped = re.escape(search.strip())
            query["$or"] = [
                {"name": {"$regex": escaped, "$options": "i"}},
                {"key": {"$regex": escaped, "$options": "i"}},
                {"description": {"$regex": escaped, "$options": "i"}},
            ]

        cursor = self.collection.find(query).sort("created_at", -1)
        is_admin = is_project_admin(request.user)
        accessible_project_ids = {
            str(value)
            for project in (get_accessible_projects(request.user) or [])
            for value in (project.get("_id"), project.get("id"), project.get("key"))
            if value is not None
        }
        results = [
            serialize_project(doc)
            for doc in cursor
            if is_admin
            or project_is_assigned_to(request.user, doc)
            or bool(
                {
                    str(value)
                    for value in (doc.get("_id"), doc.get("id"), doc.get("key"))
                    if value is not None
                }
                & accessible_project_ids
            )
        ]
        return Response(results, status=status.HTTP_200_OK)

    def retrieve(self, request, pk=None):
        """Get single project by ID or key."""
        doc = None
        if ObjectId.is_valid(pk):
            doc = self.collection.find_one(
                _active_project_query({"_id": ObjectId(pk)})
            )

        if not doc:
            doc = self.collection.find_one(
                _active_project_query(
                    {"$or": [{"id": pk}, {"key": pk.upper()}]}
                )
            )

        if not doc:
            return Response({"detail": "Project not found."}, status=status.HTTP_404_NOT_FOUND)

        require_project_access(request.user, str(doc.get("_id", doc.get("id", pk))))
        return Response(serialize_project(doc), status=status.HTTP_200_OK)

    def create(self, request):
        """Create a new project in MongoDB."""
        if get_effective_role(request.user) not in {"admin", "team_lead"}:
            raise PermissionDenied(
                "Only Admins and Team Leads can create projects."
            )
        serializer = ProjectSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        data = serializer.validated_data
        validate_project_members(data.get("members", []))
        name = data["name"].strip()
        if not is_project_admin(request.user):
            assigned_identity = str(
                getattr(request.user, "email", "")
                or getattr(request.user, "username", "")
            )
            data["lead"] = assigned_identity
            data["project_lead"] = assigned_identity

        # Generate an unused key when the client does not supply one.
        key = data.get("key", "").strip()
        if not key:
            prefix = "".join([w[0].upper() for w in name.split() if w])[:4] or "PRJ"
            first_number = random.randrange(900)
            for offset in range(900):
                candidate = f"NEX-{prefix}-{100 + (first_number + offset) % 900}"
                if not self.collection.find_one({
                    "key": {"$regex": f"^{re.escape(candidate)}$", "$options": "i"}
                }):
                    key = candidate
                    break
            else:
                return Response(
                    {"key": ["No project keys are available for this name."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            key = key.upper()
            if self.collection.find_one({"key": {"$regex": f"^{re.escape(key)}$", "$options": "i"}}):
                return Response({"key": ["A project with this key already exists."]}, status=status.HTTP_400_BAD_REQUEST)

        now = datetime.now(timezone.utc).isoformat()
        is_default = bool(data.get("is_default_workspace") or data.get("isDefaultWorkspace"))

        # If marking this project as active workspace, unset others
        if is_default:
            self.collection.update_many(
                {"deleted_at": None},
                {"$set": {"is_default_workspace": False, "isDefaultWorkspace": False}},
            )

        doc = {
            "name": name,
            "key": key.upper(),
            "category": data.get("category", "Engineering"),
            "description": data.get("description", ""),
            "color": data.get("color", "#6366f1"),
            "is_default_workspace": is_default,
            "isDefaultWorkspace": is_default,
            "active_sprint_name": data.get("active_sprint_name") or data.get("activeSprintName", "Sprint 1"),
            "activeSprintName": data.get("active_sprint_name") or data.get("activeSprintName", "Sprint 1"),
            "start_date": data.get("start_date") or data.get("startDate", now.split("T")[0]),
            "startDate": data.get("start_date") or data.get("startDate", now.split("T")[0]),
            "end_date": data.get("end_date") or data.get("endDate", ""),
            "endDate": data.get("end_date") or data.get("endDate", ""),
            "status": data.get("status", "Active"),
            "lead": data.get("lead") or data.get("project_lead", ""),
            "project_lead": data.get("lead") or data.get("project_lead", ""),
            "members": data.get("members", []),
            "created_by": str(getattr(request.user, "email", getattr(request.user, "username", "user"))),
            "created_at": now,
            "updated_at": now,
        }

        res = self.collection.insert_one(doc)
        doc["_id"] = res.inserted_id
        notify_project_created(doc, request.user, database=get_database())
        return Response(serialize_project(doc), status=status.HTTP_201_CREATED)

    def partial_update(self, request, pk=None):
        """Update fields on a project."""
        if get_effective_role(request.user) not in {"admin", "team_lead"}:
            raise PermissionDenied(
                "Only Admins and Team Leads can manage projects."
            )
        if (
            any(field in request.data for field in ("lead", "project_lead", "members"))
            and get_effective_role(request.user) not in {"admin", "team_lead"}
        ):
            raise PermissionDenied("Only Admin and Team Lead users can change project assignments.")
        target_id = get_query_id(pk)
        query = {"_id": target_id} if isinstance(target_id, ObjectId) else {"$or": [{"_id": pk}, {"id": pk}]}

        query = _active_project_query(query)
        existing = self.collection.find_one(query)
        if not existing:
            return Response({"detail": "Project not found."}, status=status.HTTP_404_NOT_FOUND)
        require_project_access(
            request.user, str(existing.get("_id", existing.get("id", pk)))
        )
        require_project_management_access(
            request.user, str(existing.get("_id", existing.get("id", pk)))
        )
        updates = {}
        if "members" in request.data:
            member_serializer = ProjectSerializer(data={"name": "validation", "members": request.data["members"]})
            member_serializer.is_valid(raise_exception=True)
            updates["members"] = member_serializer.validated_data["members"]
            validate_project_members(updates["members"])
        for k in ("name", "key", "category", "description", "color", "status", "lead", "project_lead"):
            if k in request.data:
                updates[k] = request.data[k]
        if "key" in updates:
            updates["key"] = str(updates["key"]).strip().upper()
            if self.collection.find_one({
                "key": {"$regex": f"^{re.escape(updates['key'])}$", "$options": "i"},
                "_id": {"$ne": existing["_id"]},
            }):
                return Response({"key": ["A project with this key already exists."]}, status=status.HTTP_400_BAD_REQUEST)

        if "is_default_workspace" in request.data or "isDefaultWorkspace" in request.data:
            val = bool(request.data.get("is_default_workspace", request.data.get("isDefaultWorkspace")))
            updates["is_default_workspace"] = val
            updates["isDefaultWorkspace"] = val
            if val:
                self.collection.update_many(
                    {"deleted_at": None},
                    {"$set": {"is_default_workspace": False, "isDefaultWorkspace": False}},
                )

        if "active_sprint_name" in request.data or "activeSprintName" in request.data:
            sprint_val = request.data.get("active_sprint_name", request.data.get("activeSprintName"))
            updates["active_sprint_name"] = sprint_val
            updates["activeSprintName"] = sprint_val

        if "start_date" in request.data or "startDate" in request.data:
            date_val = request.data.get("start_date", request.data.get("startDate"))
            updates["start_date"] = date_val
            updates["startDate"] = date_val

        if "end_date" in request.data or "endDate" in request.data:
            date_val = request.data.get("end_date", request.data.get("endDate"))
            updates["end_date"] = date_val
            updates["endDate"] = date_val

        updates["updated_at"] = datetime.now(timezone.utc).isoformat()

        self.collection.update_one(query, {"$set": updates})
        updated_doc = self.collection.find_one(query)
        return Response(serialize_project(updated_doc), status=status.HTTP_200_OK)

    @action(detail=True, methods=["get", "post", "delete"], url_path="members")
    def members(self, request, pk=None):
        target_id = get_query_id(pk)
        query = (
            {"_id": target_id}
            if isinstance(target_id, ObjectId)
            else {"$or": [{"_id": pk}, {"id": pk}]}
        )
        project = self.collection.find_one(_active_project_query(query))
        if not project:
            return Response(
                {"detail": "Project not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        project_id = str(project.get("_id", project.get("id", pk)))
        require_project_management_access(request.user, project_id)

        database = get_database()
        if request.method == "GET":
            role = get_effective_role(request.user)
            project_identities = project_member_identities(project)
            user_projection = {
                "_id": 1,
                "first_name": 1,
                "last_name": 1,
                "username": 1,
                "email": 1,
                "employee_id": 1,
                "role": 1,
                "department": 1,
                "job_title": 1,
                "jobTitle": 1,
            }
            users = list(database.users.find(
                {"is_active": {"$ne": False}},
                user_projection,
            ))
            members = [
                _serialize_member(user)
                for user in users
                if project_identities & _member_identities(user)
            ]
            available_members = [
                _serialize_member(user)
                for user in users
                if not project_identities & _member_identities(user)
                and (role == "admin" or user.get("role", "user") == "user")
            ]
            return Response(
                {
                    "members": sorted(members, key=lambda member: member["name"].casefold()),
                    "available_members": sorted(
                        available_members,
                        key=lambda member: member["name"].casefold(),
                    ),
                },
                status=status.HTTP_200_OK,
            )

        member_id = str(request.data.get("member_id", "")).strip()
        if not ObjectId.is_valid(member_id):
            raise ValidationError({"member_id": ["Select a valid employee."]})
        member = database.users.find_one(
            {
                "_id": ObjectId(member_id),
                "is_active": {"$ne": False},
            }
        )
        if not member:
            return Response(
                {"detail": "The selected employee is not active."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if (
            get_effective_role(request.user) == "team_lead"
            and member.get("role", "user") != "user"
        ):
            raise PermissionDenied("Team Leads can assign employees only.")

        fields = (
            "members", "member_ids", "memberIds", "project_members",
            "projectMembers", "assigned_users", "assignedUsers",
            "assigned_user_ids", "assignedUserIds", "assigned_members",
            "assignedMembers", "team_members", "teamMembers", "user_ids",
            "userIds",
        )
        member_identities = _member_identities(member)
        if request.method == "POST":
            if project_member_identities(project) & member_identities:
                return Response(
                    {"detail": "This employee is already assigned to the project."},
                    status=status.HTTP_409_CONFLICT,
                )
            current_members = project.get("members", [])
            if not isinstance(current_members, list):
                raise ValidationError({"members": ["Project membership data is invalid."]})
            removed_members = project.get("removed_member_ids", [])
            if not isinstance(removed_members, list):
                raise ValidationError({"members": ["Project removal records are invalid."]})
            updates = {
                "members": [*current_members, member_id],
                "removed_member_ids": [
                    assignment
                    for assignment in removed_members
                    if not _assignment_identities(assignment) & member_identities
                ],
            }
        else:
            lead_identities = {
                identity
                for field in ("lead", "project_lead", "lead_id", "owner", "owner_id")
                for identity in _assignment_identities(project.get(field))
            }
            if lead_identities & member_identities:
                raise ValidationError({
                    "member_id": ["The project lead must be reassigned before removal."]
                })
            updates = {}
            removed_members = project.get("removed_member_ids", [])
            if not isinstance(removed_members, list):
                raise ValidationError({"members": ["Project removal records are invalid."]})
            if not any(
                _assignment_identities(assignment) & member_identities
                for assignment in removed_members
            ):
                removed_members = [*removed_members, member_id]
            updates["removed_member_ids"] = removed_members
            for field in fields:
                value = project.get(field)
                if isinstance(value, list):
                    remaining_assignments = [
                        assignment
                        for assignment in value
                        if not _assignment_identities(assignment) & member_identities
                    ]
                    if remaining_assignments != value:
                        updates[field] = remaining_assignments
                elif value and _assignment_identities(value) & member_identities:
                    updates[field] = None
            if not any(field in updates for field in fields):
                return Response(
                    {"detail": "This employee is not assigned to the project."},
                    status=status.HTTP_404_NOT_FOUND,
                )

        expected_project = (
            {"_id": project["_id"]}
            if project.get("_id") is not None
            else {"id": project.get("id")}
        )
        for field in (*fields, "removed_member_ids"):
            expected_project[field] = (
                project[field] if field in project else {"$exists": False}
            )
        updates["updated_at"] = datetime.now(timezone.utc).isoformat()
        updated = self.collection.update_one(
            expected_project,
            {"$set": updates},
        )
        if updated.matched_count != 1:
            return Response(
                {"detail": "Project membership changed. Refresh and try again."},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(
            {
                "message": (
                    "Employee added to the project."
                    if request.method == "POST"
                    else "Employee removed from the project."
                ),
                "member": _serialize_member(member),
            },
            status=status.HTTP_200_OK,
        )

    def destroy(self, request, pk=None):
        """Move a project to Trash without removing its related data."""
        require_admin(request.user)
        target_id = get_query_id(pk)
        query = {"_id": target_id} if isinstance(target_id, ObjectId) else {"$or": [{"_id": pk}, {"id": pk}]}

        query = _active_project_query(query)
        existing_doc = self.collection.find_one(query)
        if not existing_doc:
            return Response({"detail": "Project not found."}, status=status.HTTP_404_NOT_FOUND)
        res = self.collection.update_one(
            query,
            {"$set": {"deleted_at": datetime.now(timezone.utc)}},
        )
        if res.matched_count == 0:
            return Response({"detail": "Project not found."}, status=status.HTTP_404_NOT_FOUND)

        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["get"])
    def stats(self, request):
        """Aggregate workspace project metrics."""
        is_admin = is_project_admin(request.user)
        accessible_project_ids = {
            str(value)
            for project in (get_accessible_projects(request.user) or [])
            for value in (project.get("_id"), project.get("id"), project.get("key"))
            if value is not None
        }
        docs = [
            doc
            for doc in self.collection.find({"deleted_at": None})
            if is_admin
            or project_is_assigned_to(request.user, doc)
            or bool(
                {
                    str(value)
                    for value in (doc.get("_id"), doc.get("id"), doc.get("key"))
                    if value is not None
                }
                & accessible_project_ids
            )
        ]
        total_projects = len(docs)

        categories = {}
        for doc in docs:
            cat = doc.get("category", "General")
            categories[cat] = categories.get(cat, 0) + 1

        return Response(
            {
                "total_projects": total_projects,
                "categories": categories,
                "active_workspaces": sum(
                    1
                    for doc in docs
                    if doc.get("is_default_workspace", doc.get("isDefaultWorkspace", False))
                ),
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"])
    def set_active(self, request, pk=None):
        """Set project as the active default workspace."""
        require_admin(request.user)
        target_id = get_query_id(pk)
        query = {"_id": target_id} if isinstance(target_id, ObjectId) else {"$or": [{"_id": pk}, {"id": pk}]}

        existing = self.collection.find_one(_active_project_query(query))
        if not existing:
            return Response({"detail": "Project not found."}, status=status.HTTP_404_NOT_FOUND)

        # Unset all others
        self.collection.update_many(
            {"deleted_at": None},
            {"$set": {"is_default_workspace": False, "isDefaultWorkspace": False}},
        )

        # Set this one
        self.collection.update_one(
            query,
            {"$set": {"is_default_workspace": True, "isDefaultWorkspace": True, "updated_at": datetime.now(timezone.utc).isoformat()}},
        )

        updated_doc = self.collection.find_one(_active_project_query(query))
        return Response(serialize_project(updated_doc), status=status.HTTP_200_OK)
