from unittest.mock import patch

from bson import ObjectId
from django.contrib.auth.hashers import check_password
from django.core.management.base import CommandError
from django.test import SimpleTestCase
from pymongo.errors import ServerSelectionTimeoutError

from config.management.commands.createsuperuser import Command


class CreateNexusSuperuserCommandTests(SimpleTestCase):
    @patch("config.management.commands.createsuperuser.get_database")
    @patch("config.management.commands.createsuperuser.getpass.getpass")
    def test_connection_failure_gives_safe_atlas_diagnostics(
        self, get_password, get_database
    ):
        get_password.side_effect = ["safe-example-password"] * 2
        get_database.side_effect = ServerSelectionTimeoutError("private URI details")

        with self.assertRaises(CommandError) as raised:
            Command().handle(
                username="nexus-admin",
                email="admin@example.com",
                employee_id="LUX-SD-CHN-001",
                first_name="Nexus",
                last_name="Admin",
                noinput=False,
            )

        self.assertIn("ServerSelectionTimeoutError", str(raised.exception))
        self.assertIn("Atlas Network Access", str(raised.exception))
        self.assertIn("do not disable TLS", str(raised.exception))
        self.assertNotIn("private URI details", str(raised.exception))

    @patch("builtins.input", return_value="LUX-SD-CHN-001")
    def test_interactive_prompt_reads_terminal_input(self, prompt):
        self.assertEqual(
            Command()._read_value("Employee ID"),
            "LUX-SD-CHN-001",
        )
        prompt.assert_called_once_with("Employee ID: ")

    @patch("builtins.input", side_effect=EOFError)
    def test_prompt_reports_when_terminal_input_is_unavailable(self, _prompt):
        with self.assertRaisesRegex(CommandError, "No interactive terminal input"):
            Command()._read_value("Employee ID")

    @patch("config.management.commands.createsuperuser.get_database")
    @patch("config.management.commands.createsuperuser.getpass.getpass")
    def test_creates_mongo_admin_and_demotes_existing_admins(
        self, get_password, get_database
    ):
        password = "safe-example-password"
        get_password.side_effect = [password, password]
        database = get_database.return_value
        database.settings.find_one.return_value = None
        database.settings.update_one.return_value.matched_count = 1
        database.users.find_one.return_value = None
        database.users.insert_one.return_value.inserted_id = ObjectId()
        database.users.update_one.return_value.matched_count = 1
        command = Command()

        command.handle(
            username="nexus-admin",
            email="admin@example.com",
            employee_id="LUX-SD-CHN-001",
            first_name="Nexus",
            last_name="Admin",
            noinput=False,
        )

        document = database.users.insert_one.call_args.args[0]
        self.assertEqual(document["role"], "user")
        self.assertTrue(check_password(password, document["password_hash"]))
        database.users.update_many.assert_called_once()
        self.assertEqual(
            database.users.update_many.call_args.args[0]["role"],
            "admin",
        )
        self.assertEqual(
            database.users.update_one.call_args.args[1]["$set"]["role"],
            "admin",
        )
        self.assertEqual(
            database.settings.update_one.call_args.args[1]["$set"]["status"],
            "complete",
        )

    @patch("config.management.commands.createsuperuser.get_database")
    @patch("config.management.commands.createsuperuser.getpass.getpass")
    def test_completed_bootstrap_cannot_assign_admin_to_another_employee(
        self, get_password, get_database
    ):
        get_password.side_effect = ["safe-example-password"] * 2
        database = get_database.return_value
        database.settings.find_one.return_value = {
            "_id": "nexus_initial_admin_bootstrap",
            "employee_id": "LUX-SD-CHN-001",
            "status": "complete",
        }
        command = Command()

        with self.assertRaises(CommandError):
            command.handle(
                username="another-admin",
                email="another@example.com",
                employee_id="LUX-SD-BNG-002",
                first_name="Another",
                last_name="Admin",
                noinput=False,
            )

        database.users.update_many.assert_not_called()
        database.users.update_one.assert_not_called()

    def test_noinput_requires_account_identifiers_and_password(self):
        command = Command()

        with self.assertRaises(CommandError):
            command.handle(
                username=None,
                email=None,
                employee_id=None,
                first_name=None,
                last_name=None,
                noinput=True,
            )
