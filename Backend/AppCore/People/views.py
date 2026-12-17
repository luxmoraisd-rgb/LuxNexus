import os
import re
import secrets
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db.models import Count
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ..Auth.utils import user_payload
from ..Auth.role_permissions import (
    ROLE_LABELS,
    RoleModulePermission,
    get_effective_role,
    is_configured_admin,
)
from ..Auth.serializers.signup import EMPLOYEE_ID_PATTERN
from ..ActiveSprint.models import Task as ActiveSprintTask
from ..Backlog.models import Task as BacklogTask
from ..db import get_database
from ..HomePage.models import Task as WorkspaceTask
from ..project_access import (
    accessible_project_ids,
    get_accessible_projects,
    task_project_id,
)

DEFAULT_AVATAR_COLORS = [
    "#6366f1",
    "#8b5cf6",
    "#ec4899",
    "#3b82f6",
    "#10b981",
    "#f59e0b",
    "#06b6d4",
    "#14b8a6",
]

ACTIVE_SESSION_WINDOW = timedelta(minutes=5)


def _active_user_ids(db, now=None):
    now = now or datetime.now(timezone.utc)
    active_sessions = db.tokens.find(
        {
            "expires_at": {"$gt": now},
            "last_used_at": {"$gte": now - ACTIVE_SESSION_WINDOW},
        },
        {"user_id": 1},
    )
    return {
        str(session["user_id"])
        for session in active_sessions
        if session.get("user_id") is not None
    }


def _format_user(doc, index=0):
    user_id = str(doc.get("_id", ""))
    first = doc.get("first_name", "").strip()
    last = doc.get("last_name", "").strip()
    username = doc.get("username", "").strip()
    email = doc.get("email", "").strip()

    name = f"{first} {last}".strip() or first or username or email.split("@")[0]
    profile = doc.get("profile", {}) or {}

    role = doc.get("role", "user")
    job_title = profile.get("jobTitle", "")
    department = profile.get("department", "")
    location = profile.get("location", "")
    status_state = profile.get("status") or "active"

    initials = "".join([part[0] for part in name.split()[:2]]).upper() or "NX"
    color = DEFAULT_AVATAR_COLORS[index % len(DEFAULT_AVATAR_COLORS)]

    created_at = doc.get("created_at")
    joined_date = (
        created_at.strftime("%b %Y")
        if isinstance(created_at, datetime)
        else ""
    )

    return {
        "id": user_id,
        "username": username,
        "email": email,
        "employeeId": doc.get("employee_id", ""),
        "name": name,
        "firstName": first,
        "lastName": last,
        "role": role,
        "jobTitle": job_title,
        "department": department,
        "location": location,
        "phone": profile.get("phone") or profile.get("mobile", ""),
        "bio": profile.get("bio", ""),
        "avatar": profile.get("photo") or initials,
        "avatarColor": color,
        "status": status_state,
        "joinedDate": joined_date,
        "tasksCount": profile.get("tasksCount", 0),
        "teams": profile.get("teams", []),
        "team": profile.get("team", ""),
    }


def _invitation_days_left(expires_at, now):
    return max(0, (expires_at.date() - now.date()).days - 1)


def _pending_invitation_count(db, now):
    return db.team_invitations.count_documents(
        {"expires_at": {"$gt": now}, "accepted_at": {"$exists": False}}
    )


def _completed_task_counts():
    counts = {}
    task_sources = (
        (WorkspaceTask, "assignee_id", {"is_completed": True}),
        (BacklogTask, "owner_id", {"status": "Done"}),
        (ActiveSprintTask, "owner_id", {"status": "Done"}),
    )
    for model, assignee_field, completed_filter in task_sources:
        completed_tasks = model.objects.filter(**completed_filter)
        grouped_counts = completed_tasks.values(assignee_field).annotate(
            task_count=Count("pk")
        )
        for item in grouped_counts:
            assignee_id = item.get(assignee_field)
            if assignee_id is not None:
                key = str(assignee_id)
                counts[key] = counts.get(key, 0) + item["task_count"]
    return counts


