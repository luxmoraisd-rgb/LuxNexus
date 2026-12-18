from unittest.mock import patch

from django.test import SimpleTestCase, override_settings
from pymongo.errors import ServerSelectionTimeoutError

from AppCore import db
from AppCore.ActiveSprint.db import check_mongo_connection as check_active_sprint_connection
from AppCore.Backlog.db import check_mongo_connection as check_backlog_connection


class MongoDatabaseConnectionTests(SimpleTestCase):
    def setUp(self):
        db.get_database.cache_clear()

    def tearDown(self):
        db.get_database.cache_clear()

    @override_settings(
        MONGODB_URI="mongodb://test-user:test-password@localhost:27017/testdb",
        MONGODB_DATABASE="testdb",
    )
    @patch("AppCore.db.MongoClient")
    def test_successful_ping_is_logged_without_credentials(self, mongo_client):
        database = mongo_client.return_value.__getitem__.return_value

        with self.assertLogs("AppCore.db", level="INFO") as captured:
            result = db.get_database()

        self.assertIs(result, database)
        database.command.assert_called_once_with("ping")
        self.assertIn("MongoDB connection test succeeded", captured.output[0])
        self.assertNotIn("test-password", "\n".join(captured.output))

    @override_settings(
        MONGODB_URI="mongodb://test-user:test-password@localhost:27017/testdb",
        MONGODB_DATABASE="testdb",
    )
    @patch("AppCore.db.MongoClient")
    def test_failed_ping_is_logged_without_credentials(self, mongo_client):
        client = mongo_client.return_value
        database = client.__getitem__.return_value
        database.command.side_effect = ServerSelectionTimeoutError("secret detail")

        with self.assertLogs("AppCore.db", level="ERROR") as captured:
            with self.assertRaises(ServerSelectionTimeoutError):
                db.get_database()

        client.close.assert_called_once_with()
        self.assertIn("ServerSelectionTimeoutError", captured.output[0])
        self.assertNotIn("test-password", "\n".join(captured.output))
        self.assertNotIn("secret detail", "\n".join(captured.output))


class MongoHealthDiagnosticRedactionTests(SimpleTestCase):
    @override_settings(MONGODB_URI="mongodb://test-user:test-password@localhost:27017/testdb")
    @patch("AppCore.ActiveSprint.db.get_mongo_client")
    def test_active_sprint_health_failure_redacts_uri_credentials(self, get_client):
        get_client.return_value.admin.command.side_effect = ServerSelectionTimeoutError(
            "test-password secret detail"
        )

        with self.assertLogs("AppCore.ActiveSprint.db", level="ERROR") as captured:
            result = check_active_sprint_connection()

        self.assertEqual(result["host"], "localhost")
        self.assertEqual(result["error"], "MongoDB connection failed")
        self.assertEqual(result["error_type"], "ServerSelectionTimeoutError")
        self.assertNotIn("test-password", str(result))
        self.assertNotIn("secret detail", "\n".join(captured.output))

    @override_settings(MONGODB_URI="mongodb://test-user:test-password@localhost:27017/testdb")
    @patch("AppCore.Backlog.db.get_mongo_client")
    def test_backlog_health_failure_redacts_uri_credentials(self, get_client):
        get_client.return_value.admin.command.side_effect = ServerSelectionTimeoutError(
            "test-password secret detail"
        )

        with self.assertLogs("AppCore.Backlog.db", level="ERROR") as captured:
            result = check_backlog_connection()

        self.assertEqual(result["host"], "localhost")
        self.assertEqual(result["error"], "MongoDB connection failed")
        self.assertEqual(result["error_type"], "ServerSelectionTimeoutError")
        self.assertNotIn("test-password", str(result))
        self.assertNotIn("secret detail", "\n".join(captured.output))
