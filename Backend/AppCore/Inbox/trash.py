from django.utils import timezone
from gridfs import GridFSBucket
from gridfs.errors import NoFile

from AppCore.db import get_database
from AppCore.trash import TRASH_RETENTION


NOTIFICATION_RETENTION = TRASH_RETENTION


def _attachment_gridfs_ids(notification):
    for reply in notification.get("replies", []):
        if not isinstance(reply, dict):
            continue
        for attachment in reply.get("attachments", []):
            if not isinstance(attachment, dict):
                continue
            gridfs_id = attachment.get("gridfs_id")
            if gridfs_id is not None:
                yield gridfs_id


def delete_notification_attachments(database, notification):
    bucket = GridFSBucket(database, bucket_name="inbox_attachments")
    for gridfs_id in _attachment_gridfs_ids(notification):
        try:
            bucket.delete(gridfs_id)
        except NoFile:
            pass


def permanently_delete_notification(database, notification):
    if notification.get("deleted") is not True:
        return False
    delete_notification_attachments(database, notification)
    query = {"_id": notification["_id"], "deleted": True}
    if "deleted_at" in notification:
        query["deleted_at"] = notification["deleted_at"]
    return (
        database.notifications.delete_one(query).deleted_count
        == 1
    )


def purge_expired_notifications(now=None):
    now = now or timezone.now()
    cutoff = now - NOTIFICATION_RETENTION
    database = get_database()
    notifications = list(
        database.notifications.find(
            {"deleted": True, "deleted_at": {"$lte": cutoff}}
        )
    )
    purged = 0
    for notification in notifications:
        purged += int(
            permanently_delete_notification(database, notification)
        )
    return purged
