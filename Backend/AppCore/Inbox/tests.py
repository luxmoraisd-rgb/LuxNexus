from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from bson import ObjectId
from django.test import SimpleTestCase
from rest_framework.test import APIClient

from AppCore.Inbox.trash import purge_expired_notifications
from AppCore.models import MongoUser


class InboxTrashApiTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()
        self.user_id = ObjectId()
        self.client.force_authenticate(
            user=MongoUser(
                id=self.user_id,
                username="inbox-user",
                email="inbox@example.com",
                first_name="Inbox",
                last_name="User",
                role="user",
            )
        )

    @patch("AppCore.Inbox.views.purge_expired_notifications")
    @patch("AppCore.Inbox.views.get_database")
    def test_delete_moves_notification_to_trash_with_a_timestamp(
        self, get_database, _purge
    ):
        collection = get_database.return_value.notifications
        collection.update_one.return_value.matched_count = 1
        notification_id = ObjectId()

        response = self.client.delete(f"/api/inbox/{notification_id}/")

        self.assertEqual(response.status_code, 200)
        query = collection.update_one.call_args.args[0]
        self.assertNotIn("all", query["user_id"]["$in"])
        update = collection.update_one.call_args.args[1]["$set"]
        self.assertTrue(update["deleted"])
        self.assertIsNotNone(update["deleted_at"])

    @patch("AppCore.Inbox.views.purge_expired_notifications")
    @patch("AppCore.Inbox.views.get_database")
    def test_trash_listing_includes_only_deleted_notifications(
        self, get_database, _purge
    ):
        collection = get_database.return_value.notifications
        collection.find.return_value.sort.return_value = []

        response = self.client.get("/api/inbox/?folder=trash")

        self.assertEqual(response.status_code, 200)
        query = collection.find.call_args.args[0]
        self.assertIs(query["deleted"], True)

    @patch("AppCore.Inbox.views.purge_expired_notifications")
    @patch("AppCore.Inbox.views.get_database")
    def test_restore_refuses_notifications_past_retention(
        self, get_database, _purge
    ):
        database = get_database.return_value
        database.notifications.find_one.return_value = {
            "_id": ObjectId(),
            "user_id": str(self.user_id),
            "deleted": True,
            "deleted_at": datetime.now(timezone.utc) - timedelta(days=30),
        }

        response = self.client.patch(
            f"/api/inbox/{ObjectId()}/restore/"
        )

        self.assertEqual(response.status_code, 410)
        database.notifications.update_one.assert_not_called()

    @patch("AppCore.Inbox.trash.GridFSBucket")
    @patch("AppCore.Inbox.views.purge_expired_notifications")
    @patch("AppCore.Inbox.views.get_database")
    def test_permanent_delete_removes_reply_attachments(
        self, get_database, _purge, gridfs_bucket
    ):
        database = get_database.return_value
        notification_id = ObjectId()
        attachment_id = ObjectId()
        database.notifications.find_one.return_value = {
            "_id": notification_id,
            "user_id": str(self.user_id),
            "deleted": True,
            "replies": [
                {"attachments": [{"gridfs_id": attachment_id}]}
            ],
        }
        database.notifications.delete_one.return_value.deleted_count = 1

        response = self.client.delete(
            f"/api/inbox/{notification_id}/?permanent=true"
        )

        self.assertEqual(response.status_code, 200)
        gridfs_bucket.return_value.delete.assert_called_once_with(attachment_id)
        database.notifications.delete_one.assert_called_once_with(
            {"_id": notification_id, "deleted": True}
        )

    @patch("AppCore.Inbox.trash.GridFSBucket")
    @patch("AppCore.Inbox.trash.get_database")
    def test_expired_notifications_and_attachments_are_purged(
        self, get_database, gridfs_bucket
    ):
        now = datetime.now(timezone.utc)
        notification_id = ObjectId()
        attachment_id = ObjectId()
        notification = {
            "_id": notification_id,
            "deleted": True,
            "deleted_at": now - timedelta(days=30),
            "replies": [
                {"attachments": [{"gridfs_id": attachment_id}]}
            ],
        }
        database = get_database.return_value
        database.notifications.find.return_value = [notification]
        database.notifications.delete_one.return_value.deleted_count = 1

        purged = purge_expired_notifications(now)

        self.assertEqual(purged, 1)
        database.notifications.find.assert_called_once_with(
            {
                "deleted": True,
                "deleted_at": {"$lte": now - timedelta(days=30)},
            }
        )
        gridfs_bucket.return_value.delete.assert_called_once_with(attachment_id)
        database.notifications.delete_one.assert_called_once_with(
            {
                "_id": notification_id,
                "deleted": True,
                "deleted_at": notification["deleted_at"],
            }
        )
