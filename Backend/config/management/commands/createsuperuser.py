import getpass
import os
import re
from datetime import datetime, timezone

from bson import ObjectId
from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from pymongo.errors import DuplicateKeyError, PyMongoError

from AppCore.Auth.serializers.signup import EMPLOYEE_ID_PATTERN
from AppCore.db import get_database, get_mongodb_host

INITIAL_ADMIN_SETUP_ID = "nexus_initial_admin_bootstrap"


class Command(BaseCommand):
    help = "Create the initial Nexus Admin in the MongoDB users collection."

    def add_arguments(self, parser):
        parser.add_argument("--username")
        parser.add_argument("--email")
        parser.add_argument("--employee-id")
        parser.add_argument("--first-name")
        parser.add_argument("--last-name")
        parser.add_argument("--noinput", "--no-input", action="store_true", dest="noinput")

    def _read_value(self, label, value=None, default=""):
        if value is not None:
            return str(value).strip()
        suffix = f" [{default}]" if default else ""
        try:
            entered = input(f"{label}{suffix}: ").strip()
        except EOFError as exc:
            raise CommandError(
                "No interactive terminal input is available. Run this command "
                "interactively or provide the values with command options."
            ) from exc
        return entered or default

    def _get_password(self, noinput):
        if noinput:
            password = os.environ.get("NEXUS_INITIAL_ADMIN_PASSWORD", "")
            if not password:
                raise CommandError(
                    "Set NEXUS_INITIAL_ADMIN_PASSWORD when using --noinput."
                )
            return password

        password = getpass.getpass("Password: ")
        confirmation = getpass.getpass("Password (again): ")
        if password != confirmation:
            raise CommandError("The two password fields didn't match.")
        return password

    def handle(self, *args, **options):
        noinput = options["noinput"]
        if noinput:
            employee_id = (
                options["employee_id"] or options["username"] or ""
            ).strip().upper()
            username = (options["username"] or employee_id).strip()
            email = (options["email"] or "").strip().lower()
            first_name = (options["first_name"] or username).strip()
            last_name = (options["last_name"] or "").strip()
            if not employee_id or not email:
                raise CommandError(
                    "--noinput requires --employee-id (or --username) and --email."
                )
        else:
            employee_id = self._read_value(
                "Employee ID",
                options["employee_id"],
                default=options["username"] or "",
            ).upper()
            username = self._read_value(
                "Username",
                options["username"],
                default=employee_id,
            )
            email = self._read_value("Email address", options["email"]).lower()
            first_name = self._read_value(
                "First name",
                options["first_name"],
                default=username,
            )
            last_name = self._read_value("Last name", options["last_name"])

        if not re.fullmatch(EMPLOYEE_ID_PATTERN, employee_id):
            raise CommandError(
                "Use an Employee ID from LUX-SD-CHN/BNG/HYD-001 through -999."
            )
        try:
            validate_email(email)
        except ValidationError as exc:
            raise CommandError("Enter a valid email address.") from exc
        if not username or not first_name:
            raise CommandError("Username and first name are required.")

        password = self._get_password(noinput)
        if len(password) < 8:
            raise CommandError("Password must contain at least 8 characters.")

        try:
            database = get_database()
        except PyMongoError as exc:
            raise CommandError(
                f"Could not connect to MongoDB at {get_mongodb_host()} "
                f"({type(exc).__name__}). Check that the Atlas cluster is running, "
                "your current public IP is allowed in Atlas Network Access, and "
                "your network permits outbound TLS connections to MongoDB. "
                "Copy the current connection string from Atlas and do not disable TLS."
            ) from exc
        marker = database.settings.find_one({"_id": INITIAL_ADMIN_SETUP_ID})
        if marker is not None and (
            marker.get("employee_id") != employee_id
            or marker.get("status") != "in_progress"
        ):
            raise CommandError(
                "Initial Admin setup has already completed. Future role changes "
                "must use the Admin approval workflow."
            )
        if marker is None:
            marker = {
                "_id": INITIAL_ADMIN_SETUP_ID,
                "employee_id": employee_id,
                "status": "in_progress",
                "created_at": datetime.now(timezone.utc),
            }
            try:
                database.settings.insert_one(marker)
            except DuplicateKeyError:
                marker = database.settings.find_one(
                    {"_id": INITIAL_ADMIN_SETUP_ID}
                )
                if marker is None or (
                    marker.get("employee_id") != employee_id
                    or marker.get("status") != "in_progress"
                ):
                    raise CommandError(
                        "Initial Admin setup has already started for another "
                        "Employee ID or has completed."
                    )

        existing = database.users.find_one({"employee_id": employee_id})
        duplicate_email = database.users.find_one({"email": email})
        duplicate_username = database.users.find_one({"username": username})
        for duplicate in (duplicate_email, duplicate_username):
            if duplicate and (existing is None or duplicate["_id"] != existing["_id"]):
                raise CommandError(
                    "The email or username is already assigned to another account."
                )

        employee_id_sequence = int(employee_id[-3:])
        if existing is None and database.users.find_one(
            {"employee_id_sequence": employee_id_sequence}
        ):
            raise CommandError(
                "This Employee ID number is already assigned to another account."
            )

        now = datetime.now(timezone.utc)
        password_hash = make_password(password)
        if existing is None:
            user_document = {
                "_id": ObjectId(),
                "username": username,
                "email": email,
                "employee_id": employee_id,
                "employee_id_sequence": employee_id_sequence,
                "first_name": first_name,
                "last_name": last_name,
                "password_hash": password_hash,
                "role": "user",
                "is_active": True,
                "created_at": now,
                "updated_at": now,
            }
            try:
                database.users.insert_one(user_document)
            except DuplicateKeyError as exc:
                raise CommandError(
                    "An account with this Employee ID, username, or email already exists."
                ) from exc
            target_id = user_document["_id"]
        else:
            target_id = existing["_id"]

        database.users.update_many(
            {"role": "admin", "_id": {"$ne": target_id}},
            {"$set": {"role": "user", "updated_at": now}},
        )
        result = database.users.update_one(
            {"_id": target_id},
            {
                "$set": {
                    "username": username,
                    "email": email,
                    "employee_id": employee_id,
                    "employee_id_sequence": employee_id_sequence,
                    "first_name": first_name,
                    "last_name": last_name,
                    "password_hash": password_hash,
                    "role": "admin",
                    "is_active": True,
                    "updated_at": now,
                }
            },
        )
        if result.matched_count != 1:
            raise CommandError("The Nexus Admin account could not be saved.")
        setup_result = database.settings.update_one(
            {
                "_id": INITIAL_ADMIN_SETUP_ID,
                "employee_id": employee_id,
                "status": "in_progress",
            },
            {"$set": {"status": "complete", "completed_at": now}},
        )
        if setup_result.matched_count != 1:
            raise CommandError("Initial Admin setup could not be finalized.")

        self.stdout.write(
            self.style.SUCCESS(f"Nexus Admin account ready for {employee_id}.")
        )
