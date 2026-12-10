from datetime import timedelta
from unittest.mock import ANY, Mock, patch

from bson import ObjectId
from django.test import SimpleTestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from AppCore.ActiveSprint.models import Task as ActiveTask
from AppCore.Backlog.models import Task as BacklogTask
from AppCore.models import MongoUser
from AppCore.Projects.views.trash import RestoreProjectView, RestoreTaskView
from AppCore.Projects.views.views import ProjectViewSet
from AppCore.trash import TRASH_RETENTION, item_expiration, purge_expired_trash


class TrashWorkflowTests(SimpleTestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.admin = MongoUser(
            id=ObjectId(),
            username="trash-admin",
            email="trash-admin@example.com",
            first_name="Trash",
            last_name="Admin",
            role="admin",
        )

    def test_task_delete_marks_existing_task_as_trashed(self):
        task = Mock(project_id="", sprint=None)
        task.soft_delete = Mock()
        get_object = Mock(return_value=task)
        request = self.factory.delete("/api/tasks/123/")
        force_authenticate(request, user=self.admin)

        with (
            patch("AppCore.Backlog.views.views.get_object_or_404", get_object),
            patch.object(
                BacklogTask.objects,
                "filter",
                return_value=Mock(first=Mock(return_value=None)),
            ),
        ):
            from AppCore.Backlog.views.views import TaskDetailView

            response = TaskDetailView.as_view()(request, task_id="123")

        self.assertEqual(response.status_code, 204)
        task.soft_delete.assert_called_once_with()

    def test_active_sprint_task_route_accepts_mongo_id_and_soft_deletes(self):
        task_id = str(ObjectId())
        task = Mock(project_id="", sprint=None)
        task.soft_delete = Mock()
        request = self.factory.delete(f"/api/tasks/{task_id}/")
        force_authenticate(request, user=self.admin)

        with (
            patch(
                "AppCore.ActiveSprint.views.views.get_object_or_404",
                return_value=task,
            ),
            patch.object(
                ActiveTask.objects,
                "filter",
                return_value=Mock(first=Mock(return_value=None)),
            ),
        ):
            from django.urls import resolve

            match = resolve(f"/api/tasks/{task_id}/")
            response = match.func(request, **match.kwargs)

        self.assertEqual(response.status_code, 204)
        task.soft_delete.assert_called_once_with()

    def test_restore_clears_soft_delete_without_recreating_task(self):
        deleted_at = timezone.now()
        task = Mock(
            pk=ObjectId(),
            deleted_at=deleted_at,
            project_id="",
            sprint=None,
        )
        task_manager = Mock()
        task_manager.select_related.return_value = task_manager
        task_manager.filter.return_value.update.return_value = 1
        task_manager.get.return_value = task
        serializer = Mock()
        serializer.return_value.data = {"id": str(task.pk), "title": "Original task"}
        request = self.factory.post("/api/trash/tasks/backlog/123/restore/")
        force_authenticate(request, user=self.admin)

        with (
            patch.object(BacklogTask, "all_objects", task_manager),
            patch("AppCore.Projects.views.trash.get_object_or_404", return_value=task),
            patch(
                "AppCore.Projects.views.trash.BacklogTaskSerializer",
                serializer,
            ),
        ):
            response = RestoreTaskView.as_view()(
                request,
                source="backlog",
                task_id=str(task.pk),
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["task"]["title"], "Original task")
        task_manager.filter.assert_called_once_with(
            pk=task.pk,
            deleted_at=deleted_at,
            deleted_at__gt=ANY,
        )
        task_manager.get.assert_called_once_with(pk=task.pk)

    def test_project_delete_and_restore_preserve_the_project_document(self):
        project_id = ObjectId()
        deleted_at = timezone.now()
        collection = Mock()
        project = {
            "_id": project_id,
            "key": "NEX-RESTORE",
            "name": "Restorable project",
        }
        collection.find_one.side_effect = [
            project,
            {**project, "deleted_at": deleted_at},
        ]
        collection.update_one.return_value.matched_count = 1
        delete_request = self.factory.delete(f"/api/projects/{project_id}/")
        force_authenticate(delete_request, user=self.admin)

        with patch(
            "AppCore.Projects.views.views.get_projects_collection",
            return_value=collection,
        ):
            delete_response = ProjectViewSet.as_view({"delete": "destroy"})(
                delete_request,
                pk=str(project_id),
            )

        self.assertEqual(delete_response.status_code, 204)
        collection.delete_one.assert_not_called()
        self.assertIn("deleted_at", collection.update_one.call_args.args[1]["$set"])

        restore_request = self.factory.post(
            f"/api/trash/projects/{project_id}/restore/"
        )
        force_authenticate(restore_request, user=self.admin)
        database = Mock(projects=collection)
        with patch(
            "AppCore.Projects.views.trash.get_database",
            return_value=database,
        ):
            restore_response = RestoreProjectView.as_view()(
                restore_request,
                project_id=str(project_id),
            )

        self.assertEqual(restore_response.status_code, 200)
        self.assertEqual(restore_response.data["project"]["name"], "Restorable project")
        self.assertEqual(
            collection.update_one.call_args.args[1],
            {"$unset": {"deleted_at": ""}},
        )

    def test_trash_retention_is_exactly_thirty_days(self):
        deleted_at = timezone.now()
        self.assertEqual(TRASH_RETENTION, timedelta(days=30))
        self.assertEqual(item_expiration(deleted_at), deleted_at + timedelta(days=30))

    def test_expired_tasks_are_permanently_purged(self):
        task = Mock(pk=ObjectId())
        backlog_manager = Mock()
        backlog_manager.filter.return_value.order_by.return_value = [task]
        active_manager = Mock()
        active_manager.filter.return_value.order_by.return_value = []
        database = Mock()
        database.projects.find.return_value = []
        database.board_assets.find.return_value = []
        now = timezone.now()

        with (
            patch("AppCore.trash.get_database", return_value=database),
            patch.object(BacklogTask, "all_objects", backlog_manager),
            patch(
                "AppCore.ActiveSprint.models.Task.all_objects",
                active_manager,
            ),
        ):
            result = purge_expired_trash(now=now)

        self.assertEqual(result["tasks"], 1)
        task.delete.assert_called_once_with()
        backlog_manager.filter.assert_called_once_with(
            deleted_at__isnull=False,
            deleted_at__lte=now - TRASH_RETENTION,
        )

    def test_expired_projects_are_purged_with_their_related_data(self):
        project_id = ObjectId()
        project = {"_id": project_id}
        backlog_manager = Mock()
        backlog_manager.filter.return_value.order_by.return_value = []
        active_manager = Mock()
        active_manager.filter.return_value.order_by.return_value = []
        database = Mock()
        database.projects.find.return_value = [project]
        database.projects.delete_one.return_value.deleted_count = 1
        now = timezone.now()

        with (
            patch("AppCore.trash.get_database", return_value=database),
            patch.object(BacklogTask, "all_objects", backlog_manager),
            patch(
                "AppCore.ActiveSprint.models.Task.all_objects",
                active_manager,
            ),
            patch(
                "AppCore.Projects.views.views.delete_project_data"
            ) as delete_project_data,
        ):
            result = purge_expired_trash(now=now)

        self.assertEqual(result["projects"], 1)
        delete_project_data.assert_called_once_with(database, project)
        database.projects.delete_one.assert_called_once_with(
            {
                "_id": project_id,
                "deleted_at": {"$lte": now - TRASH_RETENTION},
            }
        )
