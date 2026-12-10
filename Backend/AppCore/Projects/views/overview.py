from datetime import date

from django.db.models import Q
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from bson import ObjectId

from AppCore.ActiveSprint.models import Sprint as ActiveSprint, Task as ActiveTask
from AppCore.Auth.role_permissions import RoleModulePermission
from AppCore.Backlog.models import Sprint as BacklogSprint, Task as BacklogTask
from AppCore.db import get_database
from AppCore.project_access import (
    project_member_identities,
    require_admin,
    require_project_access,
)


def _project_ids(project):
    return {
        str(value)
        for value in (project.get("_id"), project.get("id"), project.get("key"))
        if value is not None and str(value).strip()
    }


def _find_project(project_id):
    value = str(project_id or "").strip()
    if not value:
        return None
    conditions = [{"id": value}, {"key": value}]
    if ObjectId.is_valid(value):
        conditions.append({"_id": ObjectId(value)})
    return get_database().projects.find_one(
        {"$and": [{"$or": conditions}, {"deleted_at": None}]}
    )


def _status_group(value):
    normalized = str(value or "").strip().casefold()
    if normalized in {"done", "closed", "complete", "completed"}:
        return "completed"
    if normalized in {"in progress", "in review", "active", "doing"}:
        return "in_progress"
    return "pending"


def _project_status(value):
    normalized = str(value or "").strip().casefold().replace("_", " ")
    if not normalized:
        return "Planning"
    if normalized in {"planned", "planning", "future"}:
        return "Planning"
    if normalized in {"on hold", "paused", "blocked"}:
        return "On Hold"
    if normalized in {"done", "closed", "complete", "completed"}:
        return "Completed"
    if normalized in {"archived", "archive"}:
        return "Archived"
    return "Active"


def _task_status_counts(tasks):
    counts = {"completed": 0, "in_progress": 0, "pending": 0}
    for task in tasks:
        counts[_status_group(task["status"] if isinstance(task, dict) else task.status)] += 1
    return counts


def _sprint_status_group(value, end_date=""):
    normalized = str(value or "").strip().casefold()
    if normalized in {"completed", "complete", "closed", "done"}:
        return "completed"
    if end_date and end_date < date.today().isoformat():
        return "delayed"
    if normalized in {"active", "in progress", "started"}:
        return "active"
    return "upcoming"


def _serialize_task(task, source):
    assignee = getattr(task, "owner", None)
    sprint = getattr(task, "sprint", None)
    return {
        "id": str(task.pk),
        "key": task.task_key,
        "title": task.title,
        "description": task.description,
        "status": task.status,
        "type": task.task_type,
        "story_points": task.estimated_sp,
        "assignee": (
            {
                "id": str(assignee.pk),
                "name": assignee.get_full_name() or assignee.username,
                "email": assignee.email,
            }
            if assignee
            else None
        ),
        "sprint": (
            {
                "id": str(sprint.pk),
                "name": sprint.name,
                "source": source,
            }
            if sprint
            else None
        ),
        "source": source,
    }


def _sprint_tasks(sprint, task_model):
    return list(
        task_model.objects.filter(sprint_id=sprint.pk)
        .select_related("owner", "sprint")
        .order_by("order", "created_at")
    )


def _serialize_sprint(sprint, source, task_model, include_tasks=False):
    tasks = _sprint_tasks(sprint, task_model)
    task_counts = _task_status_counts(tasks)
    completed = task_counts["completed"]
    end_date = sprint.end_date.isoformat() if sprint.end_date else ""
    sprint_status = _sprint_status_group(sprint.status, end_date)
    result = {
        "id": str(sprint.pk),
        "name": sprint.name,
        "sprint_number": getattr(sprint, "order", None),
        "description": sprint.goals,
        "status": sprint.status,
        "status_group": sprint_status,
        "start_date": sprint.start_date.isoformat() if sprint.start_date else "",
        "end_date": end_date,
        "duration": sprint.duration_text,
        "story_points": sum(task.estimated_sp for task in tasks),
        "task_count": len(tasks),
        "completed_task_count": completed,
        "in_progress_task_count": task_counts["in_progress"],
        "pending_task_count": task_counts["pending"],
        "progress_percent": round(completed * 100 / len(tasks)) if tasks else 0,
        "source": source,
    }
    if include_tasks:
        result["tasks"] = [
            _serialize_task(task, source) for task in tasks
        ]
        contributions = {}
        for task in tasks:
            owner = getattr(task, "owner", None)
            if not owner:
                continue
            member = contributions.setdefault(
                str(owner.pk),
                {
                    "id": str(owner.pk),
                    "name": owner.get_full_name() or owner.username,
                    "email": owner.email,
                    "assigned_tasks": 0,
                    "completed_tasks": 0,
                },
            )
            member["assigned_tasks"] += 1
            if _status_group(task.status) == "completed":
                member["completed_tasks"] += 1
        result["contributions"] = sorted(
            contributions.values(), key=lambda item: item["name"].casefold()
        )
    return result


