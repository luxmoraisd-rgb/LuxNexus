from datetime import datetime, timedelta, timezone

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from AppCore.Auth.role_permissions import RoleModulePermission, get_effective_role
from AppCore.db import get_database
from AppCore.project_access import (
    can_access_project,
    require_admin,
)

from .overview import _find_project


class _ReviewConflict(Exception):
    pass


def _requester_data(user):
    return {
        "requester_id": str(getattr(user, "id", "") or ""),
        "requester_email": str(getattr(user, "email", "") or "").strip().lower(),
        "requester_name": _display_name(user),
        "employee_id": str(getattr(user, "employee_id", "") or ""),
    }


def _display_name(user):
    get_full_name = getattr(user, "get_full_name", None)
    full_name = get_full_name() if callable(get_full_name) else ""
    return str(full_name or getattr(user, "username", "") or "").strip()


def _serialize_request(document):
    return {
        "id": str(document.get("_id", "")),
        "request_type": document.get("request_type", ""),
        "requester_id": document.get("requester_id", ""),
        "requester_name": document.get("requester_name", ""),
        "requester_email": document.get("requester_email", ""),
        "employee_id": document.get("employee_id", ""),
        "requester_role": document.get("requester_role", ""),
        "current_role": document.get(
            "current_role", document.get("requester_role", "")
        ),
        "requested_role": document.get("requested_role", ""),
        "project_id": document.get("project_id", ""),
        "project_name": document.get("project_name", ""),
        "project_key": document.get("project_key", ""),
        "status": document.get("status", ""),
        "requested_at": (
            document["requested_at"].isoformat()
            if isinstance(document.get("requested_at"), datetime)
            else ""
        ),
        "reviewed_at": (
            document["reviewed_at"].isoformat()
            if isinstance(document.get("reviewed_at"), datetime)
            else ""
        ),
        "reviewed_by": document.get("reviewed_by", ""),
    }


def _create_review_notification(database, request_document, decision, reviewer):
    request_type = request_document["request_type"]
    if request_type == "team_lead":
        scope = "Team Lead role"
    elif request_type == "admin_access":
        scope = "Admin role"
    else:
        scope = f"view-only access to {request_document.get('project_name') or 'the project'}"
    outcome = "approved" if decision == "approved" else "rejected"
    now = datetime.now(timezone.utc)
    title = f"Your {scope} request was {outcome}"
    reviewer_name = _display_name(reviewer)
    database.notifications.insert_one(
        {
            "title": title,
            "snippet": title,
            "description": (
                f"Your request for {scope} was {outcome} by "
                f"{reviewer_name}."
            ),
            "author": reviewer_name,
            "author_email": reviewer.email,
            "avatar": "NX",
            "avatarColor": "#6366f1",
            "recipient_name": request_document["requester_name"],
            "recipient_email": request_document["requester_email"],
            "type": "access_request",
            "starred": False,
            "archived": False,
            "deleted": False,
            "mentioned": False,
            "section": "Today",
            "tags": [],
            "time": now.strftime("%I:%M %p"),
            "date": now.strftime("%b %d, %Y"),
            "tasks": [],
            "replies": [],
            "created_at": now,
            "user_id": request_document["requester_id"],
            "unread": True,
            "isSent": False,
            "project_id": request_document.get("project_id", ""),
        }
    )


