# Backend Test Investigation Report

Investigation date: 2026-12-11

## A. Executive summary

| Run | Tests | Failures | Errors |
|---|---:|---:|---:|
| Previously reported by the requester | 228 | 30 | 5 |
| Investigation baseline rerun | 229 | 30 | 5 |
| Final full-suite rerun | 229 | 0 | 0 |

The investigation baseline produced 229 tests, one more than the previously reported 228. The earlier run's complete log was not available to establish why the discovered test count differs; no cause is assumed.

All 35 original failing/error outcomes now pass. Two application issues were fixed: the Backlog API no longer treats the frontend's `"backlog"` sentinel as a Mongo ObjectId, and the HomePage recent-project action now has an unambiguous route. The remaining changes correct Backlog test URLs and fixtures or align assertions with existing Trash and access-control behavior. No authentication or project-membership checks were weakened.

No backend test failures remain. Frontend ESLint and browser E2E remain known limitations; see sections D and E.

The captured baseline log contains the complete test-run output, including each failure's assertion traceback and all five error tracebacks. It is at `C:\Users\Rentla.in\.copilot\session-state\9395ee57-bcfd-4139-bf95-a6682b38c186\files\backend-full-test-20261210-2342.log`; the passing final run is at `C:\Users\Rentla.in\.copilot\session-state\9395ee57-bcfd-4139-bf95-a6682b38c186\files\backend-full-test-final-20261211-0030.log`.

## B. All 30 original failed tests

Test line references below point to the current working tree. Original observed results are from the captured baseline rerun.