def _sprints_for(project_ids, include_tasks=False):
    sprints = []
    for source, sprint_model, task_model in (
        ("backlog", BacklogSprint, BacklogTask),
        ("active_sprint", ActiveSprint, ActiveTask),
    ):
        queryset = (
            sprint_model.objects.filter(project_id__in=project_ids)
            .select_related("board")
            .order_by("order", "created_at")
        )
        sprints.extend(
            _serialize_sprint(sprint, source, task_model, include_tasks)
            for sprint in queryset
        )
    return sprints


def _project_tasks(project_ids):
    tasks = []
    for source, task_model in (
        ("backlog", BacklogTask),
        ("active_sprint", ActiveTask),
    ):
        queryset = (
            task_model.objects.filter(
                Q(project_id__in=project_ids)
                | Q(project_id="", sprint__project_id__in=project_ids)
            )
            .select_related("owner", "sprint")
            .order_by("order", "created_at")
        )
        tasks.extend(_serialize_task(task, source) for task in queryset)
    return tasks


def _serialize_members(project):
    requested = project_member_identities(project)

    results = []
    for user in get_database().users.find({"is_active": {"$ne": False}}):
        name = " ".join(
            part.strip()
            for part in (user.get("first_name", ""), user.get("last_name", ""))
            if part and part.strip()
        ) or user.get("username", "")
        profile = user.get("profile", {}) or {}
        identities = {
            str(value).strip().casefold()
            for value in (
                user.get("_id"),
                user.get("employee_id"),
                user.get("email"),
                user.get("username"),
                name,
            )
            if value
        }
        if requested & identities:
            results.append(
                {
                    "id": str(user.get("_id", "")),
                    "name": name,
                    "email": user.get("email", ""),
                    "employee_id": user.get("employee_id", ""),
                    "role": user.get("role", "user"),
                    "department": profile.get("department", ""),
                    "job_title": profile.get("jobTitle", ""),
                    "location": profile.get("location", ""),
                    "phone": profile.get("mobile", ""),
                    "bio": profile.get("bio", ""),
                }
            )
    return sorted(results, key=lambda member: member["name"].casefold())


def _progress_history(project, reports=None):
    identifiers = {
        str(value).strip()
        for value in (project.get("_id"), project.get("id"), project.get("key"), project.get("name"))
        if value is not None and str(value).strip()
    }
    daily_progress = {}
    if reports is None:
        progress_filter = {"$or": [
            {"progress": {"$type": "int"}},
            {"progress": {"$type": "double"}},
        ]}
        reports = get_database().eod_reports.find(
            {
                "$and": [
                    progress_filter,
                    {"$or": [
                        {"project_id": {"$in": list(identifiers)}},
                        {"project": {"$in": list(identifiers)}},
                    ]},
                ]
            },
            {"project_id": 1, "project": 1, "report_date": 1, "progress": 1},
        ).sort("report_date", 1)
    for report in reports:
        project_reference = str(report.get("project_id") or report.get("project") or "").strip()
        report_date = str(report.get("report_date") or "")[:10]
        progress = report.get("progress")
        if (
            project_reference not in identifiers
            or not report_date
            or not isinstance(progress, (int, float))
        ):
            continue
        values = daily_progress.setdefault(report_date, [])
        values.append(max(0, min(100, float(progress))))
    return [
        {
            "date": report_date,
            "progress_percent": round(sum(values) / len(values)),
            "report_count": len(values),
        }
        for report_date, values in sorted(daily_progress.items())[-30:]
    ]


