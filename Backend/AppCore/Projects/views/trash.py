from bson import ObjectId
from django.utils import timezone
from django.db import models
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from AppCore.ActiveSprint.models import Task as ActiveTask
from AppCore.ActiveSprint.serializers import TaskSerializer as ActiveTaskSerializer
from AppCore.Auth.role_permissions import RoleModulePermission, get_effective_role
from AppCore.Backlog.models import Task as BacklogTask
from AppCore.Backlog.serializers import TaskSerializer as BacklogTaskSerializer
from AppCore.db import get_database
from AppCore.project_access import (
    get_accessible_projects,
    is_project_admin,
    project_is_led_by,
    project_is_trashed,
    require_admin,
    require_project_access,
    require_project_management_access,
    task_project_id,
)
from AppCore.Projects.models import serialize_project
from AppCore.trash import TRASH_RETENTION, item_expiration, purge_expired_trash


def _require_trash_access(user):
    if get_effective_role(user) not in {"admin", "team_lead"}:
        raise PermissionDenied("Only Admins and Team Leads can manage Trash.")


def _lead_project_ids(user):
    return {
        str(value)
        for project in (get_accessible_projects(user) or [])
        if project_is_led_by(user, project)
        for value in (project.get("_id"), project.get("id"), project.get("key"))
        if value is not None
    }


def _task_item(task, source, serializer_class, request):
    serialized = serializer_class(task, context={"request": request}).data
    deleted_at = task.deleted_at
    serialized.update(
        {
            "kind": "task",
            "source": source,
            "deleted_at": deleted_at,
            "expires_at": item_expiration(deleted_at),
        }
    )
    return serialized


class TrashListView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request):
        _require_trash_access(request.user)
        purge_expired_trash()
        database = get_database()
        items = []

        if is_project_admin(request.user):
            for project in database.projects.find(
                {"deleted_at": {"$ne": None}}
            ):
                serialized = serialize_project(project)
                deleted_at = project["deleted_at"]
                items.append(
                    {
                        **serialized,
                        "kind": "project",
                        "source": "project",
                        "deleted_at": deleted_at,
                        "expires_at": item_expiration(deleted_at),
                    }
                )

        lead_project_ids = (
            None if is_project_admin(request.user) else _lead_project_ids(request.user)
        )
        task_sources = (
            (
                "backlog",
                BacklogTask,
                BacklogTaskSerializer,
            ),
            (
                "active_sprint",
                ActiveTask,
                ActiveTaskSerializer,
            ),
        )
        for source, task_model, serializer_class in task_sources:
            tasks = task_model.all_objects.filter(
                deleted_at__isnull=False,
            ).select_related("sprint", "owner", "board")
            if lead_project_ids is not None:
                tasks = tasks.filter(
                    models.Q(project_id__in=lead_project_ids)
                    | models.Q(project_id="", sprint__project_id__in=lead_project_ids)
                )
            items.extend(
                _task_item(task, source, serializer_class, request)
                for task in tasks
            )

        items.sort(
            key=lambda item: item_expiration(item["deleted_at"]),
            reverse=True,
        )
        return Response({"items": items}, status=status.HTTP_200_OK)


class RestoreProjectView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def post(self, request, project_id):
        require_admin(request.user)
        conditions = [{"id": project_id}, {"key": project_id.upper()}]
        if ObjectId.is_valid(project_id):
            conditions.append({"_id": ObjectId(project_id)})
        collection = get_database().projects
        project = collection.find_one(
            {
                "$and": [
                    {"$or": conditions},
                    {"deleted_at": {"$ne": None}},
                ]
            }
        )
        if project is None:
            return Response(
                {"detail": "Trashed project not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        deleted_at = project["deleted_at"]
        if item_expiration(deleted_at) <= timezone.now():
            return Response(
                {"detail": "This project has expired and can no longer be restored."},
                status=status.HTTP_410_GONE,
            )

        query = {"_id": project["_id"], "deleted_at": deleted_at}
        result = collection.update_one(query, {"$unset": {"deleted_at": ""}})
        if result.matched_count != 1:
            return Response(
                {"detail": "Project changed while restoring. Refresh and try again."},
                status=status.HTTP_409_CONFLICT,
            )
        project.pop("deleted_at", None)
        return Response(
            {"message": "Project restored.", "project": serialize_project(project)},
            status=status.HTTP_200_OK,
        )


class RestoreTaskView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def post(self, request, source, task_id):
        _require_trash_access(request.user)
        task_models = {
            "backlog": (BacklogTask, BacklogTaskSerializer),
            "active_sprint": (ActiveTask, ActiveTaskSerializer),
        }
        if source not in task_models:
            return Response(
                {"detail": "Task source not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        task_model, serializer_class = task_models[source]
        task = get_object_or_404(
            task_model.all_objects.select_related("sprint", "owner", "board"),
            pk=task_id,
            deleted_at__isnull=False,
        )
        if item_expiration(task.deleted_at) <= timezone.now():
            return Response(
                {"detail": "This task has expired and can no longer be restored."},
                status=status.HTTP_410_GONE,
            )

        project_id = task_project_id(task)
        if project_id and project_is_trashed(project_id):
            return Response(
                {"detail": "Restore the trashed project before restoring this task."},
                status=status.HTTP_409_CONFLICT,
            )
        if not is_project_admin(request.user):
            require_project_access(request.user, project_id)
            require_project_management_access(request.user, project_id)

        deleted_at = task.deleted_at
        updated = task_model.all_objects.filter(
            pk=task.pk,
            deleted_at=deleted_at,
            deleted_at__gt=timezone.now() - TRASH_RETENTION,
        ).update(deleted_at=None)
        if updated != 1:
            return Response(
                {"detail": "Task changed while restoring. Refresh and try again."},
                status=status.HTTP_409_CONFLICT,
            )

        return Response(
            {
                "message": "Task restored.",
                "task": serializer_class(
                    task_model.all_objects.get(pk=task.pk),
                    context={"request": request},
                ).data,
            },
            status=status.HTTP_200_OK,
        )