Route finding for rows 3, 4, and 6–20, 23–27: [config/urls.py:18](./config/urls.py#L18) includes the Projects and ActiveSprint root routes before the generic Backlog include, while [config/urls.py:24](./config/urls.py#L24) mounts Backlog at its canonical `/api/backlog/` prefix. These tests owned Backlog fixtures but called the generic `/api/` endpoints, so they resolved to the wrong model/view. The application route ordering and current frontend contract were preserved; only the tests were corrected to call the Backlog prefix.

| # | Test and location | Original failure | Verified root cause / classification | Change and final verification |
|---:|---|---|---|---|
| 1 | `ActiveSprint.tests.AgileBoardAPITests.test_fetch_users` — [tests.py:192](./AppCore/ActiveSprint/tests.py#L192) | Returned 0 users; expected at least 2. | Fixture created SQL users only, but the endpoint's [task_assignees.py:57](./AppCore/task_assignees.py#L57) reads Mongo user documents. Test-data mismatch. | Stubbed the endpoint's Mongo user documents using the two test accounts. Passed focused and full suites. |
| 2 | `ActiveSprint.tests.AgileBoardAPITests.test_mongodb_check_endpoint` — [tests.py:328](./AppCore/ActiveSprint/tests.py#L328) | Configured database name differed from hardcoded `agile_backlog_db`. | The health endpoint correctly reports the active configured database; the test assumed a fixed name. Configuration/test expectation mismatch. | Compare with `settings.MONGODB_DATABASE`. Passed focused and full suites. |
| 3 | `Backlog.tests.AgileBoardAPITests.test_apply_and_clear_quick_filters` — [tests.py:922](./AppCore/Backlog/tests.py#L922) | HTTP 404 instead of 200. | The test used `/api/views/...`; root URL ordering routes generic endpoints to ActiveSprint before Backlog. The IDs belonged to Backlog. Test/API-route mismatch. | Use the canonical `/api/backlog/` URL. Passed focused and full suites. |
| 4 | `Backlog.tests.AgileBoardAPITests.test_apply_grouping` — [tests.py:1017](./AppCore/Backlog/tests.py#L1017) | HTTP 404 instead of 200. | Same generic-route collision as #3. | Use the canonical `/api/backlog/` URL. Passed focused and full suites. |
| 5 | `Backlog.tests.AgileBoardAPITests.test_assigned_team_lead_can_create_task_in_led_project` — [tests.py:773](./AppCore/Backlog/tests.py#L773) | HTTP 403 instead of 201. | Fixture assigned `"Taylor Lead"` by display name. [project_access.py:27](./AppCore/project_access.py#L27) derives authorization identities from account fields; a display name is not reliable identity evidence. Incorrect legacy-membership fixture. | Fixture now assigns the lead by `taylor@example.com`. Production fail-closed authorization is unchanged. Passed focused and full suites. |
| 6 | `Backlog.tests.AgileBoardAPITests.test_board_filters_metadata` — [tests.py:915](./AppCore/Backlog/tests.py#L915) | HTTP 404 instead of 200. | The test's generic `/api/boards/...` URL resolved to ActiveSprint, not Backlog. | Use `/api/backlog/boards/...`. Passed focused and full suites. |
| 7 | `Backlog.tests.AgileBoardAPITests.test_board_options` — [tests.py:1023](./AppCore/Backlog/tests.py#L1023) | HTTP 404 instead of 200. | Generic `/api/views/...` URL resolved to ActiveSprint; the view ID belonged to Backlog. | Use `/api/backlog/views/...`. Passed focused and full suites. |
| 8 | `Backlog.tests.AgileBoardAPITests.test_board_search` — [tests.py:909](./AppCore/Backlog/tests.py#L909) | HTTP 404 instead of 200. | Generic board route resolved to ActiveSprint, which had no board with the Backlog test ID. | Use `/api/backlog/boards/...`. Passed focused and full suites. |
| 9 | `Backlog.tests.AgileBoardAPITests.test_column_operations` — [tests.py:1059](./AppCore/Backlog/tests.py#L1059) | HTTP 404 instead of 200. | Generic `/api/columns/...` URL resolved to ActiveSprint, not the Backlog column fixture. | Use `/api/backlog/columns/...`. Passed focused and full suites. |
| 10 | `Backlog.tests.AgileBoardAPITests.test_create_and_manage_task` — [tests.py:1037](./AppCore/Backlog/tests.py#L1037) | HTTP 400 instead of 201. | Generic `/api/tasks` resolved to the ActiveSprint task serializer while the payload referenced Backlog board/sprint records. Test/API-route mismatch. | Use `/api/backlog/tasks`. Passed focused and full suites. |
| 11 | `Backlog.tests.AgileBoardAPITests.test_create_sprint` — [tests.py:857](./AppCore/Backlog/tests.py#L857) | HTTP 400 instead of 201. | Generic `/api/sprints` resolved to ActiveSprint with a Backlog board ID. | Use `/api/backlog/sprints`. Passed focused and full suites. |
| 12 | `Backlog.tests.AgileBoardAPITests.test_fetch_and_update_sprint_capacity` — [tests.py:893](./AppCore/Backlog/tests.py#L893) | HTTP 404 instead of 200. | Generic sprint route looked for the Backlog sprint ID in ActiveSprint. | Use `/api/backlog/sprints/...`. Passed focused and full suites. |
| 13 | `Backlog.tests.AgileBoardAPITests.test_fetch_board_views` — [tests.py:1005](./AppCore/Backlog/tests.py#L1005) | HTTP 404 instead of 200. | Generic board route resolved to ActiveSprint, which did not contain the Backlog board. | Use `/api/backlog/boards/...`. Passed focused and full suites. |
| 14 | `Backlog.tests.AgileBoardAPITests.test_fetch_last_sprint_metadata` — [tests.py:868](./AppCore/Backlog/tests.py#L868) | Response lacked `suggested_next_name`. | The generic route reached ActiveSprint's empty-state response, whose contract differs from Backlog's. | Use `/api/backlog/sprints/last-created`. Passed focused and full suites. |
| 15 | `Backlog.tests.AgileBoardAPITests.test_fetch_sort_options` — [tests.py:981](./AppCore/Backlog/tests.py#L981) | HTTP 404 instead of 200. | Generic board route resolved to ActiveSprint with no matching Backlog board. | Use `/api/backlog/boards/...`. Passed focused and full suites. |
| 16 | `Backlog.tests.AgileBoardAPITests.test_fetch_sprints_for_board` — [tests.py:101](./AppCore/Backlog/tests.py#L101) | HTTP 404 instead of 200. | The test used the generic board-sprint route, which resolves to ActiveSprint before Backlog. | Use `/api/backlog/boards/.../sprints`. Passed focused and full suites. |
| 17 | `Backlog.tests.AgileBoardAPITests.test_fetch_users` — [tests.py:954](./AppCore/Backlog/tests.py#L954) | Returned 0 users; expected at least 2. | As in #1, the list source is Mongo user documents, while the test only created SQL users. | Added isolated Mongo-document fixtures to the test. Passed focused and full suites. |
| 18 | `Backlog.tests.AgileBoardAPITests.test_filter_board_by_person` — [tests.py:934](./AppCore/Backlog/tests.py#L934) | HTTP 404 instead of 200. | Generic `/api/views/...` resolved to ActiveSprint with a Backlog view ID. | Use `/api/backlog/views/...`. Passed focused and full suites. |
| 19 | `Backlog.tests.AgileBoardAPITests.test_hide_columns` — [tests.py:1010](./AppCore/Backlog/tests.py#L1010) | HTTP 404 instead of 200. | Generic `/api/views/...` resolved to ActiveSprint, not the Backlog view fixture. | Use `/api/backlog/views/...`. Passed focused and full suites. |
| 20 | `Backlog.tests.AgileBoardAPITests.test_mongodb_sync_endpoint` — [tests.py:1098](./AppCore/Backlog/tests.py#L1098) | `tasks_synced` was 0; expected at least 5. | Generic sync URL invoked ActiveSprint synchronization, which correctly saw no ActiveSprint test tasks. | Use `/api/backlog/mongodb/sync` to test Backlog synchronization. Passed focused and full suites. |
| 21 | `Backlog.tests.AgileBoardAPITests.test_only_admin_can_delete_project_and_project_data` — [tests.py:425](./AppCore/Backlog/tests.py#L425) | A project task still existed; the test expected it to be deleted. | Current project deletion intentionally soft-deletes the Mongo project into Trash and preserves related tasks, sprints, and attachments, as implemented at [Projects/views/views.py:590](./AppCore/Projects/views/views.py#L590). The test asserted obsolete hard-delete behavior. | Updated assertions to verify `deleted_at` is set and related records remain. Passed focused and full suites. |
| 22 | `Backlog.tests.AgileBoardAPITests.test_project_scope_filters_member_and_team_lead_api_responses` — [tests.py:225](./AppCore/Backlog/tests.py#L225) | HTTP 404 instead of expected 403 for an inaccessible task detail. | The AllSprints viewset scopes its queryset to accessible projects at [AllSprint/views/views.py:221](./AppCore/AllSprint/views/views.py#L221), then resolves only from that queryset. An unauthorized task is intentionally indistinguishable from a missing task. Permission-safe 404 behavior. | Updated this assertion to expect 404; access filters remain unchanged. Passed focused and full suites. |
| 23 | `Backlog.tests.AgileBoardAPITests.test_save_custom_view` — [tests.py:941](./AppCore/Backlog/tests.py#L941) | HTTP 404 instead of 201. | Generic view-save route resolved to ActiveSprint while payload referenced a Backlog board. | Use `/api/backlog/views/save`. Passed focused and full suites. |
| 24 | `Backlog.tests.AgileBoardAPITests.test_start_sprint` — [tests.py:887](./AppCore/Backlog/tests.py#L887) | HTTP 404 instead of 200. | Generic sprint route resolved to ActiveSprint with a Backlog sprint ID. | Use `/api/backlog/sprints/.../start`. Passed focused and full suites. |
| 25 | `Backlog.tests.AgileBoardAPITests.test_update_sprint_dates` — [tests.py:873](./AppCore/Backlog/tests.py#L873) | HTTP 404 instead of 200. | Generic sprint route resolved to ActiveSprint with a Backlog sprint ID. | Use `/api/backlog/sprints/.../dates`. Passed focused and full suites. |
| 26 | `Backlog.tests.AgileBoardAPITests.test_update_sprint_goals` — [tests.py:880](./AppCore/Backlog/tests.py#L880) | HTTP 404 instead of 200. | Generic sprint route resolved to ActiveSprint with a Backlog sprint ID. | Use `/api/backlog/sprints/.../goals`. Passed focused and full suites. |
| 27 | `Backlog.tests.AgileBoardAPITests.test_view_sort_operations` — [tests.py:986](./AppCore/Backlog/tests.py#L986) | HTTP 404 instead of 200. | Generic view route resolved to ActiveSprint with a Backlog view ID. | Use `/api/backlog/views/.../sort`. Passed focused and full suites. |
| 28 | `HomePage.tests.DashboardAPITests.test_project_recents` — [tests.py:81](./AppCore/HomePage/tests.py#L81) | HTTP 404 instead of 200. | The Mongo Projects router was included before the HomePage router and interpreted `recents` as a project ID. This was an application route collision. | Added an exact `/api/projects/recents/` route to the HomePage action before the broad Projects include in [config/urls.py:13](./config/urls.py#L13). Passed focused and full suites. |
| 29 | `RolePermissionTests.test_team_lead_cannot_edit_or_delete_sprints` — [tests.py:1973](./AppCore/tests.py#L1973), Backlog delete subtest | HTTP 404 instead of expected 403. | The test used an ID for a sprint that did not exist, so it never tested authorization. | Test now creates an isolated sprint and sends a real request; Backlog returns 403 for the unauthorized lead. Passed focused and full suites. |
| 30 | `RolePermissionTests.test_team_lead_cannot_edit_or_delete_sprints` — [tests.py:1973](./AppCore/tests.py#L1973), AllSprints delete subtest | HTTP 404 instead of expected 403. | The sprint was nonexistent in the original test. With a real but unassigned sprint, AllSprints still correctly hides it in the access-scoped queryset and returns 404. | Test now uses an existing sprint and expects the endpoint's intentional 404 concealment. Passed focused and full suites. |

## C. All 5 original errors

| # | Test and location | Original error and category | Verified root cause | Change and final verification |
|---:|---|---|---|---|
| 1 | `Backlog.tests.AgileBoardAPITests.test_create_backlog_task_accepts_frontend_backlog_sprint_marker` — [tests.py:605](./AppCore/Backlog/tests.py#L605) | `ValidationError: 'backlog' is not a valid Object Id` — application input handling. | `RoleProtectedAPIView.initial` queried the sprint primary key before the task handler normalized the frontend `"backlog"` sentinel. | Skip the sentinel in the preliminary sprint lookup in [views.py:99](./AppCore/Backlog/views/views.py#L99). The handler then normalizes it to `None`. Test passes focused and full suites. |
| 2 | `MongoAuthenticationTests.test_bearer_token_authenticates_mongo_user` — [tests.py:1176](./AppCore/tests.py#L1176) | `KeyError: '_id'` — incomplete test mock. | A persisted Mongo token document has `_id`; the mock supplied only `user_id`. Authentication's update uses the Mongo document ID at [authentication.py:56](./AppCore/Auth/authentication.py#L56). | Added `_id` to the token fixture; production authentication remains unchanged. Passed focused and full suites. |
| 3 | `RolePermissionTests.test_team_lead_cannot_edit_or_delete_sprints` (subtest `SprintDetailView`) — [tests.py:1973](./AppCore/tests.py#L1973) | `Http404: No Sprint matches the given query` — invalid test resource / permission path not exercised. | The test directly called a view method and provided a sprint ID that had never been persisted; direct method calls also bypass DRF's normal request initialization. | Converted the class to a database-backed test, created an isolated sprint, and made requests through `APIClient`. Unauthorized edit returns 403. Passed focused and full suites. |
| 4 | Same test (subtest `SprintDatesUpdateView`) — [tests.py:1973](./AppCore/tests.py#L1973) | `Http404: No Sprint matches the given query` — invalid test resource / permission path not exercised. | Same missing-resource and direct-method issue as #3. | Exercise the routed PUT request against the existing sprint; unauthorized edit returns 403. Passed focused and full suites. |
| 5 | Same test (subtest `SprintGoalsUpdateView`) — [tests.py:1973](./AppCore/tests.py#L1973) | `Http404: No Sprint matches the given query` — invalid test resource / permission path not exercised. | Same missing-resource and direct-method issue as #3. | Exercise the routed PUT request against the existing sprint; unauthorized edit returns 403. Passed focused and full suites. |

## D. Remaining issues

### ESLint

`npm --prefix FrontEnd run lint` fails with **168 errors and 6 warnings (174 problems)** across the existing frontend working tree. For example, `FrontEnd/src/Components/Admin/AdminPortal.jsx:221` reports an unused `isAccessPage`; other findings include unused imports/variables and React effect/ref rules. This backend investigation did not modify frontend source, and those findings were not changed because they are outside the requested backend-failure scope. If release CI requires a clean lint run, resolve those findings before deployment.

### Test-count discrepancy

The request cites a previous total of 228 tests, while both investigation reruns discovered 229. The prior execution log was not available to identify the added/discovered test. This does not affect the final result: all 229 currently discovered tests pass.

### Browser E2E

Browser end-to-end testing was not run. API tests cover the changed route and permission behavior; they do not prove browser-level workflows.

### Working-tree whitespace check

`git diff --check` reports trailing carriage-return whitespace on added lines in the already-dirty `config/urls.py`, including the recent-project route and an unrelated chat route. The file uses CRLF line endings; the broader pre-existing worktree was not normalized or reformatted as part of this test-failure investigation.

## E. Other verification and legacy-membership security

### Verification

| Check | Result |
|---|---|
| Focused backend regression selection | **85 passed** (Backlog, ActiveSprint, HomePage, relevant role-permission and Mongo-auth tests) |
| Django system check | **Passed**, no issues reported |
| Complete backend test suite | **229 passed**, 0 failures, 0 errors |
| Frontend production build | **Passed** (`npm --prefix FrontEnd run build`) |
| Frontend ESLint | **Failed**: 168 errors, 6 warnings; see section D |
| Browser E2E | **Not verified** |

The full investigation baseline and final full-suite outputs were captured in session files as `backend-full-test-20261210-2342.log` and `backend-full-test-final-20261211-0030.log`.

### Legacy project membership

Legacy membership data is a project document whose assignment fields contain a person's display name (for example, `"Taylor Lead"`) rather than a stable account identifier. A name can be duplicated, changed, or formatted inconsistently, so it is not reliable evidence that a specific authenticated account was assigned to the project.

Project access must be associated with an account identifier such as the Mongo user ID, employee ID, email, or username. The current fail-closed behavior is intentional security protection: an ambiguous name-only assignment does not grant access. An Admin must reassign the affected project member/lead to the correct account through the existing membership controls. Do not auto-migrate names or relax the authorization check.

This behavior was directly related only to failure #5: its test fixture represented a project lead by display name and expected authorization. The fixture now uses the lead's email identifier. It was not the cause of the other 29 failures or any of the 5 errors.

## F. Deployment assessment

**READY WITH KNOWN LIMITATIONS**

The complete backend suite, focused regression tests, Django system check, and frontend production build pass. No backend failures remain from the investigated set. Deployment still has known caveats: the current frontend lint command fails with 168 errors and 6 warnings, and browser E2E has not been verified. Treat lint as a deployment blocker if the release pipeline enforces it; otherwise, schedule the existing lint cleanup and browser E2E verification before declaring the overall application fully verified.