def _serialize_project_overview(project, include_tasks=False, progress_reports=None):
    project_ids = _project_ids(project)
    sprints = _sprints_for(project_ids, include_tasks)
    tasks = _project_tasks(project_ids)
    task_counts = _task_status_counts(tasks)
    completed = task_counts["completed"]
    sprint_counts = {
        "active": sum(1 for sprint in sprints if sprint["status_group"] == "active"),
        "completed": sum(1 for sprint in sprints if sprint["status_group"] == "completed"),
        "upcoming": sum(1 for sprint in sprints if sprint["status_group"] == "upcoming"),
        "delayed": sum(1 for sprint in sprints if sprint["status_group"] == "delayed"),
    }
    sprint_durations = []
    for sprint in sprints:
        start_date = sprint.get("start_date")
        end_date = sprint.get("end_date")
        if start_date and end_date:
            try:
                duration = (date.fromisoformat(end_date) - date.fromisoformat(start_date)).days + 1
                if duration > 0:
                    sprint_durations.append(duration)
            except (TypeError, ValueError):
                pass
    total_sprints = len(sprints)
    completed_sprints = sprint_counts["completed"]
    active_sprints = sprint_counts["active"]
    upcoming_sprints = sprint_counts["upcoming"]
    remaining_sprints = max(0, total_sprints - completed_sprints - active_sprints)
    members = _serialize_members(project)
    performance = []
    if include_tasks:
        for sprint in sprints:
            sprint_tasks = sprint.get("tasks", [])
            for member in members:
                member_ids = {
                    str(member.get(key) or "").strip().casefold()
                    for key in ("id", "employee_id", "email", "name")
                    if member.get(key)
                }
                assigned = [
                    task for task in sprint_tasks
                    if task.get("assignee")
                    and any(
                        str(task["assignee"].get(key) or "").strip().casefold() in member_ids
                        for key in ("id", "email", "name")
                    )
                ]
                counts = _task_status_counts(assigned)
                performance.append({
                    "employee_id": member.get("id", ""),
                    "employee_name": member.get("name", ""),
                    "sprint_id": sprint["id"],
                    "sprint_name": sprint["name"],
                    "source": sprint["source"],
                    "assigned_tasks": len(assigned),
                    "completed_tasks": counts["completed"],
                    "in_progress_tasks": counts["in_progress"],
                    "pending_tasks": counts["pending"],
                    "completion_percent": round(counts["completed"] * 100 / len(assigned)) if assigned else 0,
                })
    result = {
        "id": str(project.get("_id", project.get("id", ""))),
        "key": project.get("key", ""),
        "name": project.get("name", project.get("key", "Untitled project")),
        "description": project.get("description", ""),
        "category": project.get("category", ""),
        "status": _project_status(project.get("status")),
        "start_date": project.get("start_date", project.get("startDate", "")),
        "end_date": project.get("end_date", project.get("endDate", "")),
        "lead": project.get("lead") or project.get("project_lead", ""),
        "team_members": members,
        "sprints": sprints,
        "sprint_count": len(sprints),
        "sprint_status_counts": sprint_counts,
        "total_planned_sprints": total_sprints,
        "completed_sprints": completed_sprints,
        "active_sprints": active_sprints,
        "upcoming_sprints": upcoming_sprints,
        "remaining_sprints": remaining_sprints,
        "average_sprint_duration_days": (
            round(sum(sprint_durations) / len(sprint_durations), 1)
            if sprint_durations
            else 0
        ),
        "task_count": len(tasks),
        "completed_task_count": completed,
        "task_status_counts": task_counts,
        "progress_percent": round(completed * 100 / len(tasks)) if tasks else 0,
        "progress_history": _progress_history(project, progress_reports),
    }
    if include_tasks:
        result["tasks"] = tasks
        result["employee_sprint_performance"] = performance
    return result


