from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from bson import ObjectId
from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient, APIRequestFactory

from AppCore.ActiveSprint.models import (
    Board as ActiveSprintBoard,
    Sprint as ActiveSprint,
    Task as ActiveSprintTask,
)
from AppCore.Backlog.models import (
    Board as BacklogBoard,
    Sprint as BacklogSprint,
    Task as BacklogTask,
)
from AppCore.HomePage.models import Task as WorkspaceTask
from AppCore.models import MongoUser
from AppCore.Auth.authentication import MongoTokenAuthentication
from AppCore.People.views import (
    _active_user_ids,
    _completed_task_counts,
    _completed_tasks_for,
)


User = get_user_model()


class CompletedTaskMetricsTests(TestCase):
    def setUp(self):
        self.member = User.objects.create_user(
            username="task-owner",
            email="task-owner@example.com",
            password="test-password",
        )
        self.other_member = User.objects.create_user(
            username="other-owner",
            email="other-owner@example.com",
            password="test-password",
        )

    def test_completed_counts_cover_existing_task_stores_and_exclude_trash(self):
        WorkspaceTask.objects.create(
            title="Workspace done",
            assignee=self.member,
            created_by=self.member,
            is_completed=True,
        )
        WorkspaceTask.objects.create(
            title="Workspace in progress",
            assignee=self.member,
            created_by=self.member,
            is_completed=False,
        )

        backlog_board = BacklogBoard.objects.create(name="Backlog")
        backlog_sprint = BacklogSprint.objects.create(
            board=backlog_board, name="Backlog sprint"
        )
        trashed_task = BacklogTask.objects.create(
            board=backlog_board,
            sprint=backlog_sprint,
            owner=self.member,
            title="Deleted task",
            status="Done",
        )
        trashed_task.soft_delete()
        BacklogTask.objects.create(
            board=backlog_board,
            sprint=backlog_sprint,
            owner=self.other_member,
            title="Other member task",
            status="Done",
        )

        active_board = ActiveSprintBoard.objects.create(name="Active sprint")
        active_sprint = ActiveSprint.objects.create(
            board=active_board, name="Active sprint"
        )
        ActiveSprintTask.objects.create(
            board=active_board,
            sprint=active_sprint,
            owner=self.member,
            title="Active sprint done",
            status="Done",
        )

        counts = _completed_task_counts()
        self.assertEqual(counts[str(self.member.pk)], 2)
        self.assertEqual(counts[str(self.other_member.pk)], 1)

        completed_tasks = _completed_tasks_for(self.member.pk)
        self.assertEqual(
            {task["title"] for task in completed_tasks},
            {"Workspace done", "Active sprint done"},
        )

    def test_count_updates_when_task_completion_changes(self):
        task = WorkspaceTask.objects.create(
            title="Completes later",
            assignee=self.member,
            created_by=self.member,
            is_completed=False,
        )
        self.assertEqual(_completed_task_counts().get(str(self.member.pk), 0), 0)

        task.is_completed = True
        task.save()

        self.assertEqual(_completed_task_counts()[str(self.member.pk)], 1)


class CompletedTaskAccessTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()
        self.member_id = ObjectId()
        self.member = {
            "_id": self.member_id,
            "username": "member",
            "email": "member@example.com",
            "first_name": "Member",
            "last_name": "User",
        }

    @patch("AppCore.People.views._completed_tasks_for", return_value=[])
    @patch("AppCore.People.views.get_database")
    def test_member_can_view_own_completed_tasks(
        self, get_database, completed_tasks_for
    ):
        database = get_database.return_value
        database.users.find_one.return_value = self.member
        self.client.force_authenticate(
            user=MongoUser(
                id=self.member_id,
                username="member",
                email="member@example.com",
                first_name="Member",
                last_name="User",
                role="user",
            )
        )

        response = self.client.get(
            f"/api/people/{self.member_id}/completed-tasks/"
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["tasks"], [])
        completed_tasks_for.assert_called_once_with(self.member_id)

    @patch("AppCore.People.views._completed_tasks_for")
    @patch("AppCore.People.views.get_database")
    def test_employee_cannot_view_another_members_completed_tasks(
        self, get_database, completed_tasks_for
    ):
        database = get_database.return_value
        database.users.find_one.return_value = self.member
        self.client.force_authenticate(
            user=MongoUser(
                id=ObjectId(),
                username="other",
                email="other@example.com",
                first_name="Other",
                last_name="User",
                role="user",
            )
        )

        response = self.client.get(
            f"/api/people/{self.member_id}/completed-tasks/"
        )

        self.assertEqual(response.status_code, 403)
        completed_tasks_for.assert_not_called()


class PeoplePresenceTests(SimpleTestCase):
    @patch("AppCore.People.views._completed_task_counts", return_value={})
    @patch("AppCore.People.views.get_database")
    def test_people_list_marks_only_recent_session_users_active(
        self, get_database, _completed_task_counts_mock
    ):
        active_id = ObjectId()
        inactive_id = ObjectId()
        database = get_database.return_value
        database.users.find.return_value.sort.return_value = [
            {"_id": active_id, "username": "active", "is_active": True},
            {"_id": inactive_id, "username": "inactive", "is_active": True},
        ]
        database.tokens.find.return_value = [{"user_id": str(active_id)}]
        client = APIClient()
        client.force_authenticate(
            user=MongoUser(
                id=ObjectId(),
                username="admin",
                email="admin@example.com",
                first_name="Admin",
                last_name="User",
                role="admin",
            )
        )

        response = client.get("/api/people/")

        self.assertEqual(response.status_code, 200)
        online_by_id = {person["id"]: person["isOnline"] for person in response.data}
        self.assertTrue(online_by_id[str(active_id)])
        self.assertFalse(online_by_id[str(inactive_id)])
        session_filter = database.tokens.find.call_args.args[0]
        self.assertIn("expires_at", session_filter)
        self.assertIn("last_used_at", session_filter)

    @patch("AppCore.Auth.authentication.get_database")
    def test_authentication_refreshes_stale_token_activity(self, get_database):
        user_id = ObjectId()
        token_id = ObjectId()
        token = "isolated-presence-token"
        database = get_database.return_value
        database.tokens.find_one.return_value = {
            "_id": token_id,
            "user_id": str(user_id),
            "expires_at": datetime.now(timezone.utc) + timedelta(days=1),
            "last_used_at": datetime.now(timezone.utc) - timedelta(minutes=2),
        }
        database.users.find_one.return_value = {
            "_id": user_id,
            "username": "active-user",
            "email": "active-user@example.com",
            "first_name": "Active",
            "last_name": "User",
            "role": "user",
            "is_active": True,
        }
        request = APIRequestFactory().get(
            "/api/people/",
            HTTP_AUTHORIZATION=f"Bearer {token}",
        )

        authenticated_user, authenticated_token = MongoTokenAuthentication().authenticate(
            request
        )

        self.assertEqual(authenticated_user.id, user_id)
        self.assertEqual(authenticated_token, token)
        update_filter, update_operation = database.tokens.update_one.call_args.args
        self.assertEqual(update_filter, {"_id": token_id})
        self.assertIn("last_used_at", update_operation["$set"])
        self.assertIsNotNone(update_operation["$set"]["last_used_at"].tzinfo)
