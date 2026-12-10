import json
import logging
import mimetypes
from datetime import datetime, timezone
from pathlib import PurePosixPath

from bson import ObjectId
from django.http import FileResponse
from gridfs import GridFSBucket
from pymongo import ASCENDING, DESCENDING
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ..Auth.role_permissions import RoleModulePermission, get_effective_role
from ..db import get_database
from ..project_access import (
    project_is_assigned_to,
    project_member_identities,
)


logger = logging.getLogger(__name__)
PRIVATE_MESSAGES = "private_chat_messages"
PRIVATE_CONVERSATIONS = "private_chat_conversations"
MAX_MESSAGE_LENGTH = 5000
MAX_FILE_SIZE = 25 * 1024 * 1024
MAX_TOTAL_FILE_SIZE = 100 * 1024 * 1024
MAX_ATTACHMENTS = 10
BLOCKED_EXTENSIONS = {
    ".bat", ".cmd", ".com", ".dll", ".exe", ".hta", ".html", ".htm",
    ".jar", ".js", ".msi", ".php", ".ps1", ".py", ".scr", ".sh",
    ".svg", ".vbs",
}
INLINE_IMAGE_TYPES = {
    ".gif": "image/gif",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}
MESSAGE_PAGE_SIZE = 50


def _user_id(user):
    return str(getattr(user, "id", "") or "")


def _find_user(database, user_id):
    if not ObjectId.is_valid(user_id):
        return None
    user = database.users.find_one({"_id": ObjectId(user_id)})
    if user is None or user.get("is_active") is False:
        return None
    return user


def _display_name(user):
    full_name = " ".join(
        part
        for part in (
            str(user.get("first_name", "")).strip(),
            str(user.get("last_name", "")).strip(),
        )
        if part
    )
    return full_name or user.get("username") or user.get("email") or "Nexus member"


def _user_summary(user):
    return {
        "id": str(user["_id"]),
        "name": _display_name(user),
        "email": user.get("email", ""),
        "photo": (user.get("profile") or {}).get("photo", ""),
        "role": user.get("role", "user"),
    }


def _document_identities(user):
    identities = {
        str(user.get("_id", "")).casefold(),
        str(user.get("email", "")).casefold(),
        str(user.get("username", "")).casefold(),
        str(user.get("employee_id", "")).casefold(),
    }
    return identities - {""}


def _get_project(database, project_id):
    if ObjectId.is_valid(project_id):
        project = database.projects.find_one({"_id": ObjectId(project_id)})
        if project is not None:
            return project
    return database.projects.find_one(
        {"$or": [{"id": project_id}, {"key": project_id}]}
    )


def _team_members(database, project):
    identities = project_member_identities(project)
    if not identities:
        return []

    members = []
    for user in database.users.find({"is_active": {"$ne": False}}):
        if identities.intersection(_document_identities(user)):
            members.append(_user_summary(user))
    return members


def _team_context(request, team_id):
    database = get_database()
    project = _get_project(database, team_id)
    if (
        project is None
        or project.get("deleted_at") is not None
        or not project_is_assigned_to(request.user, project)
    ):
        return None
    project_id = str(project.get("_id", project.get("id", "")))
    members = _team_members(database, project)
    return {
        "id": f"team:{project_id}",
        "type": "team",
        "title": project.get("name") or "Team chat",
        "participants": [member["id"] for member in members],
        "members": members,
        "team_id": project_id,
    }


def _team_lead_context(request):
    if get_effective_role(request.user) != "team_lead":
        return None
    database = get_database()
    active_projects = [
        project
        for project in database.projects.find({})
        if project.get("deleted_at") is None
    ]
    projects = [
        project
        for project in active_projects
        if project_is_assigned_to(request.user, project)
    ]
    if not projects:
        return None

    authorized_projects = {
        str(project.get("_id", project.get("id", "")))
        for project in projects
    }
    members = []
    for user in database.users.find(
        {"role": "team_lead", "is_active": {"$ne": False}}
    ):
        identities = _document_identities(user)
        if any(
            identities.intersection(project_member_identities(project))
            for project in active_projects
        ):
            members.append(_user_summary(user))
    return {
        "id": "team-leads",
        "type": "team_leads",
        "title": "Project Team Leads",
        "participants": [member["id"] for member in members],
        "members": members,
        "project_ids": authorized_projects,
    }