class AdminProjectOverviewView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request):
        require_admin(request.user)
        database = get_database()
        project_documents = list(
            database.projects.find({"deleted_at": None}).sort("created_at", -1)
        )
        project_identifiers = {
            str(value).strip()
            for project in project_documents
            for value in (
                project.get("_id"),
                project.get("id"),
                project.get("key"),
                project.get("name"),
            )
            if value is not None and str(value).strip()
        }
        progress_filter = {"$or": [
            {"progress": {"$type": "int"}},
            {"progress": {"$type": "double"}},
        ]}
        progress_reports = list(database.eod_reports.find(
            {
                "$and": [
                    progress_filter,
                    {"$or": [
                        {"project_id": {"$in": list(project_identifiers)}},
                        {"project": {"$in": list(project_identifiers)}},
                    ]},
                ]
            },
            {"project_id": 1, "project": 1, "report_date": 1, "progress": 1},
        ).sort("report_date", 1))
        projects = [
            _serialize_project_overview(project, include_tasks=True, progress_reports=progress_reports)
            for project in project_documents
        ]
        users = list(database.users.find({"is_active": {"$ne": False}}))
        project_status_counts = {
            status_name: sum(1 for project in projects if project["status"] == status_name)
            for status_name in ("Planning", "Active", "On Hold", "Completed", "Archived")
        }
        task_counts = {
            key: sum(project["task_status_counts"][key] for project in projects)
            for key in ("completed", "in_progress", "pending")
        }
        sprint_counts = {
            key: sum(project["sprint_status_counts"][key] for project in projects)
            for key in ("active", "completed", "upcoming", "delayed")
        }
        members = []
        for user in users:
            name = " ".join(
                part.strip()
                for part in (user.get("first_name", ""), user.get("last_name", ""))
                if part and part.strip()
            ) or user.get("username", "")
            profile = user.get("profile", {}) or {}
            members.append({
                "id": str(user.get("_id", "")),
                "name": name,
                "username": user.get("username", ""),
                "email": user.get("email", ""),
                "employee_id": user.get("employee_id", ""),
                "role": user.get("role", "user"),
                "department": profile.get("department", user.get("department", "")),
                "job_title": profile.get("jobTitle", user.get("job_title", user.get("jobTitle", ""))),
            })
        return Response(
            {
                "stats": {
                    "total_projects": len(projects),
                    "active_projects": project_status_counts["Active"],
                    "completed_projects": project_status_counts["Completed"],
                    "on_hold_projects": project_status_counts["On Hold"],
                    "planning_projects": project_status_counts["Planning"],
                    "archived_projects": project_status_counts["Archived"],
                    "project_status_counts": project_status_counts,
                    "total_sprints": sum(project["sprint_count"] for project in projects),
                    "sprint_status_counts": sprint_counts,
                    "total_tasks": sum(project["task_count"] for project in projects),
                    "task_status_counts": task_counts,
                    "overall_progress_percent": (
                        round(task_counts["completed"] * 100 / sum(project["task_count"] for project in projects))
                        if sum(project["task_count"] for project in projects)
                        else 0
                    ),
                    "employee_count": sum(
                        1 for user in users if user.get("role", "user") == "user"
                    ),
                    "team_lead_count": sum(
                        1 for user in users if user.get("role") == "team_lead"
                    ),
                    "admin_count": sum(1 for user in users if user.get("role") == "admin"),
                },
                "projects": projects,
                "members": sorted(members, key=lambda member: member["name"].casefold()),
            },
            status=status.HTTP_200_OK,
        )


class ProjectOverviewView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request, project_id):
        project = _find_project(project_id)
        if project is None:
            return Response({"detail": "Project not found."}, status=status.HTTP_404_NOT_FOUND)
        canonical_id = str(project.get("_id", project.get("id", project_id)))
        require_project_access(request.user, canonical_id)
        return Response(
            _serialize_project_overview(project, include_tasks=True),
            status=status.HTTP_200_OK,
        )


class ProjectSprintOverviewView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request, project_id, sprint_id):
        project = _find_project(project_id)
        if project is None:
            return Response({"detail": "Project not found."}, status=status.HTTP_404_NOT_FOUND)
        canonical_id = str(project.get("_id", project.get("id", project_id)))
        require_project_access(request.user, canonical_id)
        project_ids = _project_ids(project)

        source_filter = request.query_params.get("source")
        for source, sprint_model, task_model in (
            ("backlog", BacklogSprint, BacklogTask),
            ("active_sprint", ActiveSprint, ActiveTask),
        ):
            if source_filter and source_filter != source:
                continue
            sprint = sprint_model.objects.filter(
                pk=sprint_id,
                project_id__in=project_ids,
            ).first()
            if sprint is not None:
                return Response(
                    _serialize_sprint(sprint, source, task_model, include_tasks=True),
                    status=status.HTTP_200_OK,
                )
        return Response({"detail": "Sprint not found."}, status=status.HTTP_404_NOT_FOUND)
