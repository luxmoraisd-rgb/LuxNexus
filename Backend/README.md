# NexusApp backend

The backend is a Django REST API. Django-managed data and application documents are
stored in MongoDB. Django connects through the official Django MongoDB Backend.

## Setup

1. Install and start MongoDB, or provide a MongoDB Atlas connection string.
2. Copy `.env.example` to `.env` in this directory and set `MONGODB_URI`,
   `MONGODB_DATABASE`, and a private `DJANGO_SECRET_KEY`. MongoDB must be configured
   as a replica set or sharded cluster for transaction support. The backend fails
   during startup if the MongoDB URI or database name is missing; it does not fall
   back to a local MongoDB instance.
3. From this directory, apply database migrations with `python manage.py migrate`.
4. From the repository root, install dependencies with `npm run backend:install`.
5. Start the API with `npm run backend`.

MongoDB indexes are created on first database access. Users, bearer tokens, projects,
password-reset OTPs, and Django ORM records are stored in
MongoDB. Passwords and OTPs are stored as hashes; expiring token and OTP documents
use MongoDB TTL indexes.

If an Atlas connection fails with an SSL handshake or server-selection timeout,
verify that the cluster is active, your current public IP is permitted under Atlas
Network Access, and your network allows outbound TLS traffic to MongoDB. Re-copy
the connection string from Atlas and keep TLS certificate verification enabled;
do not use `tlsAllowInvalidCertificates` or equivalent workarounds. If the error
persists, try a trusted network without TLS-inspecting VPN/proxy software and check
the Atlas cluster's connection diagnostics. Rotate any MongoDB password that was
ever committed or shared.

Kanban Ready to start uploads are stored in MongoDB GridFS, with upload metadata and
HTTP/HTTPS links stored in the `board_assets` collection. Selected files are bundled
into a ZIP archive; each file may be up to 25 MB and the combined upload may be up to
100 MB. New task IDs use the `LUX` project key by default.

The authenticated `view_reports` capability protects the EOD reports API, which
stores editable report rows in the MongoDB `eod_reports` collection and reads
EOD-tagged task comments from `backlog_task_comments`. Members can edit their own
reports; admins and team leads can edit reports across the team. Report rows are
available at `/api/reporting/eod-reports/`; filter and assignment options are
available at `/api/reporting/eod-options/`, and EOD task comments at
`/api/reporting/eod-comments/`.

Team invitations are stored in MongoDB with hashed, single-use tokens that expire
after seven days. Configure `FRONTEND_URL`, `DEFAULT_FROM_EMAIL`, and SMTP settings
(`EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, and TLS/SSL)
in `Backend/.env` to deliver invitation and password-reset emails. SMTP is the
default email backend; set `EMAIL_BACKEND` to Django's console backend only for
development where delivery is intentionally disabled.

Nexus accounts are stored in MongoDB's `users` collection. To create the initial
Admin from the repository root, run `npm run createsuperuser` and follow the
prompts, including the Employee ID. Alternatively, run
`Backend\.venv\Scripts\python.exe Backend\manage.py createsuperuser` from the
repository root. This one-time bootstrap creates or promotes
that account and demotes any other stored Admin accounts. Later invocations cannot
assign Admin to another Employee ID; use the Admin approval workflow for future
role changes. Do not use Django's separate `auth_user` account for Nexus login.

New signups and invitations create Employee accounts. Employees may request Admin
or Team Lead access from Profile → Request Access; only an existing Admin can
approve or reject those requests. Role requests and project access requests are
stored in `access_requests`, and an approved role is persisted to the user's
MongoDB record. A user's role cannot be changed through the People or invitation
APIs.
Admins can update Employee and Team Lead profile details from the Admin people
profile. The `PATCH /api/people/<user_id>/` endpoint is restricted to Admins for
profile changes; role changes remain approval-only, and email/login identity is not
editable through this profile endpoint.

Team Leads can request view-only access to another project; this does not allow
them to change that project's sprints, tasks, or reports. Team Leads can manage
only projects where they are assigned as lead or owner, including updating those
projects' descriptions. The Admin project overview
combines project, sprint, and task data from both the Backlog and Active Sprint
stores. Its `/api/projects/admin-overview/` response includes project, sprint, and
task status counts, project-member sprint performance, and a progress timeline based
only on dated EOD reports with an entered progress value; it does not reconstruct
historical task status.

The Admin-only global search endpoint is `/api/admin/search/` (`q` query parameter)
and returns matching projects, people, sprints, and tasks without returning password
or token fields. Project managers can inspect current and eligible project members
at `/api/projects/<project_id>/members/`; POST adds an existing active user and
DELETE removes that user's project membership. Team Leads can add Employees only.
Removing a member updates project assignments only; it does not delete the user's
account, tasks, reports, or other project records.

`Backend/.env` is not included in the repository; copy `.env.example` and replace
`your-account@gmail.com` with the Gmail account that will send mail. For Gmail,
enable 2-Step Verification and create a Google App Password; put that App Password
in `EMAIL_HOST_PASSWORD` (not the normal Google account password). Use
`smtp.gmail.com`, port 587, `EMAIL_USE_TLS=true`, and `EMAIL_USE_SSL=false`. Set
`DEFAULT_FROM_EMAIL` to the authenticated Gmail address or a sender alias verified
in that Gmail account. The example intentionally contains no App Password, so
`python manage.py check` warns until credentials and sender are configured.
For other providers, use their documented SMTP host and port; port 465 requires
`EMAIL_USE_TLS=false` and `EMAIL_USE_SSL=true`.
To test delivery after configuring credentials, run
`python manage.py shell -c "from django.core.mail import send_mail; print(send_mail('Nexus SMTP test', 'Email delivery is configured.', None, ['your-address@example.com']))"`.
A successful result is `1`; SMTP credentials and verified sender details must come
from your mail provider and must not be committed.

The existing `db.sqlite3` file is not deleted. To import the legacy Django user
records into MongoDB after applying migrations, run
`python manage.py migrate_sqlite_users`. The command preserves password hashes,
skips expired session data, refuses conflicting accounts or unmigrated group
assignments, and can be rerun safely. Use `--sqlite-path` if the old database is
elsewhere.

Projects and tasks deleted by Admins or authorized Team Leads, and deleted Inbox
notifications, remain in Trash for 30 days. Schedule
`python manage.py cleanup_trash` with the deployment platform's recurring-job
service (for example, every 15 minutes) so expired records, notification
attachments, and dependent data are permanently removed. The Trash and Inbox
APIs also purge expired entries when their lists are opened.

## Structure

- `config/`: Django settings and ASGI/WSGI entry points.
- `AppCore/`: API routes, serializers, MongoDB document types, and authentication.
- `manage.py`: Django management entry point.