def _direct_context(request, member_id):
    database = get_database()
    current_id = _user_id(request.user)
    member = _find_user(database, member_id)
    if member is None or str(member["_id"]) == current_id:
        return None
    member_summary = _user_summary(member)
    participants = sorted((current_id, member_summary["id"]))
    return {
        "id": f"dm:{participants[0]}:{participants[1]}",
        "type": "direct",
        "title": member_summary["name"],
        "participants": participants,
        "members": [member_summary],
        "recipient": member_summary,
    }


def _ensure_conversation(database, context):
    now = datetime.now(timezone.utc)
    database[PRIVATE_CONVERSATIONS].update_one(
        {"_id": context["id"]},
        {
            "$setOnInsert": {
                "type": context["type"],
                "participants": context["participants"],
                "created_at": now,
                "updated_at": now,
            }
        },
        upsert=True,
    )


def _unread_count(database, conversation_id, user_id):
    return database[PRIVATE_MESSAGES].count_documents(
        {
            "conversation_id": conversation_id,
            "sender_id": {"$ne": user_id},
            "read_by": {"$ne": user_id},
        }
    )


def _parse_timestamp(value):
    if not value:
        return None
    try:
        timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        return False
    if timestamp.tzinfo is None:
        timestamp = timestamp.replace(tzinfo=timezone.utc)
    return timestamp


def _serialize_message(message, sender):
    attachments = []
    for attachment in message.get("attachments", []):
        attachments.append(
            {
                "id": attachment["id"],
                "filename": attachment["filename"],
                "size": attachment["size"],
                "content_type": attachment["content_type"],
                "download_url": f"/api/chats/attachments/{attachment['id']}/",
            }
        )
    return {
        "id": str(message["_id"]),
        "conversation_id": message["conversation_id"],
        "sender": _user_summary(sender) if sender else {
            "id": message["sender_id"],
            "name": "Nexus member",
            "photo": "",
        },
        "content": message.get("content", ""),
        "created_at": message["created_at"].isoformat(),
        "read_by": message.get("read_by", []),
        "mentions": message.get("mentions", []),
        "attachments": attachments,
    }


def _serialize_messages(database, messages):
    sender_ids = {
        message["sender_id"]
        for message in messages
        if ObjectId.is_valid(message.get("sender_id", ""))
    }
    user_ids = [ObjectId(user_id) for user_id in sender_ids]
    users = (
        database.users.find({"_id": {"$in": user_ids}})
        if user_ids
        else []
    )
    users_by_id = {str(user["_id"]): user for user in users}
    return [
        _serialize_message(message, users_by_id.get(message["sender_id"]))
        for message in messages
    ]


def _attachment_files(request):
    files = request.FILES.getlist("files")
    if len(files) > MAX_ATTACHMENTS:
        return None, "A message can include up to 10 attachments."
    if any(file.size > MAX_FILE_SIZE for file in files):
        return None, "Each attachment must be 25 MB or smaller."
    if sum(file.size for file in files) > MAX_TOTAL_FILE_SIZE:
        return None, "The combined attachments must be 100 MB or smaller."
    for uploaded in files:
        suffix = PurePosixPath(uploaded.name.replace("\\", "/")).suffix.lower()
        if suffix in BLOCKED_EXTENSIONS:
            return None, f"Files with the {suffix or 'selected'} extension are not allowed."
    return files, None


def _parse_mentions(raw_mentions):
    if raw_mentions in (None, ""):
        return []
    if isinstance(raw_mentions, str):
        try:
            raw_mentions = json.loads(raw_mentions)
        except ValueError:
            return None
    if not isinstance(raw_mentions, list):
        return None
    mentions = list(dict.fromkeys(str(value) for value in raw_mentions))
    return mentions if len(mentions) <= 30 else None


