from django.urls import path
from rest_framework.routers import DefaultRouter
from ..views.access_requests import (
    AccessRequestDecisionView,
    AccessRequestListCreateView,
    ProjectAccessOptionsView,
)
from ..views.admin_search import AdminSearchView
from ..views.overview import (
    AdminProjectOverviewView,
    ProjectOverviewView,
    ProjectSprintOverviewView,
)
from ..views.trash import RestoreProjectView, RestoreTaskView, TrashListView
from ..views.views import ProjectViewSet

router = DefaultRouter()
router.register("projects", ProjectViewSet, basename="project")

urlpatterns = [
    path("trash/", TrashListView.as_view(), name="trash-list"),
    path(
        "trash/projects/<str:project_id>/restore/",
        RestoreProjectView.as_view(),
        name="trash-project-restore",
    ),
    path(
        "trash/tasks/<str:source>/<str:task_id>/restore/",
        RestoreTaskView.as_view(),
        name="trash-task-restore",
    ),
    path("admin/search/", AdminSearchView.as_view(), name="admin-search"),
    path("access-requests/", AccessRequestListCreateView.as_view(), name="access-requests"),
    path(
        "access-requests/<str:request_id>/decision/",
        AccessRequestDecisionView.as_view(),
        name="access-request-decision",
    ),
    path(
        "projects/access-options/",
        ProjectAccessOptionsView.as_view(),
        name="project-access-options",
    ),
    path(
        "projects/admin-overview/",
        AdminProjectOverviewView.as_view(),
        name="admin-project-overview",
    ),
    path(
        "projects/<str:project_id>/sprints/<str:sprint_id>/overview/",
        ProjectSprintOverviewView.as_view(),
        name="project-sprint-overview",
    ),
    path(
        "projects/<str:project_id>/overview/",
        ProjectOverviewView.as_view(),
        name="project-overview",
    ),
] + router.urls
