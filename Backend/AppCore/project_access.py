import re

from bson import ObjectId
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied

from .Auth.role_permissions import get_effective_role
from .db import get_database


_MEMBERSHIP_FIELDS = (
    "members",
    "member_ids",
    "memberIds",
    "project_members",
    "projectMembers",
    "assigned_users",
    "assignedUsers",
    "assigned_user_ids",
    "assignedUserIds",
    "assigned_members",
    "assignedMembers",
    "team_members",
    "teamMembers",
    "user_ids",
    "userIds",
)


def is_project_admin(user):
    return get_effective_role(user) == "admin"


def _identity_values(user):
    return {
        str(getattr(user, "id", "") or "").strip().casefold(),
        str(getattr(user, "employee_id", "") or "").strip().casefold(),
        str(getattr(user, "email", "") or "").strip().casefold(),
        str(getattr(user, "username", "") or "").strip().casefold(),
    } - {""}


def _assignment_matches(value, identities):
    if isinstance(value, dict):
        return any(
            _assignment_matches(value.get(field), identities)
            for field in (
                "id",
                "_id",
                "user_id",
                "userId",
                "member_id",
                "memberId",
                "employee_id",
                "employeeId",
                "employeeID",
                "email",
                "username",
                "name",
                "full_name",
                "fullName",
                "user",
                "member",
                "employee",
            )
        )
    if isinstance(value, (list, tuple, set)):
        return any(_assignment_matches(item, identities) for item in value)
    if isinstance(value, ObjectId):
        value = str(value)
    text = str(value or "").strip().casefold()
    if text in identities:
        return True
    return any(part.strip() in identities for part in re.split(r"[,;]", text))


def _assignment_values(value):
    if isinstance(value, dict):
        return {
            identity
            for field in (
                "id",
                "_id",
                "user_id",
                "userId",
                "member_id",
                "memberId",
                "employee_id",
                "employeeId",
                "employeeID",
                "email",
                "username",
                "name",
                "full_name",
                "fullName",
                "user",
                "member",
                "employee",
            )
            for identity in _assignment_values(value.get(field))
        }
    if isinstance(value, (list, tuple, set)):
        return {
            identity
            for item in value
            for identity in _assignment_values(item)
        }
    if isinstance(value, ObjectId):
        value = str(value)
    return {
        part.strip().casefold()
        for part in re.split(r"[,;]", str(value or ""))
        if part.strip()
    }


def project_member_identities(project):
    identities = set()
    for field in (
        *_MEMBERSHIP_FIELDS,
        "lead",
        "project_lead",
        "lead_id",
        "owner",
        "owner_id",
    ):
        identities.update(_assignment_values(project.get(field)))
    return identities


def project_is_assigned_to(user, project):
    identities = _identity_values(user)
    if not identities:
        return False
    revoked_identities = _assignment_values(project.get("removed_member_ids", []))
    if identities & revoked_identities:
        return False

    if any(
        _assignment_matches(project.get(field), identities)
        for field in (
            "lead",
            "project_lead",
            "lead_id",
            "created_by",
            "owner_id",
            "owner",
        )
    ):
        return True

    return any(
        _assignment_matches(project.get(field), identities)
        for field in _MEMBERSHIP_FIELDS
    )


def project_is_led_by(user, project):
    identities = _identity_values(user)
    if not identities:
        return False
    return any(
        _assignment_matches(project.get(field), identities)
        for field in ("lead", "project_lead", "lead_id", "owner", "owner_id")
    )


def _project_ids(project):
    ids = set()
    for value in (project.get("_id"), project.get("id"), project.get("key")):
        if value is not None and str(value).strip():
            ids.add(str(value).strip())
    return ids


def trashed_project_ids():
    return {
        project_id
        for project in get_database().projects.find({})
        if project.get("deleted_at") is not None
        for project_id in _project_ids(project)
    }


def project_is_trashed(project_id):
    value = str(project_id or "").strip()
    if not value:
        return False
    conditions = [{"id": value}, {"key": value}]
    if ObjectId.is_valid(value):
        conditions.append({"_id": ObjectId(value)})
    project = get_database().projects.find_one({"$or": conditions})
    return project is not None and project.get("deleted_at") is not None


def exclude_trashed_project_tasks(queryset):
    hidden_project_ids = trashed_project_ids()
    if not hidden_project_ids:
        return queryset
    return queryset.exclude(
        Q(project_id__in=hidden_project_ids)
        | Q(project_id="", sprint__project_id__in=hidden_project_ids)
    )


def exclude_trashed_project_sprints(queryset):
    hidden_project_ids = trashed_project_ids()
    return (
        queryset.exclude(project_id__in=hidden_project_ids)
        if hidden_project_ids
        else queryset
    )


def accessible_project_ids(user):
    if is_project_admin(user):
        return None

    return {
        project_id
        for project in get_accessible_projects(user)
        for project_id in _project_ids(project)
    }


def get_accessible_projects(user):
    if is_project_admin(user):
        return None

    database = get_database()
    collection = database.projects
    requester_id = str(getattr(user, "id", "") or "")
    granted_project_ids = {
        str(request.get("project_id", "")).strip()
        for request in database.access_requests.find(
            {
                "requester_id": requester_id,
                "request_type": "project_access",
                "status": "approved",
            },
            {"project_id": 1},
        )
        if request.get("project_id")
    }
    return [
        project
        for project in collection.find({})
        if project.get("deleted_at") is None
        and not (
            _identity_values(user)
            & _assignment_values(project.get("removed_member_ids", []))
        )
        and (
            project_is_assigned_to(user, project)
            or bool(_project_ids(project) & granted_project_ids)
        )
    ]


def can_access_project(user, project_id):
    if is_project_admin(user):
        return True
    project_id = str(project_id or "").strip()
    return bool(project_id and project_id in accessible_project_ids(user))


def require_project_access(user, project_id):
    if not can_access_project(user, project_id):
        raise PermissionDenied("You do not have access to this project.")


def require_project_management_access(user, project_id):
    if is_project_admin(user):
        return

    value = str(project_id or "").strip()
    if not value:
        raise PermissionDenied("A project assignment is required.")

    conditions = [{"id": value}, {"key": value}]
    if ObjectId.is_valid(value):
        conditions.append({"_id": ObjectId(value)})
    project = get_database().projects.find_one({"$or": conditions})
    if (
        project is None
        or project.get("deleted_at") is not None
        or not project_is_led_by(user, project)
    ):
        raise PermissionDenied(
            "Only the project lead or an Admin can manage this project."
        )


def task_project_id(task):
    project_id = getattr(task, "project_id", "")
    if project_id:
        return str(project_id)
    sprint = getattr(task, "sprint", None)
    return str(getattr(sprint, "project_id", "") or "")


def require_admin(user):
    if not is_project_admin(user):
        raise PermissionDenied("Only Admin users can perform this operation.")
