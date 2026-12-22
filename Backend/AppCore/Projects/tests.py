from unittest.mock import Mock, patch

from bson import ObjectId
from django.test import SimpleTestCase, override_settings
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.test import APIClient, APIRequestFactory

from AppCore.models import MongoUser
from AppCore.Projects.views.views import ProjectViewSet
from AppCore.project_access import (
    can_access_project,
    require_project_management_access,
)


@override_settings(NEXUS_ADMIN_EMAILS=frozenset({"admin@example.com"}))
class AccessRequestAPITests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()

    @patch("AppCore.Projects.views.access_requests.get_database")
    def test_employee_can_submit_a_team_lead_request(self, get_database):
        database = get_database.return_value
        database.access_requests.find_one.return_value = None
        request_id = ObjectId()
        database.access_requests.insert_one.return_value.inserted_id = request_id
        employee = MongoUser(
            id=ObjectId(),
            username="employee",
            email="employee@example.com",
            first_name="Employee",
            last_name="One",
            role="user",
        )
        self.client.force_authenticate(user=employee)

        response = self.client.post(
            "/api/access-requests/",
            {"request_type": "team_lead"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["id"], str(request_id))
        self.assertEqual(response.data["status"], "pending")
        inserted = database.access_requests.insert_one.call_args.args[0]
        self.assertEqual(inserted["requester_id"], str(employee.id))
        self.assertEqual(inserted["request_type"], "team_lead")
        self.assertEqual(inserted["current_role"], "user")
        self.assertEqual(inserted["requested_role"], "team_lead")

    @patch("AppCore.Projects.views.access_requests.get_database")
    def test_employee_can_submit_an_admin_access_request(self, get_database):
        database = get_database.return_value
        database.access_requests.find_one.return_value = None
        database.access_requests.insert_one.return_value.inserted_id = ObjectId()
        employee = MongoUser(
            id=ObjectId(),
            username="employee",
            email="employee@example.com",
            first_name="Employee",
            last_name="One",
            employee_id="LUX-SD-CHN-001",
            role="user",
        )
        self.client.force_authenticate(user=employee)

        response = self.client.post(
            "/api/access-requests/",
            {"request_type": "admin_access"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        inserted = database.access_requests.insert_one.call_args.args[0]
        self.assertEqual(inserted["employee_id"], "LUX-SD-CHN-001")
        self.assertEqual(inserted["current_role"], "user")
        self.assertEqual(inserted["requested_role"], "admin")
        self.assertEqual(inserted["status"], "pending")

    @patch("AppCore.Projects.views.access_requests._find_project")
    @patch("AppCore.project_access.get_database")
    @patch("AppCore.Projects.views.access_requests.get_database")
    def test_team_lead_can_request_view_only_project_access(
        self, access_request_database, project_access_database, find_project
    ):
        project_id = str(ObjectId())
        project = {
            "_id": ObjectId(project_id),
            "name": "Other team project",
            "key": "NEX-OTHER",
            "lead": "another@example.com",
        }
        database = Mock()
        database.projects.find_one.return_value = project
        database.projects.find.return_value = [project]
        database.access_requests.find.return_value = []
        database.access_requests.find_one.return_value = None
        database.access_requests.insert_one.return_value.inserted_id = ObjectId()
        access_request_database.return_value = database
        project_access_database.return_value = database
        find_project.return_value = project

        team_lead = MongoUser(
            id=ObjectId(),
            username="lead",
            email="lead@example.com",
            first_name="Project",
            last_name="Lead",
            role="team_lead",
        )
        self.client.force_authenticate(user=team_lead)

        response = self.client.post(
            "/api/access-requests/",
            {"request_type": "project_access", "project_id": project_id},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["project_id"], project_id)
        self.assertEqual(response.data["request_type"], "project_access")
        inserted = database.access_requests.insert_one.call_args.args[0]
        self.assertEqual(inserted["project_name"], "Other team project")

    @patch("AppCore.Projects.views.access_requests.get_database")
    def test_duplicate_pending_role_request_is_rejected(self, get_database):
        database = get_database.return_value
        database.access_requests.find_one.return_value = {
            "_id": ObjectId(),
            "requester_id": "employee-id",
            "request_type": "team_lead",
            "project_id": None,
            "status": "pending",
        }
        employee = MongoUser(
            id=ObjectId(),
            username="employee",
            email="employee@example.com",
            first_name="Employee",
            last_name="One",
            role="user",
        )
        self.client.force_authenticate(user=employee)

        response = self.client.post(
            "/api/access-requests/",
            {"request_type": "team_lead"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        database.access_requests.insert_one.assert_not_called()

    @patch("AppCore.Projects.views.access_requests.get_database")
    def test_admin_approval_promotes_employee_and_creates_notification(
        self, get_database
    ):
        request_id = ObjectId()
        requester_id = ObjectId()
        pending = {
            "_id": request_id,
            "requester_id": str(requester_id),
            "requester_name": "Employee One",
            "requester_email": "employee@example.com",
            "requester_role": "user",
            "request_type": "team_lead",
            "status": "pending",
        }
        claimed = {**pending, "review_lock": True}
        approved = {**pending, "status": "approved"}
        database = get_database.return_value
        database.access_requests.find_one_and_update.side_effect = [
            claimed,
            approved,
        ]
        database.access_requests.update_one.return_value.modified_count = 1
        database.users.update_one.return_value.modified_count = 1
        admin = MongoUser(
            id=ObjectId(),
            username="admin",
            email="admin@example.com",
            first_name="Admin",
            last_name="User",
            role="admin",
        )
        self.client.force_authenticate(user=admin)

        response = self.client.post(
            f"/api/access-requests/{request_id}/decision/",
            {"decision": "approved"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["status"], "approved")
        user_update = database.users.update_one.call_args
        self.assertEqual(
            user_update.args[1]["$set"]["role"],
            "team_lead",
        )
        database.notifications.insert_one.assert_called_once()

    @patch("AppCore.Projects.views.access_requests.get_database")
    def test_admin_approval_promotes_employee_to_admin(self, get_database):
        request_id = ObjectId()
        requester_id = ObjectId()
        pending = {
            "_id": request_id,
            "requester_id": str(requester_id),
            "requester_name": "Employee One",
            "requester_email": "employee@example.com",
            "requester_role": "user",
            "current_role": "user",
            "requested_role": "admin",
            "request_type": "admin_access",
            "status": "pending",
        }
        database = get_database.return_value
        database.access_requests.find_one_and_update.side_effect = [
            {**pending, "review_lock": True},
            {**pending, "status": "approved"},
        ]
        database.access_requests.update_one.return_value.modified_count = 1
        database.users.update_one.return_value.modified_count = 1
        admin = MongoUser(
            id=ObjectId(),
            username="admin",
            email="admin@example.com",
            first_name="Admin",
            last_name="User",
            role="admin",
        )
        self.client.force_authenticate(user=admin)

        response = self.client.post(
            f"/api/access-requests/{request_id}/decision/",
            {"decision": "approved"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["requested_role"], "admin")
        self.assertEqual(
            database.users.update_one.call_args.args[1]["$set"]["role"],
            "admin",
        )

    @patch("AppCore.Projects.views.access_requests.get_database")
    def test_admin_cannot_review_own_access_request(self, get_database):
        request_id = ObjectId()
        reviewer_id = ObjectId()
        database = get_database.return_value
        database.access_requests.find_one_and_update.return_value = {
            "_id": request_id,
            "requester_id": str(reviewer_id),
            "request_type": "admin_access",
            "status": "pending",
            "review_lock": True,
        }
        admin = MongoUser(
            id=reviewer_id,
            username="admin",
            email="admin@example.com",
            first_name="Admin",
            last_name="User",
            role="admin",
        )
        self.client.force_authenticate(user=admin)

        response = self.client.post(
            f"/api/access-requests/{request_id}/decision/",
            {"decision": "approved"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        database.users.update_one.assert_not_called()
        database.notifications.insert_one.assert_not_called()


class ProjectViewGrantTests(SimpleTestCase):
    @patch("AppCore.project_access.get_database")
    def test_matching_full_name_does_not_grant_project_access(self, get_database):
        assigned_user = MongoUser(
            id=ObjectId(),
            username="sam-sender",
            email="sam@example.com",
            employee_id="LUX-SD-CHN-098",
            first_name="Sam",
            last_name="Sender",
            role="user",
        )
        attacker = MongoUser(
            id=ObjectId(),
            username="different-user",
            email="different@example.com",
            employee_id="LUX-SD-CHN-099",
            first_name="Sam",
            last_name="Sender",
            role="user",
        )
        assigned_project = {
            "_id": ObjectId(),
            "members": [str(assigned_user.id)],
        }
        name_only_project = {
            "_id": ObjectId(),
            "members": ["Sam Sender"],
        }
        database = get_database.return_value
        database.projects.find.return_value = [
            assigned_project,
            name_only_project,
        ]
        database.access_requests.find.return_value = []

        self.assertTrue(can_access_project(assigned_user, str(assigned_project["_id"])))
        self.assertFalse(can_access_project(attacker, str(assigned_project["_id"])))
        self.assertFalse(can_access_project(attacker, str(name_only_project["_id"])))

    @patch("AppCore.project_access.get_database")
    def test_approved_view_grant_is_read_access_not_management_access(
        self, get_database
    ):
        user = MongoUser(
            id=ObjectId(),
            username="lead",
            email="lead@example.com",
            first_name="Project",
            last_name="Lead",
            role="team_lead",
        )
        project_id = str(ObjectId())
        project = {
            "_id": ObjectId(project_id),
            "lead": "another@example.com",
        }
        database = get_database.return_value
        database.projects.find.return_value = [project]
        database.projects.find_one.return_value = project
        database.access_requests.find.return_value = [
            {
                "project_id": project_id,
                "request_type": "project_access",
                "status": "approved",
            }
        ]

        self.assertTrue(can_access_project(user, project_id))
        database.access_requests.find.assert_called_once_with(
            {
                "requester_id": str(user.id),
                "request_type": "project_access",
                "status": "approved",
            },
            {"project_id": 1},
        )
        with self.assertRaises(PermissionDenied):
            require_project_management_access(user, project_id)

    @patch("AppCore.project_access.get_database")
    def test_removed_member_loses_access_even_with_an_approved_view_grant(
        self, get_database
    ):
        user = MongoUser(
            id=ObjectId(),
            username="removed-member",
            email="removed@example.com",
            first_name="Removed",
            last_name="Member",
            role="user",
        )
        project_id = str(ObjectId())
        project = {
            "_id": ObjectId(project_id),
            "members": [],
            "removed_member_ids": [str(user.id)],
        }
        database = get_database.return_value
        database.projects.find.return_value = [project]
        database.access_requests.find.return_value = [
            {
                "project_id": project_id,
                "request_type": "project_access",
                "status": "approved",
            }
        ]

        self.assertFalse(can_access_project(user, project_id))


class ProjectDescriptionUpdateTests(SimpleTestCase):
    @patch("AppCore.Projects.views.views.require_project_management_access")
    @patch("AppCore.Projects.views.views.require_project_access")
    @patch("AppCore.Projects.views.views.get_projects_collection")
    def test_assigned_team_lead_can_update_project_description(
        self, get_collection, require_access, require_management
    ):
        project_id = ObjectId()
        collection = get_collection.return_value
        collection.find_one.side_effect = [
            {"_id": project_id, "description": "Original description"},
            {"_id": project_id, "description": "Updated project summary"},
        ]
        request = APIRequestFactory().patch(
            f"/api/projects/{project_id}/",
            {"description": "Updated project summary"},
            format="json",
        )
        request.data = {"description": "Updated project summary"}
        request.user = MongoUser(
            id=ObjectId(),
            username="lead",
            email="lead@example.com",
            first_name="Project",
            last_name="Lead",
            role="team_lead",
        )

        response = ProjectViewSet().partial_update(request, pk=str(project_id))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["description"], "Updated project summary")
        collection.update_one.assert_called_once()
        self.assertEqual(
            collection.update_one.call_args.args[1]["$set"]["description"],
            "Updated project summary",
        )
        require_access.assert_called_once()
        require_management.assert_called_once()


@override_settings(NEXUS_ADMIN_EMAILS=frozenset({"admin@example.com"}))
class AdminProjectOverviewTests(SimpleTestCase):
    def test_admin_overview_counts_projects_sprints_tasks_and_members(self):
        project = {
            "_id": ObjectId(),
            "key": "NEX-1",
            "name": "Delivery project",
            "status": "Active",
        }
        sprints = [
            {"id": "backlog-sprint", "name": "Backlog Sprint", "tasks": [], "source": "backlog", "status_group": "upcoming"},
            {"id": "active-sprint", "name": "Active Sprint", "tasks": [], "source": "active_sprint", "status_group": "active"},
        ]
        tasks = [
            {"id": "task-1", "status": "Done"},
            {"id": "task-2", "status": "In Progress"},
        ]
        members = [
            {"id": "employee-1", "role": "user"},
            {"id": "lead-1", "role": "team_lead"},
        ]
        database = Mock()
        database.projects.find.return_value.sort.return_value = [project]
        database.eod_reports.find.return_value.sort.return_value = []
        database.users.find.return_value = [
            {"role": "user"},
            {"role": "team_lead"},
        ]
        admin = MongoUser(
            id=ObjectId(),
            username="admin",
            email="admin@example.com",
            first_name="Admin",
            last_name="User",
            role="admin",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=admin)

        with (
            patch("AppCore.Projects.views.overview.get_database", return_value=database),
            patch("AppCore.Projects.views.overview._sprints_for", return_value=sprints),
            patch("AppCore.Projects.views.overview._project_tasks", return_value=tasks),
            patch("AppCore.Projects.views.overview._serialize_members", return_value=members),
        ):
            response = self.client.get("/api/projects/admin-overview/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["stats"]["total_projects"], 1)
        self.assertEqual(response.data["stats"]["total_sprints"], 2)
        self.assertEqual(response.data["stats"]["total_tasks"], 2)
        self.assertEqual(response.data["stats"]["employee_count"], 1)
        self.assertEqual(response.data["stats"]["team_lead_count"], 1)
        self.assertEqual(response.data["projects"][0]["progress_percent"], 50)
        self.assertEqual(response.data["projects"][0]["team_members"], members)

    def test_admin_overview_includes_task_and_project_status_breakdown(self):
        project = {
            "_id": ObjectId(),
            "key": "NEX-2",
            "name": "Status project",
            "status": "On Hold",
        }
        tasks = [
            {"id": "done", "status": "Done"},
            {"id": "doing", "status": "In Progress"},
            {"id": "pending", "status": "Ready to start"},
        ]
        database = Mock()
        database.projects.find.return_value.sort.return_value = [project]
        database.eod_reports.find.return_value.sort.return_value = []
        database.users.find.return_value = []
        self.client = APIClient()
        self.client.force_authenticate(user=MongoUser(
            id=ObjectId(),
            username="admin",
            email="admin@example.com",
            first_name="Admin",
            last_name="User",
            role="admin",
        ))

        with (
            patch("AppCore.Projects.views.overview.get_database", return_value=database),
            patch("AppCore.Projects.views.overview._sprints_for", return_value=[]),
            patch("AppCore.Projects.views.overview._project_tasks", return_value=tasks),
            patch("AppCore.Projects.views.overview._serialize_members", return_value=[]),
        ):
            response = self.client.get("/api/projects/admin-overview/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["stats"]["project_status_counts"]["On Hold"], 1)
        self.assertEqual(response.data["stats"]["task_status_counts"], {
            "completed": 1,
            "in_progress": 1,
            "pending": 1,
        })
        self.assertEqual(response.data["stats"]["overall_progress_percent"], 33)

    def test_admin_overview_includes_employee_sprint_performance_and_report_history(self):
        project_id = ObjectId()
        sprint_id = "sprint-1"
        employee_id = str(ObjectId())
        project = {
            "_id": project_id,
            "key": "NEX-3",
            "name": "Analytics project",
            "status": "Active",
        }
        sprint_tasks = [
            {"id": "task-1", "status": "Done", "assignee": {"id": employee_id}},
            {"id": "task-2", "status": "In Progress", "assignee": {"id": employee_id}},
            {"id": "task-3", "status": "Ready to start", "assignee": {"id": employee_id}},
        ]
        sprint = {
            "id": sprint_id,
            "name": "Sprint 1",
            "source": "backlog",
            "status_group": "active",
            "tasks": sprint_tasks,
            "task_count": len(sprint_tasks),
        }
        member = {
            "id": employee_id,
            "name": "Employee One",
            "email": "employee@example.com",
            "role": "user",
        }
        reports = [
            {
                "project_id": str(project_id),
                "report_date": "2025-03-01",
                "progress": 40,
            },
            {
                "project_id": str(project_id),
                "report_date": "2025-03-01",
                "progress": 60,
            },
        ]
        database = Mock()
        database.projects.find.return_value.sort.return_value = [project]
        database.eod_reports.find.return_value.sort.return_value = reports
        database.users.find.return_value = []
        self.client = APIClient()
        self.client.force_authenticate(user=MongoUser(
            id=ObjectId(),
            username="admin",
            email="admin@example.com",
            first_name="Admin",
            last_name="User",
            role="admin",
        ))

        with (
            patch("AppCore.Projects.views.overview.get_database", return_value=database),
            patch("AppCore.Projects.views.overview._sprints_for", return_value=[sprint]),
            patch("AppCore.Projects.views.overview._project_tasks", return_value=sprint_tasks),
            patch("AppCore.Projects.views.overview._serialize_members", return_value=[member]),
        ):
            response = self.client.get("/api/projects/admin-overview/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        project_data = response.data["projects"][0]
        self.assertEqual(project_data["progress_history"], [{
            "date": "2025-03-01",
            "progress_percent": 50,
            "report_count": 2,
        }])
        self.assertEqual(project_data["employee_sprint_performance"], [{
            "employee_id": employee_id,
            "employee_name": "Employee One",
            "sprint_id": sprint_id,
            "sprint_name": "Sprint 1",
            "source": "backlog",
            "assigned_tasks": 3,
            "completed_tasks": 1,
            "in_progress_tasks": 1,
            "pending_tasks": 1,
            "completion_percent": 33,
        }])


@override_settings(NEXUS_ADMIN_EMAILS=frozenset({"admin@example.com"}))
class AdminProjectMemberAPITests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()

    @patch("AppCore.project_access.get_database")
    @patch("AppCore.Projects.views.views.get_database")
    @patch("AppCore.Projects.views.views.get_projects_collection")
    def test_admin_can_add_a_member_without_deleting_project_work(
        self, get_collection, get_view_database, get_access_database
    ):
        project_id = ObjectId()
        member_id = ObjectId()
        project = {"_id": project_id, "members": []}
        member = {
            "_id": member_id,
            "username": "employee",
            "email": "employee@example.com",
            "first_name": "Employee",
            "last_name": "One",
            "role": "user",
            "is_active": True,
        }
        collection = get_collection.return_value
        collection.find_one.return_value = project
        collection.update_one.return_value.matched_count = 1
        database = get_view_database.return_value
        database.users.find_one.return_value = member
        get_access_database.return_value = database
        self.client.force_authenticate(user=MongoUser(
            id=ObjectId(),
            username="admin",
            email="admin@example.com",
            first_name="Admin",
            last_name="User",
            role="admin",
        ))

        response = self.client.post(
            f"/api/projects/{project_id}/members/",
            {"member_id": str(member_id)},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(
            collection.update_one.call_args.args[1]["$set"]["members"],
            [str(member_id)],
        )
        self.assertEqual(response.data["member"]["email"], "employee@example.com")
        database.tasks.delete_many.assert_not_called()
        database.eod_reports.delete_many.assert_not_called()

    @patch("AppCore.project_access.get_database")
    @patch("AppCore.Projects.views.views.get_database")
    @patch("AppCore.Projects.views.views.get_projects_collection")
    def test_team_lead_cannot_assign_another_elevated_role(
        self, get_collection, get_view_database, get_access_database
    ):
        project_id = ObjectId()
        member_id = ObjectId()
        lead = MongoUser(
            id=ObjectId(),
            username="lead",
            email="lead@example.com",
            first_name="Project",
            last_name="Lead",
            role="team_lead",
        )
        project = {"_id": project_id, "members": [], "lead": lead.email}
        member = {
            "_id": member_id,
            "username": "other-lead",
            "email": "other-lead@example.com",
            "role": "team_lead",
            "is_active": True,
        }
        get_collection.return_value.find_one.return_value = project
        database = get_view_database.return_value
        database.users.find_one.return_value = member
        get_access_database.return_value.projects.find_one.return_value = project
        self.client.force_authenticate(user=lead)

        response = self.client.post(
            f"/api/projects/{project_id}/members/",
            {"member_id": str(member_id)},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        get_collection.return_value.update_one.assert_not_called()

    @patch("AppCore.project_access.get_database")
    @patch("AppCore.Projects.views.views.get_database")
    @patch("AppCore.Projects.views.views.get_projects_collection")
    def test_team_lead_can_add_employee_and_clear_its_removal_record(
        self, get_collection, get_view_database, get_access_database
    ):
        project_id = ObjectId()
        member_id = ObjectId()
        lead = MongoUser(
            id=ObjectId(),
            username="lead",
            email="lead@example.com",
            first_name="Project",
            last_name="Lead",
            role="team_lead",
        )
        project = {
            "_id": project_id,
            "lead": lead.email,
            "members": [],
            "removed_member_ids": [str(member_id)],
        }
        member = {
            "_id": member_id,
            "username": "employee",
            "email": "employee@example.com",
            "first_name": "Employee",
            "last_name": "One",
            "role": "user",
            "is_active": True,
        }
        collection = get_collection.return_value
        collection.find_one.return_value = project
        collection.update_one.return_value.matched_count = 1
        get_view_database.return_value.users.find_one.return_value = member
        get_access_database.return_value.projects.find_one.return_value = project
        self.client.force_authenticate(user=lead)

        response = self.client.post(
            f"/api/projects/{project_id}/members/",
            {"member_id": str(member_id)},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        updates = collection.update_one.call_args.args[1]["$set"]
        self.assertEqual(updates["members"], [str(member_id)])
        self.assertEqual(updates["removed_member_ids"], [])

    @patch("AppCore.project_access.get_database")
    @patch("AppCore.Projects.views.views.get_database")
    @patch("AppCore.Projects.views.views.get_projects_collection")
    def test_team_lead_can_remove_member_and_tombstone_revokes_access(
        self, get_collection, get_view_database, get_access_database
    ):
        project_id = ObjectId()
        member_id = ObjectId()
        lead = MongoUser(
            id=ObjectId(),
            username="lead",
            email="lead@example.com",
            first_name="Project",
            last_name="Lead",
            role="team_lead",
        )
        project = {
            "_id": project_id,
            "lead": lead.email,
            "members": [str(member_id)],
        }
        member = {
            "_id": member_id,
            "username": "employee",
            "email": "employee@example.com",
            "first_name": "Employee",
            "last_name": "One",
            "role": "user",
            "is_active": True,
        }
        collection = get_collection.return_value
        collection.find_one.return_value = project
        collection.update_one.return_value.matched_count = 1
        get_view_database.return_value.users.find_one.return_value = member
        get_access_database.return_value.projects.find_one.return_value = project
        self.client.force_authenticate(user=lead)

        response = self.client.delete(
            f"/api/projects/{project_id}/members/",
            {"member_id": str(member_id)},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        updates = collection.update_one.call_args.args[1]["$set"]
        self.assertEqual(updates["members"], [])
        self.assertEqual(updates["removed_member_ids"], [str(member_id)])

    @patch("AppCore.project_access.get_database")
    @patch("AppCore.Projects.views.views.get_database")
    @patch("AppCore.Projects.views.views.get_projects_collection")
    def test_admin_can_remove_a_member_without_deleting_existing_work(
        self, get_collection, get_view_database, get_access_database
    ):
        project_id = ObjectId()
        member_id = ObjectId()
        project = {"_id": project_id, "members": [str(member_id)]}
        member = {
            "_id": member_id,
            "username": "employee",
            "email": "employee@example.com",
            "first_name": "Employee",
            "last_name": "One",
            "role": "user",
            "is_active": True,
        }
        collection = get_collection.return_value
        collection.find_one.return_value = project
        collection.update_one.return_value.matched_count = 1
        database = get_view_database.return_value
        database.users.find_one.return_value = member
        get_access_database.return_value = database
        self.client.force_authenticate(user=MongoUser(
            id=ObjectId(),
            username="admin",
            email="admin@example.com",
            first_name="Admin",
            last_name="User",
            role="admin",
        ))

        response = self.client.delete(
            f"/api/projects/{project_id}/members/",
            {"member_id": str(member_id)},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(
            collection.update_one.call_args.args[1]["$set"]["members"],
            [],
        )
        database.tasks.delete_many.assert_not_called()
        database.eod_reports.delete_many.assert_not_called()

    @patch("AppCore.project_access.get_database")
    @patch("AppCore.Projects.views.views.get_database")
    @patch("AppCore.Projects.views.views.get_projects_collection")
    def test_name_only_membership_cannot_be_removed_by_matching_name(
        self, get_collection, get_view_database, get_access_database
    ):
        project_id = ObjectId()
        member_id = ObjectId()
        project = {"_id": project_id, "members": ["Employee One"]}
        member = {
            "_id": member_id,
            "username": "different-user",
            "email": "different@example.com",
            "first_name": "Employee",
            "last_name": "One",
            "role": "user",
            "is_active": True,
        }
        collection = get_collection.return_value
        collection.find_one.return_value = project
        database = get_view_database.return_value
        database.users.find_one.return_value = member
        get_access_database.return_value.projects.find_one.return_value = project
        self.client.force_authenticate(user=MongoUser(
            id=ObjectId(),
            username="admin",
            email="admin@example.com",
            first_name="Admin",
            last_name="User",
            role="admin",
        ))

        response = self.client.delete(
            f"/api/projects/{project_id}/members/",
            {"member_id": str(member_id)},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        collection.update_one.assert_not_called()


@override_settings(NEXUS_ADMIN_EMAILS=frozenset({"admin@example.com"}))
class AdminSearchAPITests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()

    @patch("AppCore.Projects.views.admin_search.get_database")
    def test_employee_cannot_use_admin_workspace_search(self, get_database):
        self.client.force_authenticate(user=MongoUser(
            id=ObjectId(),
            username="employee",
            email="employee@example.com",
            first_name="Employee",
            last_name="One",
            role="user",
        ))

        response = self.client.get("/api/admin/search/?q=delivery")

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        get_database.assert_not_called()

    @patch("AppCore.Projects.views.admin_search.ActiveTask")
    @patch("AppCore.Projects.views.admin_search.BacklogTask")
    @patch("AppCore.Projects.views.admin_search.ActiveSprint")
    @patch("AppCore.Projects.views.admin_search.BacklogSprint")
    @patch("AppCore.Projects.views.admin_search.get_database")
    def test_admin_search_returns_matching_project_results(
        self, get_database, backlog_sprint, active_sprint, backlog_task, active_task
    ):
        project = {
            "_id": ObjectId(),
            "name": "Delivery workspace",
            "key": "NEX-DEL",
            "status": "Active",
        }
        database = get_database.return_value
        database.projects.find.return_value.limit.return_value = [project]
        database.users.find.return_value.limit.return_value = []
        for model in (backlog_sprint, active_sprint, backlog_task, active_task):
            model.objects.filter.return_value.order_by.return_value = []
        self.client.force_authenticate(user=MongoUser(
            id=ObjectId(),
            username="admin",
            email="admin@example.com",
            first_name="Admin",
            last_name="User",
            role="admin",
        ))

        response = self.client.get("/api/admin/search/?q=delivery")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["results"][0]["type"], "project")
        self.assertEqual(response.data["results"][0]["label"], "Delivery workspace")