def _completed_tasks_for(user_id):
    results = []
    task_sources = (
        (
            WorkspaceTask.objects.filter(assignee_id=user_id, is_completed=True),
            "Workspace",
            "id",
        ),
        (
            BacklogTask.objects.filter(owner_id=user_id, status="Done"),
            "Backlog",
            "task_key",
        ),
        (
            ActiveSprintTask.objects.filter(owner_id=user_id, status="Done"),
            "Active Sprint",
            "task_key",
        ),
    )
    for queryset, source, key_field in task_sources:
        for task in queryset:
            project_id = task_project_id(task)
            completed_at = getattr(task, "completed_at", None) or task.updated_at
            due_date = getattr(task, "due_date", None)
            results.append(
                {
                    "id": str(task.pk),
                    "title": task.title,
                    "taskKey": getattr(task, key_field, ""),
                    "projectId": project_id,
                    "dueDate": due_date.isoformat() if hasattr(due_date, "isoformat") else due_date,
                    "completedAt": (
                        completed_at.isoformat()
                        if completed_at
                        else None
                    ),
                    "source": source,
                }
            )
    return sorted(
        results,
        key=lambda task: task["completedAt"] or "",
        reverse=True,
    )


class PeopleListView(APIView):
    """
    GET /api/people/ - List team members with search, role, and department filters
    POST /api/people/ - Add or update a person profile
    """

    def get(self, request):
        db = get_database()
        query = {}

        # Search parameter
        search = request.GET.get("search", "").strip().lower()
        role_filter = request.GET.get("role", "").strip().lower()
        dept_filter = request.GET.get("department", "").strip().lower()

        users_cursor = db.users.find(query).sort("created_at", 1)
        people_list = []
        task_counts = _completed_task_counts()
        active_user_ids = _active_user_ids(db)

        for idx, doc in enumerate(users_cursor):
            person = _format_user(doc, idx)
            person["tasksCount"] = task_counts.get(person["id"], 0)
            person["isOnline"] = (
                person["id"] in active_user_ids and doc.get("is_active", True)
            )
            person["can_edit_employee_id"] = is_configured_admin(request.user)

            # Apply in-memory filtering for rich fields
            if search:
                text_corpus = f"{person['name']} {person['username']} {person['email']} {person['employeeId']} {person['jobTitle']} {person['department']} {person['location']}".lower()
                if search not in text_corpus:
                    continue

            if role_filter and role_filter != "all":
                if person["role"].lower() != role_filter:
                    continue

            if dept_filter and dept_filter != "all":
                if dept_filter not in person["department"].lower():
                    continue

            people_list.append(person)

        return Response(people_list, status=status.HTTP_200_OK)

    def post(self, request):
        if not is_configured_admin(request.user):
            return Response(
                {"error": "Only admins can add or update people."},
                status=status.HTTP_403_FORBIDDEN,
            )
        db = get_database()
        data = request.data or {}

        email = data.get("email", "").strip().lower()
        name = data.get("name", "").strip()
        role = data.get("role", "user")
        if role not in ROLE_LABELS:
            return Response(
                {"role": "Choose a valid workspace role."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if role != "user":
            return Response(
                {"role": "Admin and Team Lead access must be approved through an access request."},
                status=status.HTTP_403_FORBIDDEN,
            )
        department = data.get("department", "Engineering")
        job_title = data.get("jobTitle", "")
        location = data.get("location", "")
        bio = data.get("bio", "")

        if not email:
            return Response(
                {"error": "Email is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        existing = db.users.find_one({"email": email})
        if existing:
            # Update existing profile
            db.users.update_one(
                {"_id": existing["_id"]},
                {
                    "$set": {
                        "profile.department": department,
                        "profile.jobTitle": job_title,
                        "profile.location": location,
                        "profile.bio": bio,
                        "updated_at": datetime.now(timezone.utc),
                    }
                },
            )
            updated = db.users.find_one({"_id": existing["_id"]})
            return Response(_format_user(updated), status=status.HTTP_200_OK)

        # Create new member record
        now = datetime.now(timezone.utc)
        username = email.split("@")[0].replace(".", "_")
        first_name = name.split()[0] if name else username
        last_name = " ".join(name.split()[1:]) if len(name.split()) > 1 else ""

        new_doc = {
            "username": username,
            "email": email,
            "first_name": first_name,
            "last_name": last_name,
            "role": "user",
            "is_active": True,
            "created_at": now,
            "updated_at": now,
            "profile": {
                "department": department,
                "jobTitle": job_title,
                "location": location,
                "bio": bio,
                "status": "active",
            },
        }
        res = db.users.insert_one(new_doc)
        new_doc["_id"] = res.inserted_id
        return Response(_format_user(new_doc), status=status.HTTP_201_CREATED)


class PeopleCompletedTasksView(APIView):
    def get(self, request, user_id):
        db = get_database()
        if ObjectId.is_valid(user_id):
            member = db.users.find_one({"_id": ObjectId(user_id)})
        else:
            member = db.users.find_one({"username": user_id})
        if member is None:
            return Response({"detail": "Member not found."}, status=status.HTTP_404_NOT_FOUND)

        member_id = str(member["_id"])
        requester_id = str(getattr(request.user, "id", ""))
        role = get_effective_role(request.user)
        if member_id != requester_id and role not in {"admin", "team_lead"}:
            return Response(
                {"detail": "You may only view your own completed tasks."},
                status=status.HTTP_403_FORBIDDEN,
            )

        tasks = _completed_tasks_for(member["_id"])
        if role != "admin" and member_id != requester_id:
            visible_project_ids = accessible_project_ids(request.user) or set()
            if not visible_project_ids:
                return Response(
                    {"detail": "You do not have access to this member's tasks."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            tasks = [
                task
                for task in tasks
                if task["projectId"] in visible_project_ids
            ]

        return Response({"tasks": tasks}, status=status.HTTP_200_OK)


class PeopleDetailView(APIView):
    """
    GET /api/people/<user_id>/ - Get single member details
    PATCH /api/people/<user_id>/ - Update member info / role
    DELETE /api/people/<user_id>/ - Deactivate / remove member
    """

    def get(self, request, user_id):
        db = get_database()
        try:
            doc = db.users.find_one({"_id": ObjectId(user_id)})
        except Exception:
            doc = db.users.find_one({"username": user_id})

        if not doc:
            return Response(
                {"error": "Member not found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        person = _format_user(doc)
        person["tasksCount"] = _completed_task_counts().get(person["id"], 0)
        person["can_edit_employee_id"] = is_configured_admin(request.user)
        return Response(person, status=status.HTTP_200_OK)

    def patch(self, request, user_id):
        if not is_configured_admin(request.user):
            return Response(
                {"error": "Only admins can edit member details."},
                status=status.HTTP_403_FORBIDDEN,
            )
        db = get_database()
        data = request.data or {}
        if "team" in data and not is_configured_admin(request.user):
            return Response(
                {"error": "Only admins can change workspace roles or project assignments."},
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            target = {"_id": ObjectId(user_id)}
        except Exception:
            target = {"username": user_id}

        existing = db.users.find_one(target)
        if not existing:
            return Response(
                {"error": "Member not found"},
                status=status.HTTP_404_NOT_FOUND,
            )

        has_employee_id = "employeeId" in data or "employee_id" in data
        employee_id_sequence = None
        update_fields = {"updated_at": datetime.now(timezone.utc)}
        existing_employee_id = str(existing.get("employee_id") or "").strip()
        if "name" in data and not has_employee_id and not existing_employee_id:
            return Response(
                {"employeeId": "Employee ID is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if has_employee_id:
            if not is_configured_admin(request.user):
                return Response(
                    {"error": "Only admins can change Employee ID."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            employee_id = data.get("employeeId", data.get("employee_id"))
            if not isinstance(employee_id, str):
                return Response(
                    {"error": "Employee ID must be a string."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            employee_id = employee_id.strip().upper()
            if not employee_id:
                return Response(
                    {"employeeId": "Employee ID is required."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not re.fullmatch(EMPLOYEE_ID_PATTERN, employee_id):
                return Response(
                    {
                        "error": (
                            "Use LUX-SD-CHN-001 through LUX-SD-CHN-999, replacing "
                            "CHN with BNG or HYD for your branch."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            employee_id_sequence = int(employee_id[-3:])
            update_fields["employee_id"] = employee_id
            update_fields["employee_id_sequence"] = employee_id_sequence

        if "name" in data:
            if not isinstance(data["name"], str) or not data["name"].strip():
                return Response(
                    {"name": "Enter a valid member name."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            name = data["name"].strip()
            if len(name) > 150:
                return Response(
                    {"name": "Full name must be 150 characters or fewer."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            parts = name.split()
            update_fields["first_name"] = parts[0]
            update_fields["last_name"] = " ".join(parts[1:]) if len(parts) > 1 else ""

        if "email" in data:
            if not isinstance(data["email"], str):
                return Response(
                    {"email": "Enter a valid email address."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            email = data["email"].strip().lower()
            if email:
                if len(email) > 254:
                    return Response(
                        {"email": "Email address must be 254 characters or fewer."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                try:
                    validate_email(email)
                except ValidationError:
                    return Response(
                        {"email": "Enter a valid email address."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                duplicate = db.users.find_one(
                    {"email": email, "_id": {"$ne": existing["_id"]}}
                )
                if duplicate:
                    return Response(
                        {"email": "This email address is already assigned."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                update_fields["email"] = email

        if "role" in data:
            role = data["role"]
            if role not in ROLE_LABELS:
                return Response({"role": "Choose a valid workspace role."}, status=status.HTTP_400_BAD_REQUEST)
            update_fields["role"] = role

        profile_updates = {}
        for key in ["jobTitle", "department", "location", "phone", "bio", "status"]:
            if key in data:
                if not isinstance(data[key], str):
                    return Response(
                        {key: "This value must be text."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if key == "bio" and len(data[key]) > 64:
                    return Response(
                        {"bio": "Bio must be 64 characters or fewer."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                value = data[key].strip()
                if key == "phone" and value:
                    phone_match = re.fullmatch(r"(?:\+91 ?)?([6-9]\d{9})", value)
                    if not phone_match:
                        return Response(
                            {"phone": "Enter a valid 10-digit Indian phone number."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    value = f"+91 {phone_match.group(1)}"
                if key == "location" and len(value) > 100:
                    return Response(
                        {"location": "Location must be 100 characters or fewer."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                profile_updates[f"profile.{key}"] = value
                if key == "phone" and not value:
                    profile_updates["profile.mobile"] = ""

        if "team" in data:
            if not isinstance(data["team"], str):
                return Response(
                    {"team": "This value must be text."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            team = data["team"].strip()
            if len(team) > 100:
                return Response(
                    {"team": "Team must be 100 characters or fewer."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            profile_updates["profile.team"] = team
            profile_updates["profile.teams"] = [team] if team else []

        update_fields.update(profile_updates)
        if employee_id_sequence is not None and db.users.find_one(
            {
                "employee_id_sequence": employee_id_sequence,
                "_id": {"$ne": existing["_id"]},
            }
        ):
            return Response(
                {"error": "This employee ID number is already assigned."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            db.users.update_one(target, {"$set": update_fields})
        except DuplicateKeyError:
            return Response(
                {"error": "This employee ID number is already assigned."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        updated = db.users.find_one(target)
        person = _format_user(updated)
        person["can_edit_employee_id"] = is_configured_admin(request.user)
        return Response(person, status=status.HTTP_200_OK)

    def delete(self, request, user_id):
        if not is_configured_admin(request.user):
            return Response(
                {"error": "Only admins can remove people."},
                status=status.HTTP_403_FORBIDDEN,
            )
        db = get_database()
        try:
            target = {"_id": ObjectId(user_id)}
        except Exception:
            target = {"username": user_id}

        result = db.users.delete_one(target)
        if result.deleted_count == 0:
            return Response(
                {"error": "Member not found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(
            {"message": "Member removed successfully"},
            status=status.HTTP_200_OK,
        )


class TeamListView(APIView):
    """
    GET /api/people/teams/ - List teams & departments
    POST /api/people/teams/ - Create a new team
    """

    def get(self, request):
        db = get_database()
        projects = list(db.projects.find({}).sort("created_at", -1))
        accessible_projects = get_accessible_projects(request.user)
        if accessible_projects is not None:
            accessible_ids = {
                str(value)
                for project in accessible_projects
                for value in (project.get("_id"), project.get("id"), project.get("key"))
                if value is not None
            }
            projects = [
                project
                for project in projects
                if {
                    str(value)
                    for value in (
                        project.get("_id"),
                        project.get("id"),
                        project.get("key"),
                    )
                    if value is not None
                }
                & accessible_ids
            ]
        users = db.users.find(
            {},
            {
                "_id": 1,
                "first_name": 1,
                "last_name": 1,
                "username": 1,
                "email": 1,
                "role": 1,
            },
        )
        users_by_identity = {}
        for user in users:
            first = str(user.get("first_name", "")).strip()
            last = str(user.get("last_name", "")).strip()
            full_name = f"{first} {last}".strip()
            for identity in (
                user.get("_id"),
                user.get("email"),
                user.get("username"),
                full_name,
                first,
            ):
                if identity:
                    users_by_identity.setdefault(str(identity).strip().lower(), user)

        teams_list = []

        for doc in projects:
            member_values = []
            for field in ("members", "member_ids", "assigned_users", "assigned_user_ids", "team_members", "user_ids"):
                value = doc.get(field)
                if isinstance(value, list):
                    member_values.extend(value)
                elif value:
                    member_values.append(value)

            lead_value = doc.get("lead") or doc.get("project_lead") or ""
            if lead_value:
                member_values.append(lead_value)

            project_members = []
            seen = set()
            for value in member_values:
                if isinstance(value, dict):
                    identity = value.get("id") or value.get("_id") or value.get("email") or value.get("username") or value.get("name")
                    name = value.get("name") or value.get("username") or value.get("email") or ""
                else:
                    identity = str(value)
                    name = identity

                if not identity:
                    continue
                key = str(identity).strip().lower()
                if key in seen:
                    continue
                seen.add(key)

                candidates = [identity]
                if isinstance(value, dict):
                    candidates.extend(
                        value.get(field)
                        for field in ("email", "username", "name", "id", "_id")
                    )
                user = next(
                    (
                        users_by_identity.get(str(candidate).strip().lower())
                        for candidate in candidates
                        if candidate and str(candidate).strip().lower() in users_by_identity
                    ),
                    None,
                )

                if user:
                    first = str(user.get("first_name", "")).strip()
                    last = str(user.get("last_name", "")).strip()
                    name = f"{first} {last}".strip() or str(user.get("username") or user.get("email") or name)
                    role = str(user.get("role", "user"))
                    avatar = (str(name).strip()[:2].upper())
                else:
                    role = "user"
                    avatar = str(name).strip()[:2].upper()

                project_members.append({
                    "id": str(user.get("_id", "")) if user else str(identity),
                    "name": str(name),
                    "role": role,
                    "avatar": avatar,
                })

            teams_list.append(
                {
                    "id": str(doc.get("_id", doc.get("id", ""))),
                    "name": doc.get("name") or "Untitled Project",
                    "description": doc.get("description", ""),
                    "department": doc.get("category") or "General",
                    "lead": lead_value,
                    "memberCount": len(project_members),
                    "members": project_members,
                    "tags": [doc.get("category") or "Project"],
                    "status": doc.get("status") or "Active",
                    "key": doc.get("key") or "",
                }
            )
        return Response(teams_list, status=status.HTTP_200_OK)

    def post(self, request):
        if not is_configured_admin(request.user):
            return Response({"error": "Only admins can create teams or squads."}, status=status.HTTP_403_FORBIDDEN)
        db = get_database()
        data = request.data or {}
        name = data.get("name", "").strip()
        if not name:
            return Response(
                {"error": "Team name is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        new_team = {
            "name": name,
            "description": data.get("description", ""),
            "department": data.get("department", "Engineering"),
            "lead": data.get("lead", ""),
            "member_count": int(data.get("memberCount", 1)),
            "tags": data.get("tags", ["Active"]),
            "created_at": datetime.now(timezone.utc),
        }
        res = db.teams.insert_one(new_team)
        new_team["id"] = str(res.inserted_id)
        new_team.pop("_id", None)
        return Response(new_team, status=status.HTTP_201_CREATED)


class TeamDetailView(APIView):
    """
    GET /api/people/teams/<team_id>/
    PUT /api/people/teams/<team_id>/
    DELETE /api/people/teams/<team_id>/
    """

    def delete(self, request, team_id):
        if not is_configured_admin(request.user):
            return Response({"error": "Only admins can delete teams or squads."}, status=status.HTTP_403_FORBIDDEN)
        db = get_database()
        try:
            target = {"_id": ObjectId(team_id)}
        except Exception:
            target = {"name": team_id}

        db.teams.delete_one(target)
        return Response(
            {"message": "Team removed"},
            status=status.HTTP_200_OK,
        )


class PeopleInvitationsView(APIView):
    """
    GET /api/people/invitations/ - List pending invitations
    POST /api/people/invitations/ - Send a new invitation
    DELETE /api/people/invitations/<email>/ - Revoke invitation
    """

    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request):
        db = get_database()
        now = datetime.now(timezone.utc)
        cursor = db.team_invitations.find(
            {
                "expires_at": {"$gt": now},
                "accepted_at": {"$exists": False},
            }
        ).sort("created_at", -1)

        invites = []
        for inv in cursor:
            exp = inv.get("expires_at", now)
            days_left = _invitation_days_left(exp, now)
            invites.append(
                {
                    "id": str(inv.get("_id", "")),
                    "email": inv.get("email"),
                    "role": inv.get("role", "user"),
                    "department": inv.get("department", "Engineering"),
                    "team": inv.get("team", ""),
                    "leadApproved": bool(inv.get("lead_approved_at")),
                    "createdAt": inv.get("created_at").strftime("%b %d, %Y")
                    if isinstance(inv.get("created_at"), datetime)
                    else "Recent",
                    "expiresIn": f"{days_left} days left" if days_left > 0 else "Expiring soon",
                    "expiresAt": exp.isoformat(),
                    "status": "pending",
                }
            )
        return Response(invites, status=status.HTTP_200_OK)

    def post(self, request):
        if not is_configured_admin(request.user):
            return Response(
                {"error": "Only admins can send invitations."},
                status=status.HTTP_403_FORBIDDEN,
            )
        db = get_database()
        data = request.data or {}
        email = data.get("email", "").strip().lower()
        role = data.get("role", "user")
        department = data.get("department", "Engineering")

        if not email:
            return Response(
                {"error": "Email is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if role not in ROLE_LABELS:
            return Response(
                {"role": "Choose a valid workspace role."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if role != "user":
            return Response(
                {"role": "Admin and Team Lead access must be approved through an access request."},
                status=status.HTTP_403_FORBIDDEN,
            )

        token = secrets.token_urlsafe(32)
        now = datetime.now(timezone.utc)
        expires_at = now + timedelta(days=7)
        invitation = {
            "email": email,
            "role": role,
            "department": department,
            "token_hash": secrets.token_hex(16),
            "created_at": now,
            "expires_at": expires_at,
        }
        db.team_invitations.update_one(
            {"email": email},
            {"$set": invitation, "$unset": {"accepted_at": "", "accepted_by": ""}},
            upsert=True,
        )

        return Response(
            {
                "message": f"Invitation successfully issued to {email}",
                "email": email,
                "role": role,
                "department": department,
                "expiresIn": f"{_invitation_days_left(expires_at, now)} days left",
                "expiresAt": expires_at.isoformat(),
                "status": "pending",
            },
            status=status.HTTP_201_CREATED,
        )

    def delete(self, request, email=None):
        if not is_configured_admin(request.user):
            return Response(
                {"error": "Only admins can revoke invitations."},
                status=status.HTTP_403_FORBIDDEN,
            )
        db = get_database()
        target_email = email or request.GET.get("email", "")
        if not target_email:
            return Response(
                {"error": "Email required to revoke invitation"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        db.team_invitations.delete_one({"email": target_email.lower()})
        pending_invites = _pending_invitation_count(db, datetime.now(timezone.utc))
        return Response(
            {
                "message": f"Invitation for {target_email} revoked",
                "pendingInvitations": pending_invites,
            },
            status=status.HTTP_200_OK,
        )


class TeamInvitationApprovalView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def post(self, request, email):
        if get_effective_role(request.user) != "team_lead":
            return Response(
                {"error": "Only team leads can approve team assignments."},
                status=status.HTTP_403_FORBIDDEN,
            )

        team_name = str((request.data or {}).get("team", "")).strip()
        if not team_name:
            return Response(
                {"team": "Choose a team to assign this invitation to."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        db = get_database()
        project = db.projects.find_one({"name": team_name})
        lead_identities = {
            str(value).strip().casefold()
            for value in (
                getattr(request.user, "id", ""),
                getattr(request.user, "email", ""),
                getattr(request.user, "username", ""),
                getattr(request.user, "first_name", ""),
                f"{getattr(request.user, 'first_name', '')} {getattr(request.user, 'last_name', '')}",
            )
            if value
        }
        project_identities = set()
        if project:
            lead = (
                project.get("lead")
                or project.get("project_lead")
                or project.get("lead_id")
                or project.get("lead_email")
                or project.get("project_lead_id")
            )
            if isinstance(lead, dict):
                lead = (
                    lead.get("id")
                    or lead.get("_id")
                    or lead.get("email")
                    or lead.get("username")
                    or lead.get("name")
                )
            if lead:
                project_identities.add(str(lead).strip().casefold())
        if not project or not lead_identities.intersection(project_identities):
            return Response(
                {"error": "You can only approve invitations assigned to a team you lead."},
                status=status.HTTP_403_FORBIDDEN,
            )

        now = datetime.now(timezone.utc)
        updated = db.team_invitations.find_one_and_update(
            {
                "email": email.strip().lower(),
                "expires_at": {"$gt": now},
                "accepted_at": {"$exists": False},
            },
            {
                "$set": {
                    "team": team_name,
                    "lead_approved_at": now,
                    "lead_approved_by": str(request.user.id),
                }
            },
            return_document=ReturnDocument.AFTER,
        )
        if updated is None:
            return Response(
                {"error": "This invitation is unavailable, expired, or already accepted."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(
            {
                "email": updated.get("email"),
                "team": updated.get("team", ""),
                "leadApproved": True,
            },
            status=status.HTTP_200_OK,
        )


class PeopleStatsView(APIView):
    """
    GET /api/people/stats/ - Summary counts for people directory
    """

    def get(self, request):
        db = get_database()
        now = datetime.now(timezone.utc)
        total_members = db.users.count_documents({})
        pending_invites = _pending_invitation_count(db, now)
        total_teams = db.teams.count_documents({})
        active_user_ids = _active_user_ids(db, now)
        active_object_ids = [
            ObjectId(user_id)
            for user_id in active_user_ids
            if ObjectId.is_valid(user_id)
        ]
        active_members = (
            db.users.count_documents(
                {
                    "_id": {"$in": active_object_ids},
                    "is_active": {"$ne": False},
                }
            )
            if active_object_ids
            else 0
        )

        return Response(
            {
                "totalMembers": total_members,
                "activeNow": active_members,
                "totalTeams": total_teams,
                "pendingInvitations": pending_invites,
            },
            status=status.HTTP_200_OK,
        )