def _post_message(request, context):
    database = get_database()
    content = request.data.get("content", "")
    if not isinstance(content, str):
        return Response(
            {"content": "Message content must be a string."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    content = content.strip()
    if len(content) > MAX_MESSAGE_LENGTH:
        return Response(
            {"content": f"Messages must be {MAX_MESSAGE_LENGTH} characters or fewer."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    files, file_error = _attachment_files(request)
    if file_error:
        return Response({"files": file_error}, status=status.HTTP_400_BAD_REQUEST)
    if not content and not files:
        return Response(
            {"content": "Add a message or attachment before sending."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    mentions = _parse_mentions(request.data.get("mentions"))
    if mentions is None:
        return Response(
            {"mentions": "Mentions must be a list of member IDs."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    allowed_mentions = set(context["participants"])
    if not set(mentions).issubset(allowed_mentions):
        return Response(
            {"mentions": "Only members of this conversation can be mentioned."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    now = datetime.now(timezone.utc)
    sender_id = _user_id(request.user)
    message = {
        "conversation_id": context["id"],
        "sender_id": sender_id,
        "content": content,
        "mentions": mentions,
        "created_at": now,
        "read_by": [sender_id],
        "attachments": [],
    }
    bucket = (
        GridFSBucket(database, bucket_name="private_chat_attachments")
        if files
        else None
    )
    stored_file_ids = []
    try:
        for uploaded in files:
            filename = PurePosixPath(
                uploaded.name.replace("\\", "/")
            ).name or "attachment"
            suffix = PurePosixPath(filename).suffix.lower()
            content_type = (
                INLINE_IMAGE_TYPES.get(suffix)
                or mimetypes.guess_type(filename)[0]
                or "application/octet-stream"
            )
            attachment_id = str(ObjectId())
            gridfs_id = bucket.upload_from_stream(
                filename,
                uploaded,
                metadata={
                    "content_type": content_type,
                    "conversation_id": context["id"],
                    "sender_id": sender_id,
                },
            )
            stored_file_ids.append(gridfs_id)
            message["attachments"].append(
                {
                    "id": attachment_id,
                    "filename": filename,
                    "size": uploaded.size,
                    "content_type": content_type,
                    "gridfs_id": gridfs_id,
                }
            )
        _ensure_conversation(database, context)
        result = database[PRIVATE_MESSAGES].insert_one(message)
        message["_id"] = result.inserted_id
    except Exception:
        logger.exception("Unable to persist private chat message or attachments.")
        if bucket is not None:
            for file_id in stored_file_ids:
                bucket.delete(file_id)
        return Response(
            {"detail": "Unable to send the message. Please try again."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    sender = database.users.find_one({"_id": request.user.id})
    return Response(
        {"message": _serialize_message(message, sender)},
        status=status.HTTP_201_CREATED,
    )


class PrivateChatChannelView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def resolve_context(self, request, **kwargs):
        raise NotImplementedError

    def get(self, request, **kwargs):
        context = self.resolve_context(request, **kwargs)
        if context is None:
            return Response({"detail": "Conversation not found."}, status=status.HTTP_404_NOT_FOUND)

        database = get_database()
        _ensure_conversation(database, context)
        query = {"conversation_id": context["id"]}
        after = _parse_timestamp(request.query_params.get("after"))
        before = _parse_timestamp(request.query_params.get("before"))
        if after is False or before is False:
            return Response(
                {"detail": "Use a valid ISO-8601 timestamp for message pagination."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if after:
            query["created_at"] = {"$gt": after}
            found = list(
                database[PRIVATE_MESSAGES]
                .find(query)
                .sort([("created_at", ASCENDING), ("_id", ASCENDING)])
                .limit(MESSAGE_PAGE_SIZE + 1)
            )
            has_more = len(found) > MESSAGE_PAGE_SIZE
            messages = found[:MESSAGE_PAGE_SIZE]
        else:
            if before:
                query["created_at"] = {"$lt": before}
            found = list(
                database[PRIVATE_MESSAGES]
                .find(query)
                .sort([("created_at", DESCENDING), ("_id", DESCENDING)])
                .limit(MESSAGE_PAGE_SIZE + 1)
            )
            has_more = len(found) > MESSAGE_PAGE_SIZE
            messages = list(reversed(found[:MESSAGE_PAGE_SIZE]))

        return Response(
            {
                "conversation": {
                    "id": context["id"],
                    "type": context["type"],
                    "title": context["title"],
                    "recipient": context.get("recipient"),
                    "members": context["members"],
                },
                "messages": _serialize_messages(database, messages),
                "has_more": has_more,
                "unread_count": _unread_count(
                    database, context["id"], _user_id(request.user)
                ),
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request, **kwargs):
        context = self.resolve_context(request, **kwargs)
        if context is None:
            return Response({"detail": "Conversation not found."}, status=status.HTTP_404_NOT_FOUND)
        return _post_message(request, context)


class PrivateChatReadView(PrivateChatChannelView):
    def post(self, request, **kwargs):
        context = self.resolve_context(request, **kwargs)
        if context is None:
            return Response({"detail": "Conversation not found."}, status=status.HTTP_404_NOT_FOUND)
        database = get_database()
        _ensure_conversation(database, context)
        user_id = _user_id(request.user)
        database[PRIVATE_MESSAGES].update_many(
            {
                "conversation_id": context["id"],
                "sender_id": {"$ne": user_id},
                "read_by": {"$ne": user_id},
            },
            {"$addToSet": {"read_by": user_id}},
        )
        return Response(
            {"unread_count": _unread_count(database, context["id"], user_id)},
            status=status.HTTP_200_OK,
        )


class DirectMessageView(PrivateChatChannelView):
    def resolve_context(self, request, member_id, **kwargs):
        return _direct_context(request, member_id)


class DirectMessageReadView(PrivateChatReadView):
    def resolve_context(self, request, member_id, **kwargs):
        return _direct_context(request, member_id)


class TeamChatView(PrivateChatChannelView):
    def resolve_context(self, request, team_id, **kwargs):
        return _team_context(request, team_id)


class TeamChatReadView(PrivateChatReadView):
    def resolve_context(self, request, team_id, **kwargs):
        return _team_context(request, team_id)


class TeamLeadsChatView(PrivateChatChannelView):
    def resolve_context(self, request, **kwargs):
        return _team_lead_context(request)


class TeamLeadsChatReadView(PrivateChatReadView):
    def resolve_context(self, request, **kwargs):
        return _team_lead_context(request)


class TeamChatListView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request):
        database = get_database()
        teams = []
        for project in database.projects.find({}):
            if (
                project.get("deleted_at") is not None
                or not project_is_assigned_to(request.user, project)
            ):
                continue
            context = _team_context(request, str(project.get("_id", "")))
            if context is None:
                continue
            teams.append(
                {
                    "id": context["team_id"],
                    "name": context["title"],
                    "members": context["members"],
                    "unread_count": _unread_count(
                        database, context["id"], _user_id(request.user)
                    ),
                }
            )
        return Response({"teams": teams}, status=status.HTTP_200_OK)


class DirectMessageUnreadView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request):
        database = get_database()
        user_id = _user_id(request.user)
        conversations = database[PRIVATE_CONVERSATIONS].find(
            {"type": "direct", "participants": user_id}
        )
        unread_by_member = {}
        for conversation in conversations:
            unread_count = _unread_count(database, conversation["_id"], user_id)
            other_ids = [
                participant
                for participant in conversation["participants"]
                if participant != user_id
            ]
            if unread_count and other_ids:
                unread_by_member[other_ids[0]] = unread_count
        return Response({"unread_by_member": unread_by_member}, status=status.HTTP_200_OK)


class PrivateChatAttachmentView(APIView):
    permission_classes = [IsAuthenticated, RoleModulePermission]

    def get(self, request, attachment_id):
        database = get_database()
        message = database[PRIVATE_MESSAGES].find_one(
            {"attachments.id": attachment_id}
        )
        if message is None:
            return Response(
                {"detail": "Attachment not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        conversation_id = message["conversation_id"]
        if conversation_id.startswith("dm:"):
            participants = conversation_id.split(":")[1:]
            context = (
                {"participants": participants}
                if _user_id(request.user) in participants
                else None
            )
        elif conversation_id.startswith("team:"):
            context = _team_context(request, conversation_id.split(":", 1)[1])
        elif conversation_id == "team-leads":
            context = _team_lead_context(request)
        else:
            context = None

        if context is None:
            return Response(
                {"detail": "Attachment not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        attachment = next(
            item
            for item in message.get("attachments", [])
            if item.get("id") == attachment_id
        )
        suffix = PurePosixPath(attachment["filename"]).suffix.lower()
        content_type = INLINE_IMAGE_TYPES.get(suffix, "application/octet-stream")
        try:
            stream = GridFSBucket(
                database, bucket_name="private_chat_attachments"
            ).open_download_stream(attachment["gridfs_id"])
        except Exception:
            logger.exception("Unable to read private chat attachment.")
            return Response(
                {"detail": "Attachment data is unavailable."},
                status=status.HTTP_404_NOT_FOUND,
            )

        response = FileResponse(
            stream,
            as_attachment=suffix not in INLINE_IMAGE_TYPES,
            filename=attachment["filename"],
            content_type=content_type,
        )
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Security-Policy"] = "sandbox"
        return response
