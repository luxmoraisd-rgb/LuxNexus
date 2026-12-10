from datetime import timedelta, timezone as datetime_timezone

from bson import ObjectId
from django.utils import timezone
from gridfs import GridFSBucket
from gridfs.errors import NoFile

from .db import get_database


TRASH_RETENTION = timedelta(days=30)


def _as_aware_utc(value):
    if value.tzinfo is None:
        return value.replace(tzinfo=datetime_timezone.utc)
    return value.astimezone(datetime_timezone.utc)


def item_expiration(deleted_at):
    return _as_aware_utc(deleted_at) + TRASH_RETENTION


def _delete_task_references(database, task_id):
    task_ids = [str(task_id)]
    if ObjectId.is_valid(str(task_id)):
        task_ids.append(ObjectId(str(task_id)))

    assets = list(database.board_assets.find({"task_id": str(task_id)}))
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

    database.board_assets.delete_many({"task_id": str(task_id)})
    database.backlog_task_comments.delete_many({"task_id": str(task_id)})
    database.goals.delete_many(
        {
            "auto_goal": True,
            "source_type": "task",
            "source_id": {"$in": task_ids},
        }
    )


def purge_expired_trash(now=None):
    now = _as_aware_utc(now or timezone.now())
    cutoff = now - TRASH_RETENTION
    database = get_database()
    purged = {"projects": 0, "tasks": 0, "notifications": 0}

    from AppCore.Projects.views.views import delete_project_data

    for project in database.projects.find({"deleted_at": {"$lte": cutoff}}):
        delete_project_data(database, project)
        project_id = project.get("_id")
        if project_id is not None:
            result = database.projects.delete_one(
                {"_id": project_id, "deleted_at": {"$lte": cutoff}}
            )
        else:
            result = database.projects.delete_one(
                {"id": project.get("id"), "deleted_at": {"$lte": cutoff}}
            )
        purged["projects"] += result.deleted_count

    from AppCore.ActiveSprint.models import Task as ActiveTask
    from AppCore.Backlog.models import Task as BacklogTask

    for task_model in (BacklogTask, ActiveTask):
        expired_tasks = task_model.all_objects.filter(
            deleted_at__isnull=False,
            deleted_at__lte=cutoff,
        ).order_by("deleted_at")
        for task in expired_tasks:
            _delete_task_references(database, task.pk)
            task.delete()
            purged["tasks"] += 1

    from AppCore.Inbox.trash import purge_expired_notifications

    purged["notifications"] = purge_expired_notifications(now)
    return purged