class AccessRequestListCreateView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request):
        database = get_database()
        query = {}
        if get_effective_role(request.user) != "admin":
            query["requester_id"] = str(request.user.id)
        else:
            request_type = request.query_params.get("request_type")
            if request_type:
                if request_type not in {
                    "admin_access",
                    "team_lead",
                    "project_access",
                }:
                    return Response(
                        {"request_type": "Choose a valid request type."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                query["request_type"] = request_type

        request_status = request.query_params.get("status")
        if request_status:
            if request_status not in {"pending", "approved", "rejected"}:
                return Response(
                    {"status": "Choose a valid request status."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            query["status"] = request_status

        rows = database.access_requests.find(query).sort("requested_at", -1)
        return Response(
            [_serialize_request(row) for row in rows],
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        role = get_effective_role(request.user)
        request_type = request.data.get("request_type")
        if request_type not in {"admin_access", "team_lead", "project_access"}:
            return Response(
                {"request_type": "Choose a valid access request type."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if request_type in {"admin_access", "team_lead"} and role != "user":
            return Response(
                {"detail": "Only Employees can request Admin or Team Lead access."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if request_type == "project_access" and role != "team_lead":
            return Response(
                {"detail": "Only Team Leads can request project view access."},
                status=status.HTTP_403_FORBIDDEN,
            )

        database = get_database()
        requester = _requester_data(request.user)
        document = {
            **requester,
            "requester_role": role,
            "current_role": role,
            "requested_role": {
                "admin_access": "admin",
                "team_lead": "team_lead",
                "project_access": "project_viewer",
            }[request_type],
            "request_type": request_type,
            "status": "pending",
            "requested_at": datetime.now(timezone.utc),
            "reviewed_at": None,
            "reviewed_by": "",
        }

        if request_type == "project_access":
            project = _find_project(request.data.get("project_id"))
            if project is None:
                return Response(
                    {"project_id": "Choose an existing project."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            canonical_id = str(project.get("_id", project.get("id", "")))
            if can_access_project(request.user, canonical_id):
                return Response(
                    {"detail": "You already have access to this project."},
                    status=status.HTTP_409_CONFLICT,
                )
            document.update(
                {
                    "project_id": canonical_id,
                    "project_name": project.get("name", ""),
                    "project_key": project.get("key", ""),
                }
            )
        else:
            document.update(
                {"project_id": None, "project_name": "", "project_key": ""}
            )

        try:
            existing = database.access_requests.find_one(
                {
                    "requester_id": requester["requester_id"],
                    "request_type": request_type,
                    "project_id": document.get("project_id"),
                    "status": "pending",
                }
            )
            if existing:
                return Response(
                    {
                        "detail": "A matching request is already pending.",
                        "request": _serialize_request(existing),
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            result = database.access_requests.insert_one(document)
        except DuplicateKeyError:
            return Response(
                {"detail": "A matching request is already pending."},
                status=status.HTTP_409_CONFLICT,
            )

        document["_id"] = result.inserted_id
        return Response(
            _serialize_request(document),
            status=status.HTTP_201_CREATED,
        )


class ProjectAccessOptionsView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request):
        if get_effective_role(request.user) != "team_lead":
            return Response(
                {"detail": "Only Team Leads can request project view access."},
                status=status.HTTP_403_FORBIDDEN,
            )
        options = []
        for project in get_database().projects.find({}).sort("name", 1):
            project_id = str(project.get("_id", project.get("id", "")))
            if project_id and not can_access_project(request.user, project_id):
                options.append(
                    {
                        "id": project_id,
                        "key": project.get("key", ""),
                        "name": project.get("name", project.get("key", "")),
                        "description": project.get("description", ""),
                    }
                )
        return Response(options, status=status.HTTP_200_OK)


class AccessRequestDecisionView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def post(self, request, request_id):
        require_admin(request.user)
        decision = request.data.get("decision")
        if decision not in {"approved", "rejected"}:
            return Response(
                {"decision": "Choose approved or rejected."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not ObjectId.is_valid(request_id):
            return Response(
                {"detail": "Access request not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        database = get_database()
        now = datetime.now(timezone.utc)
        reviewer = request.user
        lock_expiry = now + timedelta(minutes=2)
        try:
            pending = database.access_requests.find_one_and_update(
                {
                    "_id": ObjectId(request_id),
                    "status": "pending",
                    "$or": [
                        {"review_lock": {"$ne": True}},
                        {"review_lock_until": {"$lte": now}},
                    ],
                },
                {
                    "$set": {
                        "review_lock": True,
                        "review_lock_until": lock_expiry,
                    }
                },
                return_document=ReturnDocument.AFTER,
            )
        except PyMongoError:
            return Response(
                {"detail": "Unable to update the access request right now."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        if pending is None:
            return Response(
                {
                    "detail": (
                        "This request is no longer pending or the requester "
                        "is already being reviewed."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        requester_id = pending.get("requester_id", "")
        if requester_id and requester_id == str(getattr(reviewer, "id", "")):
            database.access_requests.update_one(
                {"_id": pending["_id"], "status": "pending"},
                {
                    "$unset": {
                        "review_lock": "",
                        "review_lock_until": "",
                    }
                },
            )
            return Response(
                {"detail": "You cannot review your own access request."},
                status=status.HTTP_403_FORBIDDEN,
            )

        promoted_user = False
        try:
            requested_role = pending.get(
                "requested_role",
                {
                    "team_lead": "team_lead",
                    "admin_access": "admin",
                }.get(pending.get("request_type")),
            )
            if decision == "approved" and pending["request_type"] in {
                "team_lead",
                "admin_access",
            }:
                if (
                    pending.get("requester_role") != "user"
                    or pending.get("current_role", "user") != "user"
                    or requested_role
                    not in {"admin", "team_lead"}
                    or not ObjectId.is_valid(requester_id)
                ):
                    raise _ReviewConflict

                if pending.get("role_promotion_pending"):
                    user = database.users.find_one({"_id": ObjectId(requester_id)})
                    if user is None or user.get("role", "user") not in {
                        "user",
                        requested_role,
                    }:
                        raise _ReviewConflict
                    if user.get("role", "user") != requested_role:
                        result = database.users.update_one(
                            {
                                "_id": ObjectId(requester_id),
                                "$or": [
                                    {"role": "user"},
                                    {"role": {"$exists": False}},
                                ],
                            },
                            {
                                "$set": {
                                    "role": requested_role,
                                    "updated_at": now,
                                }
                            },
                        )
                        if result.modified_count != 1:
                            raise _ReviewConflict
                        promoted_user = True
                else:
                    lock_result = database.access_requests.update_one(
                        {
                            "_id": pending["_id"],
                            "status": "pending",
                            "review_lock": True,
                        },
                        {"$set": {"role_promotion_pending": True}},
                    )
                    if lock_result.modified_count != 1:
                        raise _ReviewConflict
                    result = database.users.update_one(
                        {
                            "_id": ObjectId(requester_id),
                            "$or": [
                                {"role": "user"},
                                {"role": {"$exists": False}},
                            ],
                        },
                        {
                            "$set": {
                                "role": requested_role,
                                "updated_at": now,
                            }
                        },
                    )
                    if result.modified_count != 1:
                        raise _ReviewConflict
                    promoted_user = True

            updated_request = database.access_requests.find_one_and_update(
                {
                    "_id": pending["_id"],
                    "status": "pending",
                    "review_lock": True,
                },
                {
                    "$set": {
                        "status": decision,
                        "reviewed_at": now,
                        "reviewed_by": _display_name(reviewer),
                    },
                    "$unset": {
                        "review_lock": "",
                        "review_lock_until": "",
                        "role_promotion_pending": "",
                    },
                },
                return_document=ReturnDocument.AFTER,
            )
            if updated_request is None:
                raise _ReviewConflict
        except _ReviewConflict:
            current = database.access_requests.find_one({"_id": pending["_id"]})
            if promoted_user and current and current.get("status") != "approved":
                database.users.update_one(
                    {
                        "_id": ObjectId(requester_id),
                        "role": pending.get("requested_role", "team_lead"),
                    },
                    {
                        "$set": {"role": "user", "updated_at": now}
                    },
                )
            database.access_requests.update_one(
                {"_id": pending["_id"], "status": "pending"},
                {
                    "$unset": {
                        "review_lock": "",
                        "review_lock_until": "",
                        "role_promotion_pending": "",
                    }
                },
            )
            return Response(
                {
                    "detail": (
                        "This request is no longer pending or the requester "
                        "is no longer eligible."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )
        except PyMongoError:
            current = database.access_requests.find_one({"_id": pending["_id"]})
            if promoted_user and current and current.get("status") != "approved":
                database.users.update_one(
                    {
                        "_id": ObjectId(requester_id),
                        "role": pending.get("requested_role", "team_lead"),
                    },
                    {
                        "$set": {"role": "user", "updated_at": now}
                    },
                )
            database.access_requests.update_one(
                {"_id": pending["_id"], "status": "pending"},
                {
                    "$unset": {
                        "review_lock": "",
                        "review_lock_until": "",
                        "role_promotion_pending": "",
                    }
                },
            )
            return Response(
                {"detail": "Unable to update the access request right now."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        notification_warning = None
        try:
            _create_review_notification(database, pending, decision, reviewer)
        except PyMongoError:
            notification_warning = (
                "The request was updated, but its notification could not be saved."
            )

        response_data = _serialize_request(updated_request)
        if notification_warning:
            response_data["notification_warning"] = notification_warning
        return Response(
            response_data,
            status=status.HTTP_200_OK,
        )
