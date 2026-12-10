from django.urls import path

from .private_views import (
    DirectMessageReadView,
    DirectMessageUnreadView,
    DirectMessageView,
    PrivateChatAttachmentView,
    TeamChatListView,
    TeamChatReadView,
    TeamChatView,
    TeamLeadsChatReadView,
    TeamLeadsChatView,
)


urlpatterns = [
    path("direct/unread/", DirectMessageUnreadView.as_view(), name="private-direct-unread"),
    path("direct/<str:member_id>/", DirectMessageView.as_view(), name="private-direct"),
    path("direct/<str:member_id>/read/", DirectMessageReadView.as_view(), name="private-direct-read"),
    path("teams/", TeamChatListView.as_view(), name="private-team-list"),
    path("teams/<str:team_id>/", TeamChatView.as_view(), name="private-team"),
    path("teams/<str:team_id>/read/", TeamChatReadView.as_view(), name="private-team-read"),
    path("team-leads/", TeamLeadsChatView.as_view(), name="private-team-leads"),
    path("team-leads/read/", TeamLeadsChatReadView.as_view(), name="private-team-leads-read"),
    path("attachments/<str:attachment_id>/", PrivateChatAttachmentView.as_view(), name="private-chat-attachment"),
]
