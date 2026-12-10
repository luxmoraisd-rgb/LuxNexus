from unittest.mock import MagicMock, Mock, patch

from bson import ObjectId
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase
from rest_framework.test import APIClient

from AppCore.Chat.private_views import PRIVATE_CONVERSATIONS, PRIVATE_MESSAGES
from AppCore.models import MongoUser


def _database_mock():
    database = MagicMock()
    collections = {
        PRIVATE_CONVERSATIONS: Mock(),
        PRIVATE_MESSAGES: Mock(),
    }
    database.__getitem__.side_effect = lambda name: collections[name]
    return database, collections


class PrivateChatApiTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()
        self.sender_id = ObjectId()
        self.sender = {
            "_id": self.sender_id,
            "username": "sender",
            "email": "sender@example.com",
            "first_name": "Sam",
            "last_name": "Sender",
            "role": "user",
            "profile": {},
        }
        self.client.force_authenticate(
            user=MongoUser(
                id=self.sender_id,
                username="sender",
                email="sender@example.com",
                first_name="Sam",
                last_name="Sender",
                role="user",
            )
        )

    @patch("AppCore.Chat.private_views.get_database")
    def test_direct_message_persists_and_returns_sender_details(self, get_database):
        database, collections = _database_mock()
        get_database.return_value = database
        recipient_id = ObjectId()
        recipient = {
            "_id": recipient_id,
            "username": "recipient",
            "email": "recipient@example.com",
            "first_name": "Rae",
            "last_name": "Recipient",
            "role": "user",
            "profile": {},
        }
        database.users.find_one.side_effect = [recipient, self.sender]
        collections[PRIVATE_MESSAGES].insert_one.return_value.inserted_id = ObjectId()

        response = self.client.post(
            f"/api/chats/direct/{recipient_id}/",
            {"content": "Hello privately"},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["message"]["content"], "Hello privately")
        self.assertEqual(response.data["message"]["sender"]["id"], str(self.sender_id))
        inserted = collections[PRIVATE_MESSAGES].insert_one.call_args.args[0]
        self.assertEqual(inserted["read_by"], [str(self.sender_id)])
        self.assertTrue(inserted["conversation_id"].startswith("dm:"))

    @patch("AppCore.Chat.private_views.get_database")
    def test_users_cannot_open_a_direct_message_with_themselves(self, get_database):
        database, _ = _database_mock()
        database.users.find_one.return_value = self.sender
        get_database.return_value = database

        response = self.client.get(f"/api/chats/direct/{self.sender_id}/")

        self.assertEqual(response.status_code, 404)

    @patch("AppCore.Chat.private_views.get_database")
    def test_direct_read_marks_only_the_current_member_as_read(self, get_database):
        database, collections = _database_mock()
        recipient_id = ObjectId()
        recipient = {
            "_id": recipient_id,
            "username": "recipient",
            "email": "recipient@example.com",
            "profile": {},
        }
        database.users.find_one.return_value = recipient
        collections[PRIVATE_MESSAGES].count_documents.return_value = 0
        get_database.return_value = database

        response = self.client.post(
            f"/api/chats/direct/{recipient_id}/read/"
        )

        self.assertEqual(response.status_code, 200)
        read_filter = collections[PRIVATE_MESSAGES].update_many.call_args.args[0]
        self.assertEqual(read_filter["sender_id"], {"$ne": str(self.sender_id)})
        self.assertEqual(
            read_filter["read_by"], {"$ne": str(self.sender_id)}
        )

    @patch("AppCore.Chat.private_views.get_database")
    def test_team_message_requires_project_membership(self, get_database):
        database, _ = _database_mock()
        database.projects.find_one.return_value = {
            "_id": ObjectId(),
            "name": "Private Team",
            "members": [str(ObjectId())],
        }
        get_database.return_value = database

        response = self.client.get(f"/api/chats/teams/{ObjectId()}/")

        self.assertEqual(response.status_code, 404)

    @patch("AppCore.Chat.private_views.get_database")
    def test_matching_full_name_does_not_grant_team_chat_access(self, get_database):
        database, _ = _database_mock()
        database.projects.find_one.return_value = {
            "_id": ObjectId(),
            "name": "Private Team",
            "members": ["Sam Sender"],
        }
        get_database.return_value = database

        response = self.client.get(f"/api/chats/teams/{ObjectId()}/")

        self.assertEqual(response.status_code, 404)

    @patch("AppCore.Chat.private_views.get_database")
    def test_team_chat_membership_uses_account_identity_not_full_name(
        self, get_database
    ):
        database, collections = _database_mock()
        team_id = ObjectId()
        attacker = {
            "_id": ObjectId(),
            "username": "different-user",
            "email": "different@example.com",
            "first_name": "Sam",
            "last_name": "Sender",
            "role": "user",
            "profile": {},
        }
        database.projects.find_one.return_value = {
            "_id": team_id,
            "name": "Private Team",
            "members": [str(self.sender_id)],
        }
        database.users.find.return_value = [self.sender, attacker]
        collections[PRIVATE_MESSAGES].find.return_value.sort.return_value.limit.return_value = []
        collections[PRIVATE_MESSAGES].count_documents.return_value = 0
        get_database.return_value = database

        response = self.client.get(f"/api/chats/teams/{team_id}/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [member["id"] for member in response.data["conversation"]["members"]],
            [str(self.sender_id)],
        )

    @patch("AppCore.Chat.private_views.get_database")
    @patch("AppCore.Chat.private_views.GridFSBucket")
    def test_team_member_can_send_an_image_attachment(
        self, gridfs_bucket, get_database
    ):
        database, collections = _database_mock()
        team_id = ObjectId()
        project = {
            "_id": team_id,
            "name": "Private Team",
            "members": [str(self.sender_id)],
        }
        database.projects.find_one.return_value = project
        database.users.find.return_value = [self.sender]
        database.users.find_one.return_value = self.sender
        collections[PRIVATE_MESSAGES].insert_one.return_value.inserted_id = ObjectId()
        gridfs_bucket.return_value.upload_from_stream.return_value = ObjectId()
        get_database.return_value = database

        upload = SimpleUploadedFile(
            "screenshot.png", b"png-data", content_type="image/png"
        )
        response = self.client.post(
            f"/api/chats/teams/{team_id}/",
            {"content": "Screenshot", "files": upload},
            format="multipart",
        )

        self.assertEqual(response.status_code, 201)
        attachment = response.data["message"]["attachments"][0]
        self.assertEqual(attachment["filename"], "screenshot.png")
        self.assertEqual(attachment["content_type"], "image/png")
        gridfs_bucket.return_value.upload_from_stream.assert_called_once()

    def test_employees_cannot_access_team_leads_chat(self):
        response = self.client.get("/api/chats/team-leads/")

        self.assertEqual(response.status_code, 404)

    @patch("AppCore.Chat.private_views.get_database")
    def test_team_lead_channel_includes_only_approved_project_leads(
        self, get_database
    ):
        database, collections = _database_mock()
        self.client.force_authenticate(
            user=MongoUser(
                id=self.sender_id,
                username="lead",
                email="lead@example.com",
                first_name="Sam",
                last_name="Sender",
                role="team_lead",
            )
        )
        lead = {**self.sender, "role": "team_lead"}
        peer_id = ObjectId()
        peer = {
            "_id": peer_id,
            "username": "peer-lead",
            "email": "peer@example.com",
            "first_name": "Peer",
            "last_name": "Lead",
            "role": "team_lead",
            "profile": {},
        }
        project = {
            "_id": ObjectId(),
            "members": [str(self.sender_id), str(peer_id)],
        }
        database.projects.find.return_value = [project]
        database.users.find.return_value = [lead, peer]
        collections[PRIVATE_MESSAGES].find.return_value.sort.return_value.limit.return_value = []
        collections[PRIVATE_MESSAGES].count_documents.return_value = 0
        get_database.return_value = database

        response = self.client.get("/api/chats/team-leads/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["conversation"]["type"], "team_leads")
        self.assertEqual(
            {member["id"] for member in response.data["conversation"]["members"]},
            {str(self.sender_id), str(peer_id)},
        )

        collections[PRIVATE_MESSAGES].insert_one.return_value.inserted_id = ObjectId()
        database.users.find_one.return_value = lead
        send_response = self.client.post(
            "/api/chats/team-leads/",
            {"content": "Lead sync"},
            format="json",
        )
        self.assertEqual(send_response.status_code, 201)
        self.assertEqual(
            collections[PRIVATE_MESSAGES].insert_one.call_args.args[0]["content"],
            "Lead sync",
        )
