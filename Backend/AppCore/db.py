import logging
import os
from functools import lru_cache
from urllib.parse import urlsplit

from django.conf import settings
from pymongo import ASCENDING, MongoClient
from pymongo.errors import PyMongoError


logger = logging.getLogger(__name__)


def get_mongodb_host():
    uri = getattr(
        settings,
        "MONGODB_URI",
        os.getenv("MONGODB_URI", "mongodb+srv://luxmoraisd_db_user:Luxmoraidb2026@nexus-app.u9vjwxd.mongodb.net/Luxmoraidb2026"),
    )
    try:
        return urlsplit(uri).hostname or "configured MongoDB"
    except ValueError:
        return "configured MongoDB"


@lru_cache(maxsize=1)
def get_database():
    uri = getattr(settings, "MONGODB_URI", os.getenv("MONGODB_URI", "mongodb+srv://luxmoraisd_db_user:Luxmoraidb2026@nexus-app.u9vjwxd.mongodb.net/Luxmoraidb2026"))
    db_name = getattr(settings, "MONGODB_DATABASE", os.getenv("MONGODB_DATABASE", "Luxmoraidb2026"))
    client = None
    try:
        client = MongoClient(
            uri,
            serverSelectionTimeoutMS=5000,
            tz_aware=True,
        )
        database = client[db_name]
        database.command("ping")
        logger.info("MongoDB connection test succeeded")

        database.users.create_index([("email", ASCENDING)], unique=True)
        database.users.create_index([("username", ASCENDING)], unique=True)
        database.users.create_index(
            [("employee_id_sequence", ASCENDING)],
            unique=True,
            sparse=True,
        )
        database.tokens.create_index([("token_hash", ASCENDING)], unique=True)
        database.tokens.create_index("expires_at", expireAfterSeconds=0)
        database.projects.create_index(
            [("created_by", ASCENDING), ("start_date", ASCENDING), ("name", ASCENDING)]
        )
        database.notifications.create_index(
            [("user_id", ASCENDING), ("deleted", ASCENDING), ("deleted_at", ASCENDING)],
            name="inbox_trash_expiry",
        )
        database.allocations.create_index(
            [
                ("project", ASCENDING),
                ("user", ASCENDING),
                ("month", ASCENDING),
            ],
            unique=True,
        )
        database.allocations.create_index([("project", ASCENDING), ("month", ASCENDING)])
        database.password_reset_otps.create_index(
            [("email", ASCENDING)],
            unique=True,
        )
        database.password_reset_otps.create_index("expires_at", expireAfterSeconds=0)
        database.team_invitations.create_index([("email", ASCENDING)], unique=True)
        database.team_invitations.create_index(
            [("token_hash", ASCENDING)],
            unique=True,
            sparse=True,
        )
        database.team_invitations.create_index("expires_at", expireAfterSeconds=0)
        database.access_requests.create_index(
            [
                ("requester_id", ASCENDING),
                ("request_type", ASCENDING),
                ("project_id", ASCENDING),
            ],
            unique=True,
            partialFilterExpression={"status": "pending"},
            name="one_pending_request_per_scope",
        )
        database.access_requests.create_index(
            [("status", ASCENDING), ("requested_at", -1)],
            name="access_request_review_queue",
        )
        database.access_requests.create_index(
            [("requester_id", ASCENDING), ("requested_at", -1)],
            name="access_request_requester_history",
        )
        database.board_assets.create_index([("created_at", -1)])
        database.chat_messages.create_index(
            [("conversation_id", ASCENDING), ("created_at", ASCENDING)]
        )
        database.chat_messages.create_index(
            [
                ("conversation_id", ASCENDING),
                ("sender_id", ASCENDING),
                ("read_by", ASCENDING),
            ]
        )
        database.private_chat_messages.create_index(
            [("conversation_id", ASCENDING), ("created_at", ASCENDING)]
        )
        database.private_chat_messages.create_index(
            [
                ("conversation_id", ASCENDING),
                ("sender_id", ASCENDING),
                ("read_by", ASCENDING),
            ]
        )
        database.private_chat_messages.create_index(
            [("attachments.id", ASCENDING)],
            sparse=True,
        )
        database.private_chat_conversations.create_index(
            [("type", ASCENDING), ("participants", ASCENDING)]
        )

        return database
    except PyMongoError as exc:
        if client is not None:
            client.close()
        logger.error(
            "MongoDB connection or initialization failed (%s)",
            type(exc).__name__,
        )
        raise


def ping_database():
    return get_database().command("ping")
