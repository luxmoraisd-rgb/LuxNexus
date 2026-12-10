import re

from django.db.models import Q
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from AppCore.ActiveSprint.models import Sprint as ActiveSprint, Task as ActiveTask
from AppCore.Auth.role_permissions import RoleModulePermission
from AppCore.Backlog.models import Sprint as BacklogSprint, Task as BacklogTask
from AppCore.db import get_database
from AppCore.project_access import (
    exclude_trashed_project_sprints,
    exclude_trashed_project_tasks,
    require_admin,
)
from .overview import _find_project


def _project_result(project):
    project_id = str(project.get("_id", project.get("id", "")))
    return {
        "type": "project",
        "id": project_id,
        "label": project.get("name", project.get("key", "Untitled project")),
        "detail": project.get("key", "Project"),
        "url": f"/admin/projects/{project_id}",
    }


class AdminSearchView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request):
        require_admin(request.user)
        term = str(request.query_params.get("q", "")).strip()
        if len(term) < 2:
            return Response({"results": []}, status=status.HTTP_200_OK)
        if len(term) > 100:
            raise ValidationError({"q": ["Search text cannot exceed 100 characters."]})

        escaped = re.escape(term)
        regex = {"$regex": escaped, "$options": "i"}
        name_parts = term.split()
        database = get_database()
        results = []

        for project in database.projects.find(
            {
                "$and": [
                    {"deleted_at": None},
                    {"$or": [
                        {"name": regex},
                        {"key": regex},
                        {"description": regex},
                    ]},
                ]
            }
        ).limit(8):
            results.append(_project_result(project))

        user_search = [
            {"first_name": regex},
            {"last_name": regex},
            {"username": regex},
            {"email": regex},
            {"employee_id": regex},
        ]
        if len(name_parts) > 1:
            user_search.append({
                "$and": [
                    {"first_name": {"$regex": re.escape(name_parts[0]), "$options": "i"}},
                    {"last_name": {"$regex": re.escape(" ".join(name_parts[1:])), "$options": "i"}},
                ]
            })
        for user in database.users.find(
            {
                "is_active": {"$ne": False},
                "$or": user_search,
            },
            {
                "_id": 1,
                "first_name": 1,
                "last_name": 1,
                "username": 1,
                "email": 1,
                "employee_id": 1,
                "role": 1,
            },
        ).limit(8):
            name = " ".join(
                part.strip()
                for part in (user.get("first_name", ""), user.get("last_name", ""))
                if part and part.strip()
            ) or user.get("username", "Employee")
            results.append({
                "type": "user",
                "id": str(user.get("_id", "")),
                "label": name,
                "detail": " · ".join(filter(None, [
                    user.get("employee_id", ""),
                    user.get("email", ""),
                ])),
                "role": user.get("role", "user"),
                "url": f"/admin/employees/{user.get('_id', '')}",
            })

        for source, sprint_model in (
            ("backlog", BacklogSprint),
            ("active_sprint", ActiveSprint),
        ):
            sprints = exclude_trashed_project_sprints(
                sprint_model.objects.filter(
                    Q(name__icontains=term) | Q(goals__icontains=term)
                ).order_by("-updated_at")
            )[:8]
            for sprint in sprints:
                project = _find_project(sprint.project_id)
                project_id = str((project or {}).get("_id", sprint.project_id))
                results.append({
                    "type": "sprint",
                    "id": str(sprint.pk),
                    "label": sprint.name,
                    "detail": f"{(project or {}).get('name', 'Project')} · {sprint.status}",
                    "url": f"/admin/projects/{project_id}/sprints/{sprint.pk}?source={source}",
                })

        for source, task_model in (
            ("backlog", BacklogTask),
            ("active_sprint", ActiveTask),
        ):
            tasks = exclude_trashed_project_tasks(
                task_model.objects.filter(
                    Q(title__icontains=term) | Q(task_key__icontains=term)
                ).select_related("sprint").order_by("-updated_at")
            )[:8]
            for task in tasks:
                project_id = task.project_id or getattr(task.sprint, "project_id", "")
                project = _find_project(project_id)
                canonical_id = str((project or {}).get("_id", project_id))
                results.append({
                    "type": "task",
                    "id": str(task.pk),
                    "label": task.title,
                    "detail": f"{task.task_key or 'Task'} · {task.status}",
                    "url": f"/admin/projects/{canonical_id}",
                    "source": source,
                })

        return Response({"results": results[:30]}, status=status.HTTP_200_OK)
