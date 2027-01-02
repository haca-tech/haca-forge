# HACA Team-Space — Conversion Progress

**Current test count (after "test-date fixes"):** API 2519 passing (164 files); web 1171 passing (121 files). Typecheck 0 errors; web build clean.

## Test-date fixes (Status: DONE, test files only)

- **Web:** after New Year, `formatShortDate` rightly adds the year to last year's dates ("6 Dec 2026"), so the Dashboard "Coming up" test and two Report work panel tests failed. They now pin the clock (Date only, so `waitFor` and user-event keep working) to December 2026, with `vi.useRealTimers()` in `afterEach`. New test (`trackerModel.test.ts`): with the clock in January 2027, 6 Dec 2026 shows as "6 Dec 2026".
- **API:** `creation_rules.test.js` built posting dates as `day(130)` to `day(170)`. From 2 Jan 2027, `day(150)` and `day(160)` fell in the same month, so the Resubmit test shared a plan with the "twin" duplicates and its submit was refused (confirmed: it passes with the twin test skipped). Each of those tests now uses the 15th of its own calendar month, 5 to 9 months ahead, past any month the other `day(n)` tests reach. Checked for every start date in 2027 and 2028.
- No app code changed.

## Bug: duplicate workflow steps (Status: code fix, production repair and database rule DONE; temporary maintenance tools still to remove)

- **Seen in production:** January 2027 SM plan, row 30 (Reel, Shoot + Edit) had Shoot, Shoot, Edit, Edit, Post, Post.
- **Cause (reproduced in tests):** an approval marks its rows approved, then creates their steps row by row, and sets "steps created" only at the end of each row. Opening the plan in that window ran the on-open repair, which saw "approved, no steps yet" and created a second full set. The approval's own check read a flag loaded earlier; nothing locked the row. Every workflow and type was affected (not only Shoot + Edit). A workflow change of an approved row (remove old steps, create new) had the same gap.
- **Fix (`calendar/plan.service.js`):** one claim per row for every step creator (approval, on-open repair, `scripts/repair-missing-stages.js`, workflow change in `planGrid.service.js`): an atomic update of `stageRepairClaimedAt`, renewed before every step write, released by its holder on success and on error, expiring after 5 minutes when a call crashed. After the claim the row and its steps are re-read; a row marked done gets nothing; a row with only some steps gets only the missing stages. The on-open repair fills a row that has some steps only when a creation was interrupted (its claim was left behind); older rows with steps, no claim and no flag are left as they are. A call that cannot get the claim waits up to 5 s and then returns the existing steps or `STEPS_IN_PROGRESS` (never success while steps are half written). Notices and recommendations only for steps the call created. A failed approval removes only the step ids it created.
- **Production repair (done):** 23 rows repaired, 78 steps removed, 0 skipped; the duplicate report then listed 0 rows.
- **Database rule one_step_per_stage (built by the app):** `ONE_STEP_PER_STAGE_INDEX` in `workItems/model.js`: `{ contentPieceId: 1, stageKey: 1 }`, unique, partial on `contentPieceId` objectId and `stageKey` string. It is created at startup by `startStepStageIndexBuild` (`workItems/stepStageIndex.js`), in the background (startup never waits for it and never fails because of it).
  - Before building, duplicate steps are counted; if any remain it is not built and a clear error is logged.
  - A refused or failed build is logged with its reason (connection strings hidden).
  - Safe on every restart and with two instances starting together: the same name and definition counts as done.
  - If an index with this name exists with a different definition, it is reported as failed and nothing is changed. The non-unique index on the same keys is never touched.
  - It is still not declared in the schema. `scripts/add-step-stage-index.js` stays as a manual way to build it.
  - Status ("active", "not built" or "failed", with the reason) is in the duplicate steps report (`stepStageIndex`) and in the Settings maintenance panel (`GET /api/admin/maintenance/duplicate-steps/index-status`).
  - With the rule active, Undo of a repair skips a row whose removed copies would clash, and changes nothing in it.
  - Tests: `step_stage_index.test.js` (own throwaway database): clean build, restart, two starts together, duplicates present, build refused, different definition, startup not waiting; each status in the report; with the rule active, plan approval, workflow change, skip step, repair and undo still work, and a duplicate step gets the 409.
- **Clear answers:** with the index, POST and PATCH `/api/work` answer a duplicate step with 409 `STEP_ALREADY_EXISTS` "This work already has a <stage> step." (only for `one_step_per_stage`; other duplicate errors keep the general 409 `DUPLICATE_KEY`). Approving a workflow change while another call is creating the row's steps is refused before anything changes: 409 `STEPS_IN_PROGRESS` "The work steps for "<topic>" are still being created. Try again in a moment."; the request stays waiting and approving again works (before, it answered 200 with "Saved, but its steps were not all updated" and the request was used up). Plan approvals never show it (the row's steps are finished by the call already creating them).
- **Nothing drops the index:** startup only builds schema indexes; `sync-indexes.js` only creates (an undeclared index is reported as KEEP); `seed-workflow-config.js` syncs workflowconfigs only; `remove-telegram-fields.js` drops Telegram indexes on users only. A test runs the sync with `--confirm` and the startup build and checks the index stays.
- **Web:** the approve buttons (plan grid, edit-request decision, Review mode) ignore a second click while a decision is being saved (a ref set at once, besides the disabled state).
- **Report:** `scripts/report-duplicate-steps.js`, read-only (refuses a database user that can write; reads `REPORT_MONGODB_URI` only; never prints it).
- **TEMPORARY: report and repair from the live app (remove after the repair and the index build).** The production database can't be reached from a PC or the Render shell, so an admin does it in Settings (Maintenance: duplicate steps):
  - **Routes** under `/api/admin/maintenance` (`modules/maintenance/routes.js`). All are admin role only (`maintenance/access.js#requireAdminRole`; every other role 403, no session 401), rate limited and recorded in the audit log (activity events `maintenance.duplicate_steps_*`).
    - `GET /duplicate-steps`: the read-only report.
    - `POST /duplicate-steps/preview` `{ rowIds, expected? }`: reads only, at most 25 rows.
    - `POST /duplicate-steps/repair` `{ rowIds, fingerprints }`: at most 25 rows, each with the fingerprint Preview gave.
    - `GET /duplicate-steps/backups/:id`: the backup of a repair, as JSON.
    - `POST /duplicate-steps/backups/:id/restore` `{ confirm }`: undo; a dry run unless `confirm`.
  - **Report:** one shared function, `buildDuplicateStepsReport` (`modules/maintenance/duplicateStepsReport.js`), used by the route and `scripts/report-duplicate-steps.js`. Owner names are read from `users` (they showed as "(unknown …)" before this fix). Emails and phone numbers in activity metadata are hidden; no connection details. The script's "stop if the user can write" check stays in the script.
  - **Repair:** `modules/maintenance/duplicateStepsRepair.js`, shared by the routes and `scripts/repair-duplicate-steps.js` (which uses a backup file outside the repo and `--restore`).
    - Only the rows named. For each repeated stage it keeps the copy with work, otherwise the earlier one (created first, then the smaller id). If more than one copy has work, nothing in that row changes and the row is listed.
    - On the kept steps: order 1..n; a step whose earlier steps are all approved is unlocked, carrying the unlock time of a removed copy an approval had unlocked; an untouched step that should wait is locked. Kept steps keep their ids, owners, dates and start times.
    - Things that pointed at a removed copy: notices are pointed at the kept step, or removed if the same person already has the same notice for it; pause links (`urgentStepId`, `pausedBy`) are pointed at the kept step; editor locks are removed. Afterwards it checks that nothing still points at a removed step.
    - Safety: the row is claimed with the app's claim. A row whose steps changed since Preview is skipped, and each step is re-read just before it is removed. Everything affected is backed up (collection `maintenancebackups`) before the first write, and every change is recorded. A second run changes nothing.
    - Undo works row by row. A row in which anything changed after the repair is skipped whole and nothing in it is changed. That covers a kept step's status, owner, dates, unlock, lock, order or rounds; a step added or gone; and new submissions, files, comments, ratings, feedback, help, pause or blocker records. The reasons are listed (for example "The Edit step changed (ownerId, isLocked)."). Other rows of the same repair are restored, and a row already undone is left as it is.
    - "Feedback" status: saved when work is submitted. With a `submitted` latest version the app shows "Waiting for approval" (`stepReviewState` in shared). The repair never writes submissions, and it leaves a submitted first step's status, dates, rounds, owner and calendar unchanged. The reviewer comes from the calendar routing; `reviewedById` is set on the version only at a decision.
    - Preview compares with the expected file: a row whose keep/remove ids differ (for example, a worker started the copy the report said to remove) is marked "different from report", and the started copy is kept.
  - **Web** (`components/maintenance/DuplicateStepsMaintenance.tsx`, admins only, every Settings tab): download the report; load the expected file (choose a batch when it has more than 25 rows); Preview shows each row's topic and its kept and removed steps (stage, status, owner, reason), offers "Download preview (JSON)", then "Repair N rows" after a confirm. The result is shown by topic, with "Download backup" and "Undo this repair".
  - **Tests:**
    - API `maintenance_duplicate_steps.test.js` (report: access, no work data changed, same as the script, no contact or connection details, owner names, rate limit).
    - API `maintenance_duplicate_steps_repair.test.js` (18): INVESTIGATE, the unlock carried over, rows 30 and 6 (now and after approval), both copies with work, partial stages, work started after Preview and during the repair, the app claim, "different from report", nothing left pointing at a removed copy, undo (including a row changed after the repair: status, submission, file, comment, rating, owner, dates, unlock), the Admissions Script (Feedback, waiting for approval), a second run, limits and access, and the script.
    - Web `SettingsDuplicateStepsReport.test.tsx` and `DuplicateStepsMaintenance.test.tsx`.
  - **INVESTIGATE answer:** approving one Script of a doubled row unlocks exactly ONE Shoot: `unlockNextStage` takes the first next step the database returns (`findOne` sorted by stage order; the two copies tie). It is not chosen by the copy pair, and that copy's owner gets the "Stage Unlocked" notice. The repair keeps one Shoot, unlocked, with that notice.
  - **Checked locally** on the 23 production rows rebuilt from the report in a throwaway database (then dropped): Preview and Repair matched the expected file for all 23 (78 kept, 78 removed, none different); nothing pointed at a removed step; a second run did nothing.
  - **To remove:** `modules/maintenance/`, its mount in `server.js`, its entries in `test/fixtures/unguarded_routes.js` and the spy in `unguarded_route_checks.test.js`, `components/maintenance/` and its line in `SettingsPage.tsx`, the tests above, `scripts/repair-duplicate-steps.js`, and the report script's import (put the report code back into the script). Drop `maintenancebackups` only when the repair is confirmed good.

## Dashboard: Planned work, card heads and in-card scrolling (Status: DONE; released to `main`)

- **Planned work** (new section on `/dashboard`, between the notes line and Needs attention; `pages/dashboard/parts/PlannedWork.tsx`, `plannedCalendar.ts`): the works going live in the month by their IST posting day, as Done, In progress or Not done, with totals. Day columns (three tiles, "+n" past three, weekends hatched) when all days fit in the dashboard area, else a 7-column month grid from Monday. The first selected day is today, else the first day with work, else the 1st; a day lists its works and a work opens the work panel. Link-only titles read "Untitled design" or "Untitled work". Same for every role that opens the dashboard, Viewer included.
- **API:** `GET /api/dashboard/v2` gains a read-only `plannedWork` field: `[{ id, title, type, goLiveDate, status }]`, sorted by go-live day (`plannedWorkOf` in `reports/dashboardV2.service.js`). Rows submitted, sent back or approved whose posting date falls in the month (IST), on the calendar filter. Differs from `planned` (the plan's month) for a row in one month's plan that goes live in another month. No route, permission, workflow or schema change.
- **Shared:** `plannedWorkStatus` (skipped steps ignored; Done = Post posted, or the last step approved when there is no Post; In progress = any step started) and `workTitleDisplay` / `isDesignWorkType` (`packages/shared/src/dashboard.ts`).
- **Card heads:** Needs attention, In progress, Coming up and Just completed use the Planned work head: an 18 px bold title, the same padding, a lime count badge (Needs attention), notes as inset chips, a count badge beside each In progress stage and a dashed "None" box for an empty stage.
- **Long lists** scroll inside their card with a thin themed scrollbar (`.ds-scroll`): Needs attention 420 px, each In progress column 360 px, Coming up and Just completed 360 px each. Nothing is cut.
- **Styles:** new `ds-*` names only in `index.css` and `tailwind.config.js` (`theme.extend`); they point at the `ui-*` tokens apart from the three status colours and the weekend hatch. No existing token, class, font or radius changed. The app shell, header, sidebar and background are unchanged.
- **Work list:** the Priority column no longer wraps ("Priority" and "Normal" stay on one line).
- **Tests:** API `dashboard_planned_work.test.js` (statuses, IST day boundaries, calendar filter, every role's access, Executive 404); the response key lists in `dashboard_v2.test.js` and `d4_old_dashboard_routes.test.js` include `plannedWork`. Web `DashboardPlanned.test.ts` (status function, title rule, 28/29/30/31-day months, IST grouping, tiles, default day, layout fit) and Planned work, card-head and long-list tests in `DashboardV2Page.test.tsx`.
- **Not done (decided):** the full dashboard redesign (new shell, sidebar, mobile bottom bar, number cards, the single Open work list) was built and then withdrawn at the user's request; none of it remains. Design references are in `docs/design/dashboard-*.html`.

## "Create new calendar" button (Status: DONE; on `develop`)

- **Where:** the Creative Calendar page header, next to "Add individual work", on every tab. It uses the same button classes (`ui-btn ui-btn-primary h-11`) and is shown to the same users (`calendar.plan`).
- **What it does:** opens `/calendar/plan-grid` on:
  - **Calendar:** the one chosen in the calendar filter, otherwise SM Calendar.
  - **Month:** the first month from the current one (India time) with no monthly plan for that calendar. Individual and cancelled plans don't count; a plan with no calendar counts as SM, as in the grid.
- **Data:** read from the existing plans list (`GET /api/calendar-plans?kind=monthly`). If it can't be read, the grid opens on the current month.
- **Nothing is created on click.** The plan is still made only when the first valid row is saved. Changing Calendar or Month in the grid works as before, and a month that has a plan opens that plan.
- **Mobile:** the two buttons wrap; each is 44px tall; no horizontal scroll at 390px wide.
- **Unchanged:** "Open plan grid", the "New Plan" form, the "Individual Work" card and the dashboard link.
- **Code:** `nextFreeMonth` in `pages/calendar/PlanGridPage.tsx`; the button in `pages/calendar/CalendarPage.tsx`.
- **Tests:** `pages/calendar/__tests__/CreateNewCalendar.test.tsx` (10).

## Calendar creation: 10 row rules only (Status: DONE; on `develop`)

Full detail: `docs/CALENDAR_RULES_AUDIT.md` section 0.

**Hidden "Needs fixes" on the January file.**
- **Cause:** Excel time cells in Publish Time were read as `1899-12-30` and failed a publish-time rule. That field has no visible cell, so the error had nowhere to show.
- **Why it came back:** the bad value was kept in the saved working copy, so the error returned on every reopen.
- **Fix:** time cells are read as HH:mm with no timezone shift. An empty or invalid time becomes 18:00, and there is no publish-time rule any more.

**Rules.**
- Only 10 rules can mark a row red or block save/submit (posting date valid and not past, topic, type/steps, workflow, owner present, owner active and known, deadline valid and not past, not a duplicate of another row in the plan). Every other row rule, warning and badge is gone from creation.
- Rules 33/34 (owner eligible for the step and the calendar) were kept, because approval drops ineligible owners.
- Rule 6 exception: a step nobody on the calendar can own (Post included) is allowed with no message.

**Screen.**
- A row is red only when a message is visible on it: under the cell, in Simple view's "Team & deadlines" cell, and in the row panel.
- Saved draft and sent-back rows are checked again when opened.
- Failed save/submit/resubmit lists "Row N · Column: message", and each line goes to its cell.

**Server.**
- Save, submit and resubmit fill empty owners and deadlines first.
- Submit checks only draft and sent-back rows.
- Blocked submits return `details.problems` with the row and cell.

**Upload and paste.**
- Done Date and Deadline headers become step deadlines (design types: Script → Content, Edit → Design). File dates are kept.
- One note lists the unused columns.

**Fixed along the way:**
- **Live check ignored picked steps:** it ignored the steps picked for "Other" rows.
- **Approved-row edit requests:** a topic-only edit was refused when the stored step plan lacked a step.
- **Key collision after reopening:** after a page reload, the empty new-row line could share a restored row's key. It showed that row's messages and hid one restored row.

**Tests:**
- New: `apps/web/.../CreationRules.test.ts` (47 tests, including the duplicate rule) and `apps/api/test/creation_rules.test.js` (13 tests, including the same file uploaded twice and old High/Medium/Low priorities kept on edit).
- Existing tests that checked changed rules were updated; the list is in the review notes.

## IST Step Deadlines & Timezone Consistency (Status: COMPLETE; committed on `develop`)

- **Shared IST date helpers (`packages/shared/src/planRows.ts`, `packages/shared/src/index.ts`):** Added `istDateKeyToDate(key)`, `dateToIstDateKey(value)`, `istDayStart(key)`, and `isPastDueDay(due, now)`. Fixed `calculateStageDueDate` to compute offsets in IST calendar days using `istDateKey` + `setUTCDate` instead of server-local `Date#setDate`.
- **Single source of truth (`apps/api/src/modules/workItems/model.js`, `apps/web/src/lib/dueDay.ts`):** Standardized `WorkItem.deadline` as the canonical deadline field with `dueDate` kept in sync on every write path and in the `pre('validate')` hook. Updated `isOverdue` virtual and all API/web readers and formatters (`dueDayKey`, `dueDayText`, `stepDeadline`) to read `deadline` in IST.
- **Approval & edit paths (`plan.service.js`, `contentPiece.service.js`, `editRequest.service.js`):** Approval (`prepareStagesForRow`) copies planned `stagePlan` deadlines as-is without recalculating against approval-day "today" (past planned deadlines remain overdue). Approved-row edit requests, publish date shifts (`rescheduleContentPiece`), and Tracker deadline changes (`changeStageDeadline`) all write via `istDateKeyToDate` / `dateToIstDateKey` and keep `deadline` and `dueDate` in sync.
- **Repair script (`apps/api/scripts/repair-step-deadlines.js`):** Dry-run by default, requires explicit `--db-name=<dbName>`, checks `ActivityEvent` / row history to skip intentionally edited steps, prints a before/after table, and with `--confirm` fixes only ±1 day timezone-shifted steps.
- **Tests:** `apps/api/test/step_deadlines_ist.test.js` and `apps/api/test/deadline_repro.test.js` verified under both `TZ=UTC` and `TZ=Asia/Kolkata` (`npm run test:dates -w apps/api` + CI step).

## Dashboard KPI cards, dot-matrix loader, profile save fixes (Status: COMPLETE; committed locally, not pushed)

**Dashboard KPI cards.**
- **Counting:** the seven cards count the Content Flow Tracker's rows for the selected month (IST publish date) with the Tracker's own rules. These rules now live in `@mmp/shared`: `TRACKER_STATUS_OPTIONS`, `trackerRowShown` and `dashboardKpiCounts`. The dashboard's department, owner and step-status filters apply too.
- **Links:** each card opens `/calendar?tab=tracker` with its status (`all`, `posted`, `on_track`, `at_risk`, `blocked`, `waiting_approval`, `overdue`) and the same filters, so the number on a card is the number of rows its link shows.
- **Before:** cards counted all-time steps, ignored the Month and Status filters, and linked with values the Tracker ignored.
- **Tracker additions:** an "All planned rows" status, a "Due within 3 days" status (`hasAtRisk`, the shared `stepIsAtRisk` rule), and a department filter (`department=`, applied by the API).
- **Month:** the dashboard's default month is now the IST month.
- **Tests:** `dashboard_kpi_tracker_links.test.js` checks that every card equals the rows its Tracker link returns.

**Loading animation.**
- `components/MatrixLoader.tsx` is the dot-matrix "Tide" loader, adapted from Originkit with only the Tide pattern and kept compact. `components/DataLoader.tsx` wraps it at 56px for a page, 44px for a panel and 18px inline.
- It replaces every data-loading state: the route `PageSkeleton` (the Skeleton component is deleted), the ring spinners, the pulse skeletons and the "Loading…" placeholders.
- Small spinners inside buttons (saving, sending, refresh) stay.

**Profile.**
- **Phone numbers:** the shared schemas strip spaces, dashes, dots and brackets before checking (`phoneField`). "+91 9072190088" in WhatsApp no longer fails with "Invalid input parameters", and numbers are saved cleaned.
- **Errors:** Edit Profile shows the field's own validation message.
- **Mobile verification is off for now** (`PHONE_VERIFICATION_REQUIRED = false` in `@mmp/shared`). The number is entered and saved directly, marked not verified. The email-code flow stays in place behind the switch.

## Email (Gmail SMTP), branded templates, phone verification by email OTP (Status: COMPLETE; committed on `feature/email-smtp`, not pushed)

Full guide: `docs/EMAIL.md`.

**What was there.**
- One `lib/mailer.js` with console, smtp and resend options, and 16 unescaped templates, 9 of them unused.
- Most sends swallowed failures silently. `render.yaml` asked for `resend`, which was never installed.
- Phone OTP had no SMS provider: the code was only written to the logs, and the 30s cooldown was enforced only in the browser.

**Email module (`apps/api/src/lib/email/`).**
- **Drivers:** `EMAIL_DRIVER` chooses `console` (default; logs recipient, subject and a short preview) or `smtp` (Nodemailer 10.6.1, pinned). `resend` has a marked place in `drivers.js` and is refused at startup until it is built.
- **Retry:** each send gets one retry after about 1.5s, and failures are logged without secrets. Codes and resets answer 503 `EMAIL_SEND_FAILED` "We couldn't send the email. Try again."; other emails log the failure and carry on.
- **Queue:** BullMQ email jobs now get 2 attempts.
- **Startup:** with `smtp`, a missing `SMTP_*` setting or `EMAIL_FROM` makes the app exit and list the names. `PHONE_OTP_CHANNEL=sms` and an SVG `EMAIL_LOGO_URL` are refused too. The API and the worker check the SMTP connection once at start and log the result.
- **Throttle:** one phone code or password reset per address per minute, kept in memory. It starts only after a successful send.

**Templates.**
- **Layout:** one 600px table layout with inline CSS and the UI.md neutrals. It has a wordmark or PNG logo, a preheader, at most one button and a footer; notification emails also link to `/settings?tab=notifications`. Colors are set explicitly, every email has a plain-text version, and all text is escaped.
- **The 12 templates:** verificationCode, phoneVerificationCode, passwordReset, accessRequestReceived, accessApproved, accessRejected, accessInfoNeeded, welcome, passwordChanged, changeRequest, notification and test.
- **Built but not sent:** `verificationCode` (there is no sign-in code flow) and `welcome` (admin-created accounts get no email today).
- **Notification emails:** overdue (owner and manager), blocked waiting on you, and both blocker reminders now use the shared `notification` template through `sendNotificationEmail`. It honors the user's email setting for that category, which nothing checked before. Review, changes requested, approval, pause and help stay in-app only, as before.
- **Dev preview:** `/dev/emails` in the web app (dev only; rendered outside the auth providers), fed by `GET /api/dev/emails` (not mounted in production).

**Phone verification by email.**
- `POST /api/me/phone-otp/send` emails the code to the registered email. The email shows the number masked except the last 4 digits. The answer includes `sentTo` (`m•••@…`) and `resendAfterSeconds: 60`.
- A repeat request inside the minute gets 429 `OTP_COOLDOWN`. A failed send removes the code.
- Storage, the 10-minute expiry and the 5-attempt limit are unchanged.
- Verify returns `verifiedVia: 'email'`, and saving the profile records `phoneVerifiedVia` on the person (a new optional field; no migration).
- The code is no longer logged.
- The SMS path stays as `sendPhoneOtpBySms`, unused.
- UI: "Send code", "We sent a 6-digit code to m•••@…", "Resend in Ns" from the server's cooldown, and send errors shown before a code is sent.

**Also.**
- `scripts/send-test-email.js --to= [--template=]`.
- `.env.example` and `render.yaml` use the new keys (`sync: false`).
- `EMAIL_PROVIDER`, `MAIL_FROM` and `RESEND_API_KEY` are gone.
- Tests always use the console driver, whatever `.env` says.

**Tests.**
- `email_smtp.test.js` (47):
  - drivers, with SMTP on a mocked transport;
  - retry and the friendly error;
  - no secrets in logs;
  - startup refusals (spawned process);
  - snapshot of every template's HTML and text;
  - escaping, and codes never in subjects;
  - the throttle;
  - every path through the module;
  - phone OTP: send, verify and save, wrong code, expiry, attempt limit, cooldown, failed send;
  - dev routes absent in production.
- `phone_otp_profile.test.js` resets the throttle between tests.
- Web: `PhoneOtpByEmail.test.tsx` (2), and `DevEmailsNotInProduction.test.ts`, which runs a real production `vite build` and searches it.

## Role labels, Viewer role, fresh-database setup (Status: COMPLETE; committed locally, not pushed)

**Part 1, labels (display only; keys, permissions and routing unchanged).** `creative_head` → **Marketing Head**, `growth_lead` → **Marketing Growth Manager**, `creative_lead` → **Creative Manager** in `ROLE_LABELS`, every screen, message and doc. Four screens printed raw role keys ("creative lead"): the calendar's people list, the phone menu, work history and Writing Studio comments. They now use `ROLE_LABELS`, and a guard test fails on old label text or a raw key printed on a screen.

**Part 2, the Viewer (`viewer`).** A system role: `calendar.view`, `work.view_all`, `analytics.team`, `report.view`; data scope all; read-only; takes no steps; `contactDetails: false`. Assignable by admins only (not requestable). It sees the dashboard, calendars and plans, Tracker, Work Items, Work Detail, Published, reports and Project KPIs.
- **No contacts.** `seesContactDetails` is false for it, so the existing redaction strips others' email, phone and WhatsApp.
- **No private review text.** It does not hold `review.read_all`. Work Detail drops the reviewer's note and the rating's message, tags and edit log; activity metadata (also on the dashboard feed), help-request text, submission comments and clip threads are withheld.
- **Refused (API 403; others' people pages 404).**
  - Chat: Team Chat membership is now limited to roles with chat permissions, and sockets join no channel without them.
  - Team Workload: new guard `people.view` or `work.update.own`; setting a limit needs `people.manage_operational`.
  - Review Hub: new guard `feedback.respond`, `feedback.view_all` or `review.read_all`.
  - Feedback threads and revision flags: `feedback.view_all` or `review.read_all` (was `analytics.team`).
  - Other people's profile, work history and ratings: `team.profile.view`. Per-person performance: `people.view`.
  - Team Directory, profile reports, Settings (Access & Approvals) and the admin pages.
- **The web.** The menu and header hide Review Hub, Team Workload, Issues, Team Directory and Team Chat by permission. Those routes, Review Studio, chat and profile reports show Not Found by URL. The plan grid, its row panel and profiles load Team Workload figures only for people who can edit or see the team. Its own Settings page (password, sessions, notifications) stays: it is its own account.
- **Never routed.** Not slot-eligible, so never a reviewer, approver, poster or fallback, even when named by id. The calendar settings now refuse a role that can never fill a slot ("This role cannot be named in …"), checked before the health check. The `step.needs_owner` fallback skips read-only roles. Not an owner, autofill pick or assignment candidate.
- **Tests.** Parity and matrix cover 8 roles; the Viewer is added to the matrix's decision list; the route snapshot is regenerated. Workload and Review Hub left the unguarded allow-list (now guarded). The matrix treats a 404 from `notFoundForWorkers` as a denial for any role without `team.profile.view`. New: `viewer_role.test.js` (11) and `ViewerRoleAndLabels.test.tsx` (7).

**Part 3, `scripts/setup-fresh-database.js`** (guide: `docs/ATLAS.md`).
- **Creates:** the collections and indexes of every model, the admin (`ADMIN_SEED_EMAIL` / `ADMIN_SEED_PASSWORD`), 7 departments, 5 automation rules, the 5 calendars' default approval settings, and Team Chat with the admin as its only member. No other users or data.
- **Runs:** dry run by default (read-only, no auto-created collections or indexes); `--confirm` writes.
- **Refuses:**
  - a database that is not empty (any user, plan or work item), except one it already set up, where every step only adds what is missing, so a second run changes nothing;
  - a remote host without `--allow-remote` and a matching `--db-name`, even for a dry run;
  - a URI without a database name, and `marketing_portal_test`.
- Prints the host and database first. The other scripts' local-only guards are unchanged.
- There is no separate "settings" collection in the code; the app's settings are the calendar approval settings and the automation rules.
- **Tests:** `setup_fresh_database.test.js` (6) runs the real script against disposable local databases: dry run writes nothing, refuses non-empty, refuses remote without flags, creates exactly the listed records, and a second run changes nothing.

**Dry run on an empty local database** (`marketing_portal_setupcheck`, not created by the dry run):
```
DRY RUN (nothing is written; add --confirm --db-name=marketing_portal_setupcheck)
  Host:     127.0.0.1 (local)
  Database: marketing_portal_setupcheck
  Admin:    CREATE setup-admin@example.invalid
  Collections: 32 to create, 0 already there; indexes for all 32
  Departments: 7 to create (Design, Video Production, Social Media, SEO & Content, WhatsApp, Performance Marketing, Tech)
  Automation rules: 5 to create (overdue_escalation, todo_escalation, blocker_dependency_alert, revision_pattern_flag, pause_reminders)
  Calendar approval settings:
    sm                     CREATE reviewers=role:creative_lead; planApprovers=role:creative_lead; posters=role:sm_manager; fallback=role:admin
    sales                  CREATE reviewers=role:creative_lead; planApprovers=role:creative_lead; posters=role:sm_manager; fallback=role:admin
    ads                    CREATE reviewers=role:growth_lead; planApprovers=role:growth_lead; posters=role:sm_manager; fallback=role:admin
    academics_management   CREATE reviewers=role:creative_lead; planApprovers=role:creative_lead; posters=role:sm_manager; fallback=role:admin
    other                  CREATE reviewers=role:creative_lead; planApprovers=role:creative_lead; posters=role:sm_manager; fallback=role:admin
  Team Chat: CREATE (the admin is its only member)
```

**Browser check** (disposable `marketing_portal_uicheck`, API :8095, web :5199 with the project's Vite config, :8080 blocked; dropped after): 108/108 at 1440 px, 109/109 at 390 px.
- The Viewer lands on the dashboard. The menu offers only the allowed pages, with no chat button.
- Ten allowed pages open with no review text, no one else's contacts, no old labels and no sideways scroll.
- Ten forbidden pages show Not Found.
- The admin's Role Guide and role pickers show the new labels and Viewer.
- The Marketing Head keeps Review Hub, workload, team and chat.

Not touched: the local `marketing_portal` database; Atlas (not connected).

## Review follow-ups (Status: COMPLETE; committed locally, not pushed)

From the independent review of the final access fix. Gate (shared build, typecheck, web build, all API and web tests) after each commit.

- **`84a0f1e` Issue 1, plan row batches.** Decisions on several rows read and check every row first, then claim each with `updateOne({_id, rowStatus:'submitted'})`; steps, history, the planner's notice and the approval timestamp follow only the rows won. Rows another approver decided first are reported ("2 approved, 1 already decided"), never half-processed; winning nothing is 409. The plan's approval timestamp is set when its last submitted row is decided. Approved rows without steps are repaired when their plan is opened, or by `scripts/repair-missing-stages.js` (dry run by default; each repair claims the row so two never both generate). **Dry run on the app database (`marketing_portal`): 0 approved rows without steps.**
- **`1096b63` Issue 2, one owner rule** (`workItems/ownerRule.js`): active, eligible for the step, and for Post a poster on the step's calendar; 400 `OWNER_NOT_ELIGIBLE` with the reason. Applied to the assignment override, Tracker assign (all or nothing), reassign one stage, Work Detail owner change, plan validation (hand-picked grid owners and the posting owner), step generation (an owner who can no longer own the step is dropped) and team reassignment. The grid, the Tracker dialog and the recommendations offer only eligible people.
- **`a616c59` Low items.** Who is told (`accessConfig/responsibility.js`: everyone whose decide / approve / post calendars or responsibility changed gets `access:changed`, fallback people and admins included; newly responsible people get one notice about waiting work); the health check counts active admins as the final fallback; restore carries the preview's version (409 if the calendar changed); one write per person change; the plan grid hides decisions on rows you added or submitted; slot people sorted by name, then id.
- **`4052b02` Tests.** `review.read_all` proven by a teammate who passes the route check but lacks it; forced interleaving with test hooks for T6, M3 / issue 1 and M8 (two real overlapping requests); each run with its fix removed and failed. The T1 mount parser handles parenthesised middleware and comments; every allow-list entry names its check and `unguarded_route_checks.test.js` asserts each one runs. L4 with the real `apiFetch` and fetch failing offline.
- **Browser-check fixes (this commit).** Whole-plan decisions now also report rows another lead decided after the page loaded ("2 approved, 1 already decided by someone else since this page loaded"; the phone layout has only whole-plan decisions). A refused grid owner shows its reason once (the posting owner and the Post step owner share one cell).

**Browser check** (disposable `marketing_portal_uicheck`, API :8095, web :5199 with the project's Vite config, :8080 blocked; dropped after): issues 1 and 2, 19/19 at 1440 px and 20/20 at 390 px. Issue 1: three rows submitted; another lead approves row 2; the lead approves the selected three (desktop) or the whole plan (phone): the grid says 2 approved and 1 already decided, every row has its steps once, the planner gets two notices. Issue 2: the grid and the Tracker dialog offer only eligible owners; a non-poster is refused with the reason in the grid, Tracker assign and Work Detail; an eligible owner is accepted.

**Found, not fixed (outside this list):** `GET /api/notifications/preferences` and `DELETE /api/notifications/:id` call notification service functions that do not exist, so they answer 500. Recommendations for Content / Design use work preferences (empty preferences = nobody recommended) while the owner rule uses the job role, so the Tracker can say "nobody eligible" yet offer the designer.

## Final access fix (from Phase E and the independent review) (Status: COMPLETE; committed locally, not pushed)

Four commits, gate (shared build, typecheck, web build, all API and web tests) after each.

**Commit 1 `d01572b` — nobody-can-act gaps (H1–H3)**
- H1 The fallback decides: when nobody in a calendar's reviewers or plan approvers is active and eligible, its fallback people are notified, see the work in their queues and can decide (`can()` takes `primaryInactive`, set by the async resolver). Active admins are the final fallback.
- H2 Posters: the health check blocks a calendar with no active poster who can own Post steps (admin no longer counts or appears in the picker). No more "planner becomes the poster": the row is kept with a `NO_ACTIVE_POSTER` warning, the Post step waits unowned, and `step.needs_owner` reaches the posters' role holders, SM Managers and admins. The grid's autofill only picks Post owners among the calendar's posters.
- H3 Named people whose role, status or limit no longer fit a slot are skipped (the fallback takes over). Person changes run the health check on every calendar and are refused (409 `BREAKS_CALENDARS`) naming the calendars and settings to fix.

**Commit 2 `e73cfeb` — routing and races (M1–M10)**
- M1 default poster within calendar limits. M2 a row cannot change calendar apart from its plan (400 "Move the whole plan to change calendar"). M3 rows decided only while submitted, with a conditional write; the losing decision gets 409; `approve_all` no longer approves drafts. M4 nobody decides rows they added or submitted (`submittedById` recorded). M5 clip review and clip-feedback reopen never on your own step. M6 rating edits refused on your own work and need review on the calendar now. M7 settings saves read the database, carry the page's version, write with `findOneAndUpdate({calendar, version})`; 409 "Settings changed — reload". M8 cache generation counter. M9 team mutations guarded (PATCH keeps leads' operational edits: `user.manage` or `people.manage_operational`); every role/status route goes through `savePersonChange` (reason, self and last-admin guards, health check); invited people are never made active by the toggle; the web role dialog and status toggle ask for a reason. M10 reassignment only to an active person who can own every step.

**Commit 3 `1457b21` — low (L1–L4)**
- L1 help requests managed by people who review or post on the step's calendar, admins, the asker and the person asked. L2 workers get 404 on others' ratings, profiles and work history, teammates included. L3 no role names or display-name guessing in EditWorkspace; the plan grid names the calendar's configured plan approvers; `NoRoleLiterals` catches any value compared with a role key and `case` on role keys. L4 `/auth/me` failures sign out only on 401 or an account refusal (403 suspended, so fixed rule 9 holds); network and server errors keep the user and retry.

**Commit 4 `078a613` — tests that prove the rules**
- T1 the matrix reads the real route table (any quotes, nested routers, routes attached at start: 233 routes) and fails on any unguarded route not in `test/fixtures/unguarded_routes.js` (104 entries, each with its reason). T2 `route_guard_snapshot.json` is per route: method + path + guards + admitted roles (129 guarded routes). T4 rule 3 covers clips, rating edits, reopen and rows added to someone else's plan. T5 rule 7 requires each route's exact code and 409 `LAST_ADMIN` from the guard itself. T6 two reviewers decide one version at the same moment; plan-row races in `final_fix_m_routing_and_races`.
- `service_only_permissions`: the 12 permissions no route guard checks, every role trying the real action. `report.configure` and `automation.manage` are used by no route or screen (checked at the resolver: admin only).
- `OwnerReviewMode.test.tsx` waits for both of its requests. Tests remove the users they create; `scripts/purge-test-users.js` (local `marketing_portal_test` only) removed 2,722 leftover users and a full run now leaves 0.

**Browser check** (disposable `marketing_portal_uicheck`, API :8095, web :5199 with the project's Vite config, requests to :8080 aborted; dropped after): 34/34 at 1440 px and 34/34 at 390 px. H1 a named fallback Creative Lead sees and approves the Ads review after the only Ads reviewer is suspended in the People panel; H2 the Ads card shows "no active poster" and blocks saving, admin is not offered as a poster; H3 suspending Sales' only poster is blocked naming "Sales Calendar (Posted by)"; M2 refused; M3 two leads press "Approve whole plan" at the same moment: one "Plan approved.", the other "already decided by someone else", row approved once; M9 role change needs a reason and is in History, invited person suspended not activated, leads refused on status but keep operational edits. No page errors, no sideways scroll.

**Notes**
- M9 deviation: the brief said `requirePermission('user.manage')` on PATCH `/api/team/:id`; that would stop leads editing workers' operational fields (an approved rule), so it is `user.manage` or `people.manage_operational`, with role/status still admin-only in the service. The same `savePersonChange` path now also covers `/api/people/:id`, `/suspend` and `/reactivate`.
- L4: a suspended account answers 403 (not 401), so it also signs the tab out, as fixed rule 9 requires.
- Several API instances: parked until deployment (see `docs/ACCESS.md` §7).
- `plan_grid_pg2` "reads workload once per paste" has a 5 s timing limit that a heavily loaded full run once exceeded (6.7 s; 0.5 s alone, unchanged by this work).

## Access Phase E: verification (Status: COMPLETE; committed locally, not pushed)

No new features. Five defects found and fixed, each with a test, in separate commits.

**Defects fixed**
1. `88820bc` An admin could approve or send back their own plan. `calendar.approve` is now self-forbidden (403 `SELF_DECISION`); the plan grid hides review controls on your own plan; the web `can()` uses the shared self-forbidden list (it knew only `review.decide`).
2. `2664d00` A poster change moved Post steps already in progress. Only Post steps not started move (the update re-checks Not Started).
3. `433cb3b` With a calendar's only named reviewer suspended, review / pause / help / plan notices went to nobody. `decidersFor` (and the plan-move notice) now use the resolver's people (primary, else fallback).
4. `5b52c42` Revision-flag alerts ignored calendar limits. They now use the step's reviewers (or fallback) and the department's posters within their limits. The access-request notice now takes its recipients from `recipientsFor('access.requested')`.
5. `daf76cd` `GET /api/people/performance/team` listed every member's score side by side (no-ranking rule). It returns team-level figures only.

**Verification (tests, commits)**
- E1 `3d9b43d` `e2e_permission_matrix`: every permission-guarded route (123) × 7 roles + a calendar-limited lead, a named reviewer and a suspended user = 1,230 HTTP checks, 0 mismatches; decisions (review, classify, pause, post, plan approval) × 5 calendars × own / other's item = 416 checks, 0 mismatches. Documented service check: `/api/team/:id/changes` needs `people.manage_operational`. 12 keys are checked only inside services and are not in this matrix (see Open).
- E2 `58e7b5e` `e2e_routing_scenarios`: suspended named reviewer → fallback, nothing to them; plan moved to and from Ads after an approver change; two reviewers both told once, second gets 409; limit beats a naming; Post in progress keeps owner, not started moves; pause and help follow the settings; submission.ready, plan.submitted, pause, revision.flagged, step.needs_owner, step.overdue_manager, revision.flag_escalated, access.requested each reach exactly the resolver's recipients once.
- E3 `32e481d` `e2e_fixed_rules`: one test per fixed rule (DMs, no ranking, no self-approval ×4, 3-rating minimum, worker 404s, worker contact privacy, last admin, read-only own account, suspension: API + socket + open tab), on a throwaway database.
- E4/E5 `71f9cbf` `e2e_cache_and_rollback`: save clears the cache at once; a raw write by another process applies after the 5 s TTL (not at 4 s); people are never cached; restoring an older Ads version sends the waiting review back; with no WorkflowConfig at all the app uses the defaults and the admin page works; `scripts/reactivate-admin.js` (local only) recovers a locked-out admin.
- Timing (600 steps, 40 runs each, 2 alternating rounds, before = `72bd64c`): `/auth/me` 4.5 → 4.4 ms, `/review-hub` 44.5 → 40.6, `/work` list 150.7 → 161.9 (+7%), `/my-work` 27.8 → 27.9, `/feedback/threads` 54.6 → 55.7 (median).
- Browser (disposable `marketing_portal_uicheck`, :8080 blocked): 224/224 at 1440 and 390 px for every role (home, menu, plan, step, post, pause, help, Review Hub, Workload, Published, Chat, Profile, Access & Approvals as admin and refused for the others), no page errors, no sideways scroll; a calendar-settings save showed in another signed-in user's open tab in 440 ms without reload.

**Docs.** New `docs/ACCESS.md` (roles in plain words, calendar settings, fixed rules, safe reviewer change, History → Restore, admin recovery, developer notes, multi-instance behaviour). `CONTEXT.md` and `ROLES_AND_FEATURES.md` updated.

**Open**
- Several API instances: settings reach every instance within 5 s, but the live `access:changed` event only reaches sockets on the instance that saved (others update on focus or reconnect). A shared Socket.IO adapter (Redis) would fix it; not added (no new dependencies).
- Not in the HTTP matrix (checked inside services; several covered by older tests): `work.manage_steps`, `blocker.resolve.any`, `review.read_all`, `publish.edit_live_link`, `people.manage_operational`, `team.profile.report`, `report.configure`, `chat.mention_all`, `chat.share_asset`, `chat.revoke_share`, `chat.manage_groups`, `automation.manage`.
- Flaky under load: `OwnerReviewMode.test.tsx` ("my review" for the step owner) once failed to find `owner-review-status` in time during a slow full run; it passed 13/13 alone and 515/515 on the rerun of the whole web suite.
- The shared test database `marketing_portal_test` has collected about 400 active admin accounts from older test runs (tests that need a clean count use their own throwaway databases).

## Access Phase D: Access & Approvals admin page (Status: COMPLETE; committed locally, not pushed)

Page `/settings/access` (menu "Access & Approvals"), API `/api/access-admin/*`. Only `settings.access.manage` (the locked admin role): others get 403 and no menu entry.

- **People & Roles:** table (name, job role, role, calendar limit, status, last active = `lastLoginAt`) with search / role / status in the URL (`?q=&role=&status=&person=`). Side panel: role (7 system roles), status, calendar limit (All calendars or selected; shown only for roles with calendar-routed permissions: Creative Lead, Growth Lead, SM Manager), required reason, live preview "X will be able to … / They will lose …" from catalog labels (shared `describeAccessChange`). Saves through `changePersonAccess` (history, `access:changed`, socket reset). Guards: an admin can't change their own role or status (403 `SELF_DEMOTE` / `SELF_SUSPEND`); the last active admin keeps the role (409 `LAST_ADMIN`, also in the model).
- **Calendar Approvals:** one card per calendar: Plans approved by → Work reviewed by → Posted by → Fallback, each roles and/or named people. Pickers offer only roles holding the slot's permission (`calendar.approve`, `review.decide`, `publish.post`) and active people in them. Live health check (errors block Save: a slot or the fallback resolves to nobody active, a role/person without the permission; warnings: suspended named person, person limited away from the calendar, slot covered only by the fallback). Save preview, e.g. "Changing Ads Calendar reviewers will re-route 1 waiting review and 1 pause request to Amjith Lead." Save (reason required) goes through `updateWorkflowConfig` (version bump, history with the whole config before/after). Waiting reviews, plan rows and pause requests follow the resolver at once; each new recipient gets one `access_rerouted` notification per save; steps in progress keep their owners; open Post steps move to the calendar's first poster only when their owner is no longer a poster.
- **History:** every role, status, calendar-limit and calendar-setting change (who, when, field, before → after, reason, version), filters by type / calendar / person. "Restore this version" on calendar entries: same health check and preview, saved as a new version.
- **Role Guide:** read-only, the 7 roles' permissions grouped by area (shared `roleGuide()`).
- Shared: `WORKFLOW_SLOT_PERMISSION`, `WORKFLOW_SLOT_LABELS`, `roleHasCalendarScopedPermissions`, `describeAccessChange`, `roleGuide`. `AccessChange` gains `configBefore`, `configAfter`, `version`.
- Review Hub reloads its lists (and the Plans / Pauses tabs) when the user's access changes, so a new calendar limit or a reviewer change shows without signing out or reloading.
- Route parity test: `accessAdmin.routes.js` is listed as added after the frozen snapshot and must admit only the admin role.
- Tests: API `access_admin_page.test.js` (12), web `AccessApprovalsPage.test.tsx` (9).
- Browser check (disposable `marketing_portal_uicheck`, test API :8095, scratch Vite config, :8080 blocked): 35/35 at 1440 and 390 px — Ads reviewers Growth Lead → named Creative Lead moves the waiting Ads review (Creative Lead notified once, approves it; Growth Lead no longer sees it, 403); limiting the signed-in lead to Ads drops the SM review from their Review Hub live; demoting the last admin refused; previous Ads settings restored (version 2).

## Access Phase C: the app runs on the resolver (Status: COMPLETE; committed locally, not pushed)

No visible change except the documented fixes below. Commits: `a8e426f` C1, `909a7ee` C2, `02a0aae` C3, `2f38431` C4, `80e27a8` C5 (gate after each).

### C1: API services
- Every hard-coded role check from the Phase A table asks the resolver: `lib/roleAccess.js` (sync, over the shared resolver: `hasPermission`, `isOwnScope`, `seesAll`, `isReadOnly`, `isSuperuser`, `canTakeSteps`, `rolesWith`, `stepTakingRoles`, `ownerCandidateRoles`, ...) and the calendar-routed decisions in `workItems/deciders.js` over `lib/accessResolver.js` (`assertDecidesOn` with `review.decide` / `calendar.approve` / `revision.classify`, `canDecideOn`, `decidersFor`, `decisionCalendarFilter`). People for routing come from `reviewersFor`, `planApproversFor`, `postersFor`, `recipientsFor`. Fixed rules stay fixed code (last-admin guard, no self-approval, own-scope privacy).
- Test fix: `CalendarTabs.test.tsx` pins Date to 2026-11-10 (its fixture due dates had started to pass).

### C2: API routes
- `requirePermission` / `requireAnyPermission` ask the shared resolver (no admin role bypass; the locked role holds every key). `portal.view` replaced per module by its split key. `req.ability` from the system role (locked role: manage-all).
- `test/fixtures/route_guard_snapshot.json` (from `scripts/snapshot-route-guards.js`, pre-C2) freezes the roles each of the 101 guards admitted; the parity test checks the v2 guards admit exactly the same.

### C3: web
- `/auth/me` and login return `access`: v2 permissions, calendars per routed permission, `dataScope`, `readOnly`, `takesSteps`, `superuser`, `calendarScope`.
- `lib/access` (`useAccess`, `roleAccess`, `homePathFor`) over `lib/accessCore` (pure; falls back to the role with the default config). `RoleBoundary` takes `permission` or `seesAll`; `ProtectedRoute` has `readOnlyRedirect`. Routes, navigation, buttons and pages use `can(permission, { calendar, ownerId })` and role attributes.
- Guard `NoRoleLiterals.test.ts`: fails on role helpers, role-key comparisons, role-group lists or `portal.view` in app code (Quick sign in allow-listed).

### C4: sockets and refresh (documented changes 3, 4, 5, 6)
- `accessConfig/personAccess.service.js` `changePersonAccess`: the only way to change role, status or calendar limit (people, team, access-request and suspend paths use it): validates, saves (last-admin guard), AccessChange history, `access:changed` to that user, then closes their sockets (400 ms later). The Person save hook no longer disconnects. Guard test: no other writes of these fields.
- `accessConfig/workflowConfig.service.js` `updateWorkflowConfig` (for Phase D): version bump, history, cache cleared, `access:changed` to everyone in the old or new lists.
- Role rooms removed; `comment:new` goes to the user rooms from `recipientsFor('comment.posted')` (the step calendar's reviewers or fallback, plus the admins) instead of both lead rooms and admin.
- Web: `lib/accessEvents` — `access:changed` and reconnects reload `/auth/me`; so does the tab regaining focus (throttled 5 s).
- Tests updated for these changes: phase4d and phase12b socket tests.

### C5: fixes (documented changes 1 and 2)
- Classifying a revision flag on your own step: 403 `SELF_DECISION` (`revision.classify` self-forbidden; Review Hub no longer offers it).
- Overdue escalation: every active SM Manager of the step's department, or every active SM Manager when it has none (was the first one only); still once per person per due date. Parity and phase7h expectations updated for exactly these two.

### Gate
- Per commit: typecheck 0 errors, web build clean, all tests. Final: web 501/501 (63 files), API 1665/1665 (87 files).
- New tests: route parity against the snapshot; `access_changes.test.js` (8: one change path, history, access:changed before disconnect, calendar limit, last admin, WorkflowConfig changes, comment:new reaches exactly the resolver's recipients, write guard); `access_fixes.test.js` (5); web `AccessChangedRefresh` (2), `NoRoleLiterals` (2).
- Browser regression 163/163 on the disposable `marketing_portal_uicheck` (dropped after; test Vite config proxied to :8095, `/__uicheck` marker required, :8080 blocked): all 7 roles at 1440 and 390 px land on their home page with their menu, and open Review Hub, Workload (hidden for workers), Published and Chat with no error screen or sideways scroll; an Ads plan created and submitted by the SM Manager, refused for the Creative Lead (403 WRONG_CALENDAR) and approved by the Growth Lead; an Ads step submitted by the editor, refused for the Creative Lead, approved with 4 stars by the Growth Lead and posted by the SM Manager; a pause request decided by the right lead (wrong lead 403); a help request answered and resolved by the lead (head 403); and a live role change: the writer's menu switched to the SM Manager's while signed in, with no reload. The flows used the app's own API calls from each signed-in browser session; navigation and pages were checked in the UI. Screenshots in the session scratchpad (`uicheck/shots-phase-c`).
- Not changed: the WorkflowConfig seed was not run with `--confirm`; the resolver's default covers missing configs.

## Access Phase B: catalog v2, models, seed, resolver, parity (Status: COMPLETE; committed locally, not pushed)

Scope (approved, smaller version): B moves every rule into one resolver with no behaviour change; C switches the API, web and sockets to it (plus web refresh on access change, last-admin guard in the UI flow, notifications to every SM Manager); D adds one admin page (role and calendar scope per person; reviewer, plan approver, poster and fallback per calendar). No permission-ticking page, no custom roles, no step-list or offset editing, review never switched off.

### Built (nothing in the app reads it yet)
- `@mmp/shared` (end of `index.ts`): `PERMISSION_CATALOG` (key, area, label, description, calendarScoped, routedBy), 40 keys in 9 areas. `portal.view` is split into `work.view_all`, `calendar.view`, `feedback.view_all`, `assignment.view` (`PORTAL_VIEW_SPLIT` per API module). New: `review.decide`, `review.read_all`, `publish.post`, `publish.edit_live_link`, `blocker.resolve.any`, `people.manage_operational`, `team.profile.report`, `chat.mention_all`, `settings.access.manage`, `settings.manage`, plus four needed for exact parity: `work.manage_steps` (change owner/date/skip: SM and admin, not the leads who hold `assignment.override`), `chat.share_asset`, `chat.revoke_share`, `chat.manage_groups`.
- `SYSTEM_ROLES`: the 7 fixed roles (permissions, dataScope, readOnly, takesSteps; admin locked). `defaultWorkflowConfig(calendar)`: today's rules. Pure resolver: `can(user, permission, { calendar, ownerId }, config)`, `decisionCalendars`, `stepEligibility`, `seesContactDetails`, `isReadOnlyRole`, `takesSteps`, `dataScopeOf`. Only `review.decide` is self-forbidden: classifying a flag on your own step is allowed today (feedback/service.js:418), kept for parity.
- API: `WorkflowConfig` (one per calendar: reviewers, planApprovers, posters, fallbackApprovers as roles and/or user ids; version bumps on change; cache cleared on change), `AccessChange` (history; written from Phase D), `Person.calendarScope` (optional, unset by default, so existing records are unchanged).
- `src/lib/accessResolver.js`: `can`, `decisionCalendars`, `stepEligibility`, `reviewersFor`, `planApproversFor`, `postersFor` (people and the default poster), `recipientsFor(event, item)` for submission.ready, plan.submitted, revision.flagged, revision.flag_escalated, step.needs_owner, step.overdue_manager, access.requested. Reads configs through a cache (cleared on change, 5 s TTL); a calendar without a stored config uses the default. Fallback (fixed rule 12): every active admin plus named people when no primary is active.
- Correction to the Phase A report: `plan.service.js:508,880` is not a notification; it is the default Post owner of new rows (first active SM Manager). `postersFor().defaultPoster` keeps it.
- Fixed rule at the model level: the last active admin cannot be demoted, suspended or deleted through `save`, `updateOne`, `updateMany`, `findOneAndUpdate`, `deleteOne`, `findOneAndDelete` (409 `LAST_ADMIN`). `deleteMany` (clean-up) and raw collection writes are not guarded.
- `scripts/seed-workflow-config.js`: dry run by default; `--confirm` required; local databases only (refuses SRV and non-local hosts, and NODE_ENV=production); backs up `workflowconfigs` to `apps/api/backups/` (git-ignored) first; creates only missing configs; a second run changes nothing. A dry run disables automatic collection and index creation, so it writes nothing at all.

### Dry run on the real database (not confirmed)
```
DRY RUN (add --confirm to write): database "marketing_portal"
  sm                     CREATE reviewers=role:creative_lead; planApprovers=role:creative_lead; posters=role:sm_manager; fallback=role:admin
  sales                  CREATE reviewers=role:creative_lead; planApprovers=role:creative_lead; posters=role:sm_manager; fallback=role:admin
  ads                    CREATE reviewers=role:growth_lead; planApprovers=role:growth_lead; posters=role:sm_manager; fallback=role:admin
  academics_management   CREATE reviewers=role:creative_lead; planApprovers=role:creative_lead; posters=role:sm_manager; fallback=role:admin
  other                  CREATE reviewers=role:creative_lead; planApprovers=role:creative_lead; posters=role:sm_manager; fallback=role:admin
  5 to create, 0 kept. Nothing else is changed.
```
- Incident: the first dry run created an empty `workflowconfigs` collection with its unique index in `marketing_portal` (Mongoose builds indexes when a model loads; no documents). It was dropped right after (checked empty first), and the script now turns off automatic collection and index creation; a re-run left no new collection.

### Tests
- `access_parity.test.js` (permanent): every v1 key × 7 roles; every API route guard (scanned from the route files, portal.view split by module) × 7 roles; 19 decision actions × 7 roles × 5 calendars × owner/non-owner (1,330 checks); scope.js and decisionCalendarsFor; eligibility for every role × job role × stage × calendar; routing on the test database (reviewers, plan approvers, posters, default poster, all 7 recipient events, eligibility, can) with no stored config and with the seeded configs; a changed config (named reviewer, version bump, cache, fallback). 100% equal.
- `workflow_seed.test.js`: dry run writes nothing (not even the collection); refuses SRV, non-local and mixed hosts and production; `--confirm` backs up and creates the 5 configs; a second run changes nothing.
- `access_fixed_rules.test.js`: an admin who is not a DM member gets 403 on its messages and details (the member reads it); nobody decides on their own work, admin included, on any calendar; last-admin guard on every model path.

### Gate
- Typecheck 0 errors, web build clean, web 497/497 (61 files), API 1652/1652 (85 files); every existing suite passes unchanged.

## Quick role sign-in and Switch account, dev only (Status: COMPLETE; committed locally, not pushed)

### Investigation
- `DevQuickLogin.tsx` existed and rendered on the login page, but showed nothing: `.env.local` held the newer `{ v: 2, accounts }` list (with job roles), while `parseQuickLogins` accepted only a plain array, so it read zero accounts and hid itself.
- Format: base64 of JSON `{ v: 2, accounts: [{ label, jobRole, email, password, role }] }` (a plain array still reads). The generator described earlier (`write-quick-logins.js`) was not in the repo; it is added now.

### Built
- Login page: "Quick sign in (dev only)" under the Sign In card; one row per role for all 7 roles (Admin, Creative Head, Production Head, Creative Lead, Growth Lead, SM Manager, Executive; "Other" for unknown roles), small chips "Name · job role" (name alone without a job role); a role without an account says "No test account". One click signs in and lands on the role's home (workers My Work, others Dashboard).
- Profile menu: "Switch account (dev)" opens the same grouped list (current account marked and disabled); a click signs out, signs in as that account and reloads on its home page; a failed sign-in shows the error in the dialog.
- Dev only: both render behind `import.meta.env.DEV`; the build switch `VITE_QUICK_LOGIN_IN_BUILD` and its `vite.config.ts` guard are removed. The build test builds the app itself (temp folder, a known list through process env) and always runs: no quick sign-in code, text, emails or list (also not the `.env.local` list) in the bundle.
- `apps/api/scripts/write-quick-logins.js`: writes `VITE_QUICK_LOGINS` from `ADMIN_SEED_*` and `SEED_PASSWORD_*` with each account's current name, role and job role from the local database (read only; `--no-db` uses the seed definitions). Leaves out missing or suspended accounts and accounts whose password no longer matches the seed password. Prints names and roles only.
- `apps/api/scripts/seed-missing-users.js --only=KEY,... [--confirm]`: adds named seed users that are not in the database (never updates; joins them to Team Chat). Dry run by default.

### Accounts (regenerated, 15; every role has one)
- At the user's request, seeded with the new script (additive; each joined Team Chat; nothing else changed): Test Production Head and Test Growth Lead (`SEED_PASSWORD_PRODUCTIONHEAD`, `SEED_PASSWORD_GROWTHLEAD`), and Test Creative Lead (`creativelead@demo.haca.local`, which was missing).
- `seedUsers.js`: the Creative Lead (key `CREATIVEHEAD`, kept for older `.env` files) now reads `SEED_PASSWORD_CREATIVELEAD` first, then `SEED_PASSWORD_CREATIVEHEAD`. With `CREATIVELEAD` set, `SEED_PASSWORD_CREATIVEHEAD` is unused.
- Creative Head: Test Executive (`executive@demo.haca.local`, role creative_head, opened by `SEED_PASSWORD_EXECUTIVE`), picked up by the generator's check of other `@demo.haca.local` accounts against the seed passwords.
- Left out: `creativehead@demo.haca.local` (now Adhil Mubarak, a Creative Lead; password changed since seeding; not touched).
- `apps/api/.env` lists `SEED_PASSWORD_WRITER1` twice; the first one is used.

### Gate
- Typecheck 0 errors, web build clean, web 497/497 (61 files, none skipped), API 1636/1636 (82 files). New tests: grouping by the 7 roles with "Name · job role", list formats, one click signs in as the right account and lands home, Switch account signs out then in and reloads, a failed switch shows the error, absent from the production build; seed password order (`seed_password_keys.test.js`).
- Browser check 23/23 at 1440 and 390 px on the disposable `marketing_portal_uicheck` (dropped after; scratch Vite config proxied to :8095, a `/__uicheck` marker required, :8080 blocked): 7 groups and labels, the Sign In button stays on screen, section under the form, no sideways scroll, one click lands on My Work, Switch account to the Creative Lead reloads on the Dashboard.

## Request help modal, and no browser popups (Status: COMPLETE; committed locally, not pushed)

### What was there before (investigation)
- "Request help" on Work Detail was `prompt()` then `alert('Help request broadcast to team: …')`: no API call, nothing stored, nobody notified.
- "Request help" on My Work opened the **Mark blocked** form pre-filled with "Waiting for feedback", so it blocked the step. My Work has its own "Mark blocked" button; nothing else depended on this one. It now opens the same Ask for help dialog (no block).
- 121 browser popups in 24 files: 103 `alert` (102 error/success messages plus the fake help "broadcast"), 15 `confirm`, 3 `prompt` (the help prompt, Reopen step's reason, Writing Studio "Image URL").

### Help requests (API: `help.service.js`, `helpRequest.model.js`, new `HelpRequest` collection)
- `GET/POST /api/work/:id/help-requests`, `POST …/:helpId/replies`, `POST …/:helpId/resolve`.
- The step owner asks one person: the step's deciding lead (default; `decidersFor(calendar)`), an SM Manager, or the owner of another step on the same piece. Topic (Brief unclear / Need files or assets / Technical issue / Other), message (required, ≤ 1,000), optional https link.
- The chosen person gets one notification (`help_requested`, link `/work/:id#help`). Replies notify the other party; resolving notifies the asker and helper (never the actor).
- Access: the asker, the helper, both leads, SM Managers and admin reply and resolve; read-only heads view only (403 on writes); another worker gets 404 (a step owner who was asked sees only the request sent to them). Finished or skipped steps take no new requests (409).
- Never pauses or blocks the step: the step record is not written, so status, intervals, work time and KPIs are untouched (tested).
- Tracker: `openHelpCount` per step, a small chip with the tooltip "N open help requests". Review Hub timeline: `help_requested` / `help_resolved` events (message under the review-text rule) and `step.openHelpCount`.

### Web
- `components/help/HelpRequests.tsx`: Ask for help dialog (focus trap, Esc closes, inline validation), and the Work Detail card: open requests (topic, message, link, who asked whom, when, replies, reply box, Mark resolved), resolved ones collapsed under History. `#help` links scroll to it.
- `lib/uiFeedback.tsx`: `toast.error/success/info`, `confirmDialog()` (named item, red danger button, focus on Cancel) and `promptDialog()` (validation). Mounted in `App`; mounts itself when used outside the shell. Esc and Tab are taken in the capture phase, so a confirm over another modal (Version history) closes alone.
- Every alert is a toast (7 success messages as success toasts), every confirm a confirm dialog naming the item, the two remaining prompts small form dialogs (Reopen: optional reason; Image URL: https only).
- Guard: `NoBrowserPopups.test.ts` fails on `alert(`, `confirm(`, `prompt(` (bare or on window/globalThis/self) in web source.

### Gate
- Typecheck 0 errors, web build clean. Web 491/491 (60 files; 1 skipped: the production-build quick sign-in check, skipped while `VITE_QUICK_LOGIN_IN_BUILD=true` is set locally). API 1633/1633 (81 files).
- New tests: API `help_requests.test.js` (10); web `uiFeedback` (6), `HelpRequests` (8), `NoBrowserPopups` (2), `ReplacedConfirms` (7: delete clip, restore version over its modal, unshare asset, remove photo, sign out device / other devices, skip step, reopen reason). Route inventory classifies `:helpId`.
- Not covered by a test of their own (same `confirmDialog` call, covered by the shared tests and the guard): Profile photo in ProfileView, bulk approve access requests, delete plan, delete row, chat delete message / archive / leave group, suspend or reactivate a person.
- Browser check 39/39 at 1440 and 390 px on the disposable `marketing_portal_uicheck` (dropped after): ask for help (default lead, validation, http refused, toast, card), the step stays In Progress, the lead replies and resolves from `#help`, the worker sees History; Skip step and Sign out other devices (Cancel, Esc, Confirm); no sideways scroll; zero native dialogs. Note: the dev server's `/api` proxy is fixed to :8080, so the first attempt sent two failed sign-ins for non-existent `@uicheck.invalid` emails and one `GET /api/status` to the real API (read-only; nothing written). The check then ran with a scratch Vite config proxied to :8095.

## Header search and Quick sign-in in builds (Status: COMPLETE; committed locally, not pushed)
- Header kept as before (Search | Team Chat with avatars) with a standard look: the search segment is a white search field (icon, "Search tasks and content…", "Ctrl K" hint) that opens the same search; Team Chat is one line (icon, label, unread badge, avatars); active chat uses ink instead of indigo. The earlier `HeaderSearch` rework was dropped (it was never saved and broke the dev server).
- Quick sign-in can be kept in a production build with `VITE_QUICK_LOGIN_IN_BUILD=true` in `apps/web/.env.local` (temporary, testing only: it puts the listed passwords in the bundle). The panel then says "Testing only: remove before hosting". With the flag off the build has no trace of it (checked by building both ways). The build test is skipped while the flag is on. (Removed later: quick sign-in is dev only now; see above.)

## Review Studio for the step owner (Status: COMPLETE; committed locally, not pushed)

Gate per commit: typecheck 0 errors, web build clean, API 1622/1622, web 452/452 (API commit) and 464/464 (web commit).

- `20ab89b` API: owners read and reply; notifications per comment.
- `34cc639` Web: "my review" mode in Review Studio; threaded replies for everyone; "View review" entry points.
- Small fix: in the owner view, the comment that request-revision saved is labelled "Revision request", and the bar shows "See revision request" (scrolls to and selects it) instead of repeating its text. It is matched without any data change: a first comment with the same text written within two minutes of the decision. Gate: web 467/467, API 1622/1622, typecheck and build clean; browser check 6/6 at desktop and phone width (real database unchanged).
- Small fix: request-revision now saves its comment with `kind: 'revision_request'` (new optional field; nothing stored on other comments, existing records untouched). The owner view uses the field first (linking each changes-requested event to the tagged comment nearest it, within two minutes) and keeps the text-and-time match only for older comments without it. Gate: API 1623/1623, web 469/469, typecheck and build clean; browser check 6/6 (real database unchanged).

### Access
- The step owner opens `/work/:id/review` for their own step (workers skip the reviewers' queue). They read every version, comment, reply, pin, resolved state, decision message and rating message.
- The owner may only reply: threaded, text only, to a comment on the same step (a reply to a reply joins the first comment's thread). New comments, pins and resolving return 403 `OWNER_REPLY_ONLY`; approve, request revision, rating and classify stay 403. Owners could post and resolve before; only the locked workspaces used that.
- Leads (canDecide), admin and the read-only heads keep their access; the heads are view only (403 on comments, replies and resolve). Other workers get 404.

### Owner UI
- Header: step, version selector, status chip (Waiting for review / Changes requested / Approved ★N / Rework in progress) and waiting time. The viewer shows the lead's pins read-only.
- Side panel: threads with replies, All / Unresolved / Resolved filters, a reply box per comment; Brief, Versions and Outputs as before.
- No decision bar: the lead's decision (and rating) message, then Start rework or Resubmit link through the existing flow. Status and messages come from the Review Hub step timeline (Phase 3 privacy rules).
- "View review" on My Work and Work Detail once a version exists.

### Lead UI and notifications
- Owner replies appear in the thread with the owner's name and an "Owner" label; an open comment whose latest reply is the owner's shows "New reply". Reviewers can reply too. Decisions unchanged.
- One notification per comment: a reviewer's comment or reply -> the owner (link `/work/:id/review`); the owner's reply -> the lead who wrote that comment, or the calendar's deciding leads if that lead no longer decides it.
- Also: the route-boundary test now waits for the Review Hub request (it was intermittent in full runs).

### Browser check (disposable `marketing_portal_uicheck`; desktop 1440 and phone 390)
- 26/26 checks. SM step (desktop): the Creative Lead commented and requested changes; the owner opened "View review" from My Work, read the comment and decision message, replied, started rework and resubmitted (version 2); the lead saw the reply with the "New reply" badge and approved with 4 stars; the owner saw "Approved ★4" at phone width. Ads step (phone): the Growth Lead commented; the owner opened the notification link and replied; the Growth Lead (not the Creative Lead) was notified and saw the reply. Another worker got 404; the Creative Head saw comments with no reply box or resolve and got 403 on commenting. One notification per comment throughout.
- Screenshots in the session scratchpad (`uicheck/shots_orv`). Database dropped, servers stopped; the real `marketing_portal` unchanged.

## Simple workload: step counts (Status: COMPLETE; committed locally, not pushed)

Gate per commit: typecheck 0 errors, web build clean, all tests passing (A: API 1598, web 446; B: API 1615, web 446; C: API 1615, web 452).

- `d1ee41a` A: shared `workloadFor`, bands and `pickOwner` (@mmp/shared).
- `45eb18e` B: API and suggestions on step counts.
- `1f5e07f` C: screens; old hours/percentage fields removed from the API.
- `e5e771c` Plan grid: owner-cell chips wrap under the select (found in the browser check).
- `e931024` Plan grid owner select: closed, a cell shows only the band dot and the name; the open list keeps "N due this week". Gate: API 1615/1615, web 452/452, typecheck and build clean; browser check 6/6 on the disposable database (real database unchanged).

### Rules
- In progress: the person's steps with status In Progress (rework and paused included).
- Due this week: steps the owner has to act on (Not Started and unlocked, In Progress, Blocked, Feedback with changes requested), due today to today + 6 in IST, overdue included. Waiting for review, Pending, Approved, Published, skipped and locked steps do not count.
- Limit: `activeStepLimit` per person, default 4 (no default stored; missing means 4), 1 to 20, set by admin and both leads (403 for others, audited).
- Bands: Available (2 or fewer due), Busy (up to the limit), Over (above it). No hours or percentages anywhere in workload.
- `pickOwner` (autofill, import, Recommended Owner): eligible, fewest due in the target step's 7-day window, fewest in progress, name, id. No 85% rule; an over-limit pick is still made with "Over limit: <name> has N due this week." Autofill counts steps already planned in the plan or run, so work spreads. Post stays with SM Managers; Recommended Owner keeps team members first.
- Workload is a planning tool: lists sort by name; the directory's load sort is gone. Workers see only their own numbers.

### What changed
- API: `GET /api/workload` (bands, people, jobRoles, canEditLimit), `GET /api/workload/:id/steps`, `PUT /api/workload/:id/limit`; the limit also through `PATCH /api/team/:id` and the people update. Plan validation's "Workload saturation ≥85%" became the over-limit warning. Tracker recommendations and generated steps keep over-limit picks. Directory, profile (steps due per week), dashboard (band counts) and My Profile (real band) use `workloadFor`. Old hours fields had no reader left and were removed.
- Plan rows: suggested owners store `ownerReason` and `ownerWarning` (optional, written on save only; existing rows untouched).
- Web: Team Workload page rebuilt (band chips that filter, job role / band / search in the URL, rows by name with counts, next due, band and a limit pencil, side panel of open steps, cards on phones; "Suggest an owner" kept without effort hours). Owner dropdowns (plan grid, row panel, Tracker Assign, plan form, profile reassign) show a band dot and "N due this week"; over-limit is marked but selectable. The grid's Auto chip shows the reason and an Over limit chip when over. Profile, dashboard and My Profile show counts and bands. Effort hours removed from Edit details, My Work, the Calendar and access approvals; stored effort and capacity values stay unused.
- Differences from the spec (approved): Work Detail's Edit details has no owner field, so it only lost the effort field; the Workload page's unsaved "override" section was removed.

### Browser check (disposable `marketing_portal_uicheck`, 6 workers, 2 plans; desktop 1440 and phone 390)
- 45/45 checks: workload chips, filters, side panel, limit edit (pencil, saved, reset), workers see only their own row and get 403 on limits; plan grid Auto on the 10-row plan (work spread, reasons on every Auto chip, over-limit chips when every worker's limit was 1); Tracker Assign options with load; profile and dashboard counts with no hours; own profile without "Optimal"; Work Detail without effort; regression: a plan created, submitted and approved, and one Reel's Edit submitted, approved and its Post published.
- Before and after screenshots in the session scratchpad (`uicheck/shots_wl`). Database dropped, servers stopped; the real `marketing_portal` was unchanged during the check (real-app sign-ins earlier the same morning changed sessions and last-login times; nothing from the checks).

## Review Hub redesign (Status: COMPLETE; committed locally, not pushed)

Gate in the working tree before the commit: typecheck 0 errors, web build clean, API 1585/1585, web 446/446.

- `404aa81` Review Hub: inbox and timeline; round-4 flags on every revision path.

### Decisions applied (Option 1)
1. Round-4 flags come from the shared changes-requested step, so Review Studio, Work Detail (version and transition paths) and Shoot review all flag. Rounds are counted from the step, per cycle (a cycle starts after an approval that was later reopened).
2. One flag per step per round-4 crossing; a later reopen that reaches round 4 again re-arms the same flag and keeps the earlier crossing in `previousCrossings`. A flag write failure is logged and never fails the decision. The hourly rule scans steps with 3+ change requests and runs the same check.
3. Readers switched to real data, older FeedbackEntry records only as a fallback: autofill (now removed, see below), reviewer turnaround (submit to decision on versions the person decided), reviewer notes (revision event, then status event, then older entry).
4. `POST /api/feedback/work-item/:id` and `POST /api/feedback` return 410 (`FEEDBACK_REVISION_RETIRED` "Use Review Studio", `FEEDBACK_REPLY_RETIRED` "Use Resubmit"). FeedbackEntry data is kept and still readable.

### Figures that changed on the real database (read-only check)
- FeedbackEntry: 0 records, so note texts do not change.
- Reviewer turnaround: Creative Lead 3.2 h (default) → 1.7 h (16 decisions). It is now the lead's own figure only: removed from the team performance list.

### Review Hub (`/feedback`)
- `GET /api/review-hub` (tabs with counts; leads by the calendars they decide, admin and the read-only heads all, workers their own steps) and `GET /api/review-hub/steps/:id/timeline`.
- Lead tabs: Waiting for review, Changes requested, Pause requests, Plan approvals, Flagged (round 4), History. Worker tabs: Needs my action, Waiting for review, History. Oldest waiting first; search (title or owner) and calendar filter in the URL.
- Detail panel: header (title, step, owner, status, version, due, "N revisions"), one main action (Open in Review Studio, Classify root cause, Start rework, Resubmit link, or Open Work Detail; read-only heads always Open Work Detail), and an oldest-first timeline (submitted, changes requested with root cause, rework started, pause events, approved with rating, reopened, flagged, classified, earlier notes). Private text follows the Phase 3 rules.
- Old forms ("Submit Thread Update", "Request a revision (new round)", "Respond to Latest Reviewer Feedback") and the "Two-Entry" wording are gone. Workers now have a "Review Hub" item in the sidebar.

### Fairness in suggestions (added in this phase)
- Autofill and Recommended Owner no longer use revision history (autofill used it as a tie-break; Recommended Owner as its third sort key and in its reason text).
- One shared rule, `apps/api/src/lib/pickOwner.js`, for autofill, import and Recommended Owner: eligible, under 85% load, lowest load, then name, then id. Recommended Owner keeps team members first and still names the least-loaded person with a capacity warning when nobody is available. (Workload definitions still differ between these; the next phase unifies them.)
- Team Workload page: no "Avg Revs"; the API no longer computes it. Team directory: no "Has late work" filter and no late count on the cards (the person's profile keeps it).
- Fixed: the hourly round-4 rule referenced a removed variable.

### Browser check (disposable `marketing_portal_uicheck`, API :8093, web :5301)
- Creative Lead, Growth Lead, a worker and the Creative Head at desktop (1440) and phone (390) width: 58/58 checks (tabs and counts per role and calendar, main actions, history timeline order and rating, Classify on the flagged step, no old forms, worker nav item, no horizontal scroll).
- Before and after screenshots in the session scratchpad (`uicheck/shots_hub`). Database dropped, servers stopped; the real `marketing_portal` counts and latest update times are unchanged.

## Pause work with lead approval (Status: COMPLETE; committed locally, not pushed)

Gate in the working tree before the commit: typecheck 0 errors, web build clean, API 1573/1573 (76 files), web 436/436 (52 files).

- `37f8a6c` Pause work with lead approval.

### Decisions applied
1. The shared calculator merges overlapping intervals, so time paused for two reasons at once is subtracted once. Read-only check on the real database: 0 of 57 steps change; only 1 step has intervals at all, and none overlap.
2. Status stays In Progress; "Paused" comes from `pauseState` (`requested` or `paused`).
3. Working days: Monday to Saturday (IST), one shared constant (`WORKING_DAYS_IST`), no holiday list.
4. Reminders run as an hourly rule in the worker, through BullMQ or its in-memory fallback when Redis is down. Nothing is sent when the worker process is not running. Each run that sends something is logged.
5. Unblocking, and any move back to In Progress, closes only blocked and waiting intervals. Before, it closed every open interval, which also ended a reopen pause early.
6. Resume: the owner, any lead who decides that calendar, or admin.
- **Reassignment:** a pending request is cancelled and the old owner is told. A paused step stays paused, and the new owner can resume it.
- **Overdue:** a paused step can still go overdue (due dates never change). A "Paused" label shows next to Overdue.
- **Plan move to or from Ads:** decisions follow the step's current calendar, and the new calendar's lead is told about pending requests.

### What changed
- **Data (additive only):**
  - a new `PauseRequest` collection, one record per request (pending, cancelled, rejected, approved, resumed), with at most one pending per step;
  - on the step, `pauseState`, and a new interval kind `manual_pause` on both the step and the current round;
  - a new automation rule record, `pause_reminders`.
- **API:**
  - `POST /api/work/:id/pause-request` (owner): reason Urgent task or Other, a required note, an optional urgent step (one of their own open steps) and an optional future "pause until" date.
  - `POST .../pause-request/cancel` (owner, pending only).
  - `POST .../pause-request/decide`: the lead of the step's calendar (`canDecide`), admin as backup, never the requester. The other lead gets 403 `WRONG_CALENDAR`. If the step is no longer In Progress, unlocked and not reopen-paused at decision time, the answer is 409.
  - `POST /api/work/:id/resume`.
  - `GET /api/work/pause-requests`: leads see their calendars, admin and the read-only heads see all, others see their own.
  - Every write is a conditional update. History is kept as `work_item.pause_requested`, `_cancelled`, `_approved`, `_rejected` and `_resumed` events.
- **Pause interval:**
  - An approved pause opens a `manual_pause` interval at the approval time, so time keeps counting while a request is pending. Resume closes it.
  - The reopen logic ignores this kind, and resume touches only this kind.
- **Guards while paused:** submit-link, every transition and new blockers return 409 `STEP_MANUALLY_PAUSED`. `getAvailableActions` hides the work actions.
- **Notifications:**
  - a request goes to the deciding lead(s);
  - a decision goes to the worker, and an approval also to the SM Manager;
  - a resume goes to the lead(s) and the SM Manager, not the person who resumed.
- **Reminders:** on a working day from 09:00 IST, the lead is reminded once about a request still undecided since an earlier working day. The worker is reminded once on the morning of the "pause until" date. Pauses never end automatically.
- **Web:**
  - My Work and Work Detail: Request pause (dialog), a "Pause requested" banner with Cancel or the lead's Approve and Reject, a "Paused" banner with reason, until-date and Resume, and a note when the last request was not approved.
  - Work Detail: "Paused N times · total" (not a score).
  - Feedback page: a "Pause requests" tab.
  - Tracker: a "Paused" or "Pause requested" chip with the reason as its tooltip, and both states in the Status filter.
  - A "Paused" time label next to Overdue.
  - Interval lists in profiles and the Tracker label the kinds ("Paused (approved)").
  - Read-only roles see the state without actions.

### Tests
- New `apps/api/test/pause_requests.test.js` (21):
  - merging blocked, reopen and manual pause overlaps (work and rework time); working days;
  - requests only while In Progress; one pending at a time; cancel; bad input;
  - right lead, wrong lead 403, worker, read-only head and SM Manager refused, admin allowed, self-decision blocked;
  - 409 at decision time;
  - time keeps counting while pending and after rejection, stops from approval, and counts again after resume;
  - reopen and manual pauses on the same step don't end each other; unblocking leaves other kinds open;
  - paused guards; resume rights;
  - history and notification counts (each person once);
  - the lead reminder (Sunday and before 09:00 skipped, sent once) and the pause-until reminder;
  - reassignment; a plan moved to Ads; the lead list per calendar; the Work Detail payload with Overdue and Paused; the Tracker payload.
- New `apps/web/src/components/__tests__/PauseControls.test.tsx` (12):
  - the request dialog (note required, urgent step picker, payload) and banners;
  - Approve and Reject with an optional message; the read-only view;
  - the Feedback tab;
  - actions hidden while paused; Paused next to Overdue; the Tracker chip, tooltip and filters.
- Updated: `phase7b_retired_jobs` (the default rules now include `pause_reminders`).

### Browser check
Disposable `marketing_portal_uicheck` (5 test-only users; an SM step and an Ads step in progress per run). API on :8093, web on :5301, at 1440 and 390 px: **43 of 43 checks passed**.
1. The worker asks for a pause on Work Detail and sees "Pause requested" with Cancel.
2. The Creative Lead sees only the SM request on the Pause requests tab and rejects it with a message.
3. The worker sees the message and asks again.
4. The Creative Lead approves on Work Detail.
5. The worker sees Paused with the reason, the Paused label and no Submit link, resumes, sees "Paused 1 time", then submits ("Waiting for approval").
6. On the Ads step, the worker asks from My Work. The Creative Lead has no decision buttons. The Growth Lead sees only the Ads request and approves it.
7. The Tracker's "Paused" filter shows the step with its reason as tooltip.
No page scroll, page errors, 5xx or alert dialogs. Two script issues were fixed during the check: a selector using the step title where My Work shows the topic, and the script not waiting for the approval request to finish. The disposable database was dropped and the servers stopped.

The real database was not touched by these checks. Changes in it today come from the owner using the running app: an Edit live link, approvals and ratings, one pending pause request by an executive account, and the `pause_reminders` rule record inserted by the running app's scheduler (additive).

## Published page: live view fixes (Status: COMPLETE; committed locally, not pushed)

- `82125a6` Published page: Edit live link, Drive preview, final asset fallback. Gate in the working tree: typecheck 0 errors, web build clean, web 422/422 (51 files), API 1551/1551 (75 files).
  - The first full API run had one timeout. `phase12b_roles` "GET team directory" took 85 s against its 60 s limit under parallel load; it passed alone (33/33) and in a clean full rerun.

### Step 1 findings
- **Editing a posted live link:** `PATCH /api/work/:id` let the SM Manager and admin change the Post step's `publishedUrl`, with the posting rule. It did not touch `ContentPiece.liveUrl` (which the Tracker and Published page read) and logged only a generic update.
  - In the UI this was the "Live Published URL" field in Work Detail's Edit details. My first Step 1 note missed that field; it is corrected here.
- **Final output:** `handoff.js` reads each finished step's approved version (`approvedOutputOf`) and its links (`outputItems`, each upload, drive or link). The Phase 3 rule (`canSeeStepOutput`): a worker sees their own step's output, plus approved outputs of finished steps before their furthest step.

### What changed
- **Edit live link:** `PUT /api/published/:pieceId/live-link`.
  - SM Manager and admin only. The leads and workers get 403 `FORBIDDEN_ROLE`; the read-only heads get 403 `READ_ONLY_ROLE`.
  - Same rule as posting (https, not a homepage). Updates `ContentPiece.liveUrl` and the Post step's `publishedUrl` together and keeps the posted date.
  - Logs `live_link.changed` on the Post step with the old and new link. The same link again changes nothing; a piece not posted yet is 409.
  - Offered on the Published card (pencil), on Work Detail of a posted Post step (Links and files tab, next to the live URL) and on the Tracker row (next to "Live"). The dialog shows the `toEmbed` preview line.
  - The Edit details field that changed only the step is removed. The generic PATCH still accepts `publishedUrl`, unchanged.
- **Drive preview:** `toEmbed` turns `drive.google.com/file/d/<id>/...` and `drive.google.com/open?id=<id>` into `https://drive.google.com/file/d/<id>/preview` (kind `drive`). Folders, other Drive pages, Docs and look-alike hosts stay links.
  - `https://drive.google.com` is added to `FRAME_SRC_HOSTS` (vercel.json, Vite, helmet; the sync test covers it).
  - Drive frames carry "Plays only if the file is shared with you."
- **Final asset fallback:** when the live link doesn't embed, the card shows the piece's approved final output: Edit for reels, Design for posts, its first Drive file.
  - It is labelled "Final video" or "Final design", upright for reels (9:16) and 4:5 for designs.
  - It follows the Phase 3 output rules: leadership always; a worker only for their own step or a step before their furthest one.
  - "Open original ↗" still points to the live link. Each item now carries `preview: { source: 'live' | 'final', embed, label? }`.

### Tests
- `apps/api/test/published_page.test.js` (now 28):
  - Drive file, open?id, folder and other Drive links, and the preview text;
  - drive.google.com in the frame list;
  - final video and final design, labels and aspect ratios; a Drive folder output gives no preview; a live Drive link embeds directly; the Phase 3 rules for workers;
  - Edit live link: the leads and workers 403, the read-only heads `READ_ONLY_ROLE`; homepage, http and junk 400; both fields updated with the posted date kept and the history logged; admin allowed; the same link changes nothing; not posted 409; unknown 404.
- `apps/web/src/pages/published/__tests__/PublishedPage.test.tsx` (now 31):
  - the fallback card (final video frame, caption, Drive note, Open original to the live link); a link card when there is no final asset;
  - the edit pencil for exactly the SM Manager and admin;
  - the dialog: homepage refused, preview line, save and reload;
  - the Tracker row pencil.

### Browser check
Disposable `marketing_portal_uicheck`: 4 test-only users; posted reels linking to an Instagram reel, a Drive file and a homepage with an approved Drive final video; two homepage pieces to correct. API on :8093, web on :5301 with the frame-src header. SM Manager, Creative Lead and a worker, at 1440 and 390 px: **43 of 43 checks passed**.
- The Instagram reel embeds. The Drive file plays through /preview with its note.
- The homepage piece shows the "Final video" from its Edit step, while "Open original" stays on the live link.
- Edit live link on the card refuses a homepage, shows "YouTube Short detected", saves, and the card then embeds the short.
- The SM Manager sees Edit live link on Work Detail (Links and files) and on the Tracker rows. The Edit details field is gone.
- The Creative Lead and the worker see no edit control. The worker sees the final video of their own Edit step.
- No CSP blocks, page scroll, page errors, 5xx or alert dialogs.

The made-up Drive file ids show Google's own "file does not exist" page inside the frame, as expected. The disposable database was dropped and the servers stopped. The real database is unchanged: 15 users, 57 steps, 16 rows, no `live_link.changed` events, and the 3 homepage links as they were (fix them with Edit live link).

## Published page: live deliverables showcase (Status: COMPLETE; committed locally, not pushed)

Each commit gated in the working tree (typecheck, web build, all tests).

- `8fd86bf` Published page: live deliverables showcase. Gate: typecheck 0 errors, web build clean, API 1543/1543 (75 files), web 411/411 (51 files).
- `6d58030` Published page: Open original on every card. Gate: typecheck 0 errors, web build clean, web 411/411; API code unchanged since the run above.

### Decisions applied
1. Workers get the sidebar item and see only pieces they owned a step on.
2. frame-src allowlist on the web app (vercel.json for production, the Vite dev and preview servers) and in helmet's production policy.
3. Posted date: the piece's `publishedAt`, else its Post step's `postedAt` (the live link likewise: piece `liveUrl`, else the step's `publishedUrl`).
4. No change to existing records.

### Frames in the web app (checked before adding the policy)
One iframe existed: the Review Studio link viewer (`LinkOpenerViewer.tsx`), which frames a link containing `youtube.com/embed` or `figma.com/embed`. There are no `srcDoc`, `<object>` or `<embed>` frames, no frames created in code, and no frames in print views (the report and profile prints use `window.print()` on the page itself; blobs are downloads). Final `frame-src` (`FRAME_SRC_POLICY` in `@mmp/shared`): `'self' https://www.instagram.com https://www.youtube-nocookie.com https://www.facebook.com https://www.linkedin.com https://www.youtube.com https://youtube.com https://m.youtube.com https://www.figma.com https://figma.com`. Before this, the web app sent no CSP, so any site could be framed. Helmet still keeps CSP off on API responses in dev, as before. A test keeps vercel.json, Vite and helmet on the shared list.

### What changed
- **API:** `GET /api/published` (read-only) returns posted pieces newest first. Filters: month (posted date in IST), calendar, type, workflow and search, plus paging (24 per page, at most 60). Each item: id, title, type, workflow and its label, calendar, posted date, live link, embed info, and credits (each finished step and its owner's name only). Malformed filters return 400 `INVALID_FILTER`. Leadership, admin and the SM Manager see every piece; a worker sees only pieces where they owned a step, and no filter widens that. No contact details.
- **Embeds:** `toEmbed(liveUrl)` in `@mmp/shared` gives the official public embed URL:
  - Instagram `/p/`, `/reel/`, `/reels/`, `/tv/`, also under a username;
  - YouTube watch, shorts, embed, live and youtu.be, served from youtube-nocookie;
  - Facebook videos, reels and posts, through the plugin URLs;
  - LinkedIn activity, share and ugcPost ids.
  Everything else is `{ kind: 'link' }`: http, `javascript:`, credentials, ports and look-alike hosts. The page frames only URLs that pass `isTrustedEmbedUrl` (the exact shapes `toEmbed` produces). Frames load when scrolled into view, are sandboxed (scripts, same-origin, popups; plus presentation for video players), have a fixed aspect ratio (9:16 reels and shorts, 4:5 Instagram posts and LinkedIn, 16:9 video, 1:1 Facebook posts) and a title. A frame that has not loaded within 10 seconds becomes the link card.
- **Page:** `/published`, sidebar item "Published" right after Creative Calendar for every role. A filter bar like the Tracker's, with every filter kept in the URL; the month defaults to this month, with "All" for every month. Result count, empty state "Nothing published yet for this month", card grid (1 column on a phone, up to 4 on a wide screen) showing the embed or a link card, title, type and workflow chip, calendar chip, "Posted 16 Nov", credits and "Open original ↗". The title or the expand button opens a larger view with the embed and "Open original ↗" in a new tab. Nothing is sorted, grouped or counted by person.
- **Posting rule:** a site homepage (no path beyond "/") is refused on the web and the API with "Paste the link to the post itself, not the site homepage." (`livePostUrlError`, `isLivePostUrl`). The posting dialog shows "Instagram reel detected" or "Will show as a link" once the link is valid. Records saved earlier are untouched.
- **Limitation:** a page cannot see inside another site's frame. An embed of a private or deleted post can load and show the site's own "not available" page; only a frame that never loads falls back to the link card. That is why every card also links to the original.
- **Real data:** 3 posted pieces, all with a site root as the live link (2 instagram.com, 1 drive.google.com). They show as link cards and were not changed.

### Tests
- New `apps/api/test/published_page.test.js` (21):
  - `toEmbed` for every host and URL form; links for other hosts, http, `javascript:`, data, credentials, ports and look-alikes (`instagram.com.evil.com`, `evil.com/www.instagram.com/...`);
  - `isTrustedEmbedUrl`; the preview text;
  - the frame policy in vercel.json, Vite and helmet;
  - access for all 6 leadership roles and the SM Manager; workers limited to their own pieces, with filters unable to widen it;
  - item shape and credits; the Post step fallback; a late-night IST date counted in the right month; no contact details;
  - every filter and paging; 400s and 401; another route unchanged for workers;
  - the homepage refused on posting and on edit; an old homepage record left as it is and listed as a link card.
- New `apps/web/src/pages/published/__tests__/PublishedPage.test.tsx` (20):
  - lazy, sandboxed, titled frames at the right aspect ratio; the link card; "Open original" on every card;
  - never framing an untrusted URL; no href for `javascript:`; the fallback after the time limit while a loaded frame stays;
  - the larger view and the title opening it;
  - filters read from and written to the URL; search; the empty state;
  - the posting dialog's preview line and homepage refusal;
  - the sidebar item for all 7 roles, right after Creative Calendar.

### Browser check
Disposable `marketing_portal_uicheck` (6 test-only users; 4 posted pieces linking to an Instagram reel, a YouTube Short, a LinkedIn post and an unknown site; one Post step waiting to be posted). API on :8093 and web on :5301 (served with the same frame-src header), proxied only to the disposable database. Creative Lead, SM Manager and a worker, at 1440 and 390 px: **89 of 89 checks passed**.
- The sidebar item; every piece for leadership, and only their own two pieces for the worker; newest first; no contact details.
- The three embeds framed with the official embed URLs, sandboxed and titled, with no CSP blocks; the unknown site as a link card.
- The larger view with "Open original" in a new tab; the calendar filter in the URL, surviving a reload; the empty month.
- Posting dialog: the homepage refused with the message; "Instagram reel detected" and "Will show as a link".
- No page scroll, page errors, 5xx or alert dialogs.

On the live internet the YouTube frame played the video. The made-up Instagram and LinkedIn ids showed those sites' own "not available" pages inside their frames, which is the limitation above. The disposable database was dropped and the servers stopped. The real database is unchanged by this work: 15 users, 57 steps, 16 rows, 3 plans, and the 3 live links as they were. Between Phase 13 and this work its counts rose (57 steps, 108 notifications, 136 activity events). Those are the owner's own actions in the app on 18 November, 22:42–22:55 IST: approving Ads plan rows, whole-plan Request changes, a resubmit, approval.

## Phase 13: Approval routing by calendar and plan row Request changes (Status: COMPLETE; committed locally, not pushed)

Gate in the working tree before the commit: typecheck 0 errors, web build clean, API 1523/1523 (74 files), web 391/391 (50 files).

- `b3ab683` Phase 13: approval routing by calendar; plan row Request changes.

### Routing
- `@mmp/shared`: `decisionCalendarsFor(role)`, `deciderRoleFor(calendar)`, `canDecide(user, calendar, { ownerId })`. Growth Lead: Ads only. Creative Lead: every calendar except Ads. Admin: all. Nobody decides their own work. Missing calendar = SM.
- API (`workItems/deciders.js`, `assertDecidesOn`): approve, request revision (Review Studio, Work Detail, Feedback page), reopen, a reviewer moving Feedback to In Progress, clip review, root-cause classify and plan review all check the work's current calendar. The other lead gets 403 `WRONG_CALENDAR`; other roles keep their old codes.
- Standalone work uses its own calendar (default SM, so the Creative Lead; set to Ads, the Growth Lead) (decision 1).
- Lists: the review queue, feedback threads, the plan approval list and KPI "reviews waiting" show a lead only their calendars; admin, the SM Manager and the read-only heads see all. Queue items carry `calendar`. Fixed on the way: the team overview stored a Mongo query as the person's role (left from the Phase 12b rename).
- Notifications: new and resubmitted versions, clip messages, plan and row submissions, and the 48-hour unclassified-flag alert go to the lead of the calendar only (the alert also to admin, as before). A plan's calendar move moves its rows and steps, so pending decisions follow; both leads and the SM Manager are told.
- Web: Review Studio, Work Detail, Feedback page, plans list and plan grid use `canDecide` with the work's calendar. The other lead sees the grid read-only, with a note naming who reviews it.

### Plan row Request changes
- Row field `changeRequest` (message, suggested values, who, when). `request_changes` needs a message; suggested values (posting date, topic, type and workflow, brief) are optional. They are checked with the grid parser: the date must be in the plan month, and the type and workflow must be a valid pair. Only values that differ from the row are kept. Only submitted rows can be sent back (400 `ROW_NOT_SUBMITTED`).
- `request_changes_all`: one message to every submitted row; approved and draft rows are untouched. `reject` is retired (400) (decision 3).
- SM Manager: `POST /api/calendar-plans/:id/rows/:rowId/apply-suggestion` applies the values through the grid save (same checks), clears the change request and keeps the row "Changes requested" until resubmitted. They can also edit by hand. Resubmit (row, or Submit plan in bulk, decision 2) goes back to the same lead, with one combined notification per Submit plan.
- History: `GET /api/calendar-plans/:id/rows/:rowId/history` (activity events): changes requested (with the values before), suggestion applied, resubmitted (each row, also in bulk), approved.
- Grid: "Request changes on plan" dialog; row panel "Suggest new values" with the current value under each field; SM banner "Changes requested" with "16 Nov 2033 → 18 Nov 2033" lines and Apply suggestion; Row history. An Excel re-upload adds rows only and leaves a change request in place (tested).

### Tests
- New `apps/api/test/phase13_routing.test.js` (24): the shared rule; approve, request revision, reopen, clip review and classify per calendar (right lead allowed, wrong lead 403, admin allowed, self-review blocked, workers and heads refused); queue and threads per lead; submission and 48-hour alert recipients; plan grid permissions; message required; suggestion checks (date outside the month, unreadable date, Poster with a workflow, Static Post with a reel workflow, unknown field); request, Excel re-upload, apply, resubmit, approve and history on an SM plan; a calendar move giving a waiting step to the Growth Lead; whole-plan request on an Ads plan leaving the approved row, `reject` 400, bulk resubmit history and one notification, approval.
- New `apps/web/.../Phase13RequestChanges.test.tsx` (11): suggestions sent (only the changed values), date limited to the month, whole-plan dialog, SM banner with current → suggested and Apply, no Apply for leads, read-only note for the other lead, plans listed per lead.
- Updated to the decided rules: Phase 12b reviewing test (each lead on their own calendar), PG-1 (Creative Lead on Ads is read-only), PG-3 and the workflow journey (`request_changes_all` instead of `reject`), scope R3 (the notification names the lead).

### Browser check
Disposable `marketing_portal_uicheck` (8 test-only users; 4 plans seeded through the grid service and submitted; departments seeded with the app's reference-data seeder), API on :8093 and web on :5301 proxied only to it, at 1440 and 390 px: **67 of 67 checks passed**. SM plan: the Growth Lead has no review controls; the Creative Lead sends the reel back with a new date and workflow; the SM Manager sees the message and "16 → 18" values, applies them, sees the history and resubmits; the Creative Lead sees the history and approves. Ads plan: the Creative Lead has no review controls; the Growth Lead approves one row, then sends the plan back; the SM Manager sees the message (nothing to apply), edits the brief and resubmits with Submit plan; the history shows "on the whole plan" and "with the plan"; the Growth Lead approves. Waiting steps: each lead sees only their calendar's step in Review Studio, has no Approve on the other one, and approves and rates their own. No page scroll on the grid, panel, dialog or Work Detail; no page errors, 5xx or alert dialogs. Disposable DB dropped, servers stopped; real DB unchanged (15 users, 48 steps, 16 rows, 3 plans, 28 versions).


## Phase 12b: Roles (Status: COMPLETE in code; migration NOT run, waiting for confirmation; committed locally, not pushed)

Gate in the working tree before the commit: typecheck 0 errors, web build clean, API 1499/1499 (73 files), web 380/380 (49 files).

- `34b4139` Phase 12b: 7 roles, permission matrix, read-only heads, job-role eligibility, migration script.

### The model
- 7 roles in `@mmp/shared` (`ROLE_KEYS`, `ROLE_LABELS`, `ROLE_PERMISSIONS`): `admin`, `creative_head` (read-only, was the approver), `production_head` (read-only, new), `creative_lead` (approver, was `creative_head`), `growth_lead` (approver, new), `sm_manager`, `executive` (workers, was `team_member`). `team_member` is gone.
- Helpers used by the API and web instead of the reused keys: `isApprover`, `isReadOnlyViewer`, `isWorker`, `canReview`, `canSeeContactDetails`, `canSeeAllReviewText`, `canManageOperationalFields`, `canViewProfileReport`, `effectiveStepsFor`. A guard test fails on any `team_member`, or any `creative_head` / `executive` literal, in app code, the root scripts or shared (the role definitions, seed users and the migration excepted).
- Both leads approve, review, rate, reopen and classify root causes on every calendar (Phase 13 splits them). Admin is a backup reviewer, now including plan rows. Nobody reviews their own work.
- `creative_head`, `production_head`: 403 `READ_ONLY_ROLE` on every write (in `authenticate`), except their own account: `/api/auth/*`, `/api/me*`, notification read markers, chat read/mute markers. They see contact details and review text (revision notes, rating feedback, clip threads); their My Work route goes to the dashboard.
- `executive` (workers): exactly the old `team_member` access, including the 404s.
- `report.configure`, `automation.manage`, `user.*`: admin only. Only admin grants the five leadership roles; public requests: `executive` or `sm_manager`.
- Job roles: Writer, Cinematographer, Graphic Designer, Video Editor, All Rounder, plus "Creative Manager (TL)" and "Social Media Manager"; the rest removed. Eligibility: Writer Script/Content, Cinematographer Shoot, Graphic Designer Design, Video Editor Edit, All Rounder all five creation steps; Post SM Managers only. Preferences can only narrow it (job role ∩ preferences; no preferences = not suggested, as before). Used by autofill, assignment suggestions, plan validation, Excel import and the grid owner lists. Preferences outside the job role: 400 `PREFERENCE_NOT_ELIGIBLE`; a job role change drops the ones the new job role does not allow (and is logged).
- Both leads and admin edit workers' operational fields and view/download the profile report (with admin and the read-only heads).
- Sockets: rooms are `role:<key>`; live review comments go to `role:creative_lead`, `role:growth_lead` and `role:admin`. A role change disconnects the person's sockets (existing save hook); the web app now reloads `/auth/me` before reconnecting, so nav and permissions update without signing out.
- Accounts still on `team_member` get 403 `ROLE_MIGRATION_PENDING` on sign-in, refresh and every request until the migration runs (they cannot sign in in between).
- Wording: "Creative Head" meaning the approver now reads "Creative Lead" in the UI, errors and notifications (Phase 13 can refine per calendar).

### Migration (`apps/api/scripts/migrate-roles.js`)
Dry run by default. `--confirm --db-name=<db>`: local database only, not production or test, API stopped, mongodump to `D:\haca-backups\<timestamp>\` before the first write; refuses to run twice (marker in `migrations`). Maps roles (executive→creative_head, creative_head→creative_lead, team_member→executive) and job roles (Videographer→Cinematographer, Designer→Graphic Designer, Social Specialist→All Rounder or "to be assigned"), keeps only eligible preferences, moves open Post steps (and their plan row's Post owner) to the one active SM Manager (stops if there is not exactly one), remaps access requests, revokes the changed users' sessions.

Dry run on the real `marketing_portal` (18 November 2026), nothing written: 11 users to change, 10 open Post steps to the SM Manager, 3 posted steps unchanged, 0 access requests, no problems. **Not confirmed; waiting for the owner.**

### Tests
- New `apps/api/test/phase12b_roles.test.js`: the shared model and helpers; GET access for every role on dashboard, people, team, reports, review queue, tracker, My Work, chat, access requests; writes; the read-only heads (403 on every write, own account allowed, contact details and review text visible); workers' 404s; self-review blocked for both leads; admin backup; operational fields and preference eligibility; autofill (Post only to SM Managers); `team_member` refused everywhere; public request roles; role change: socket disconnect, new room, `/auth/me`; live comments to the lead rooms only; migration safety, dry-run mapping with no writes, one-SM-Manager stop, apply once and refuse twice; the guard.
- New `apps/web/src/__tests__/Phase12bRoles.test.tsx`: reload after a server disconnect, role tones and labels, quick sign-in order, no actions for the read-only heads, review actions for both leads and admin.
- About 100 older test files moved to the new keys; tests that encoded the old rules (executive hidden from review text and contact details, admin refused on plan rows, Post owned by a worker, job titles) updated to the decided ones. Two fixes unrelated to roles: `plan_fixes` used a posting date that is now in the past; `scope_reset_r4` keeps its 30 s limit.

### Browser check
Disposable `marketing_portal_uicheck` (8 test-only users, one per role plus a second worker, and one unmigrated `team_member` account; throwaway password), API on :8093 and web on :5301 proxied only to it, at 1440 and 390 px: **101 of 101 checks passed**. For each of the 7 roles: sign-in and landing page, nav items shown and hidden, the step waiting for review (approve/rework controls only for both leads and admin; no write controls for the read-only heads; the worker sees "Waiting for approval" with no actions), a worker's email visible to every role but workers, no plan create controls for the read-only heads, no page scroll; the unmigrated account is refused with the "moved to the new roles" message. No page errors, 5xx or alert dialogs. Disposable DB dropped, servers stopped; real DB unchanged (still the old roles, 48 steps, no migration marker).

## Phase 12: Locked workspaces, Drive-link submission, Start rework (Status: COMPLETE; committed locally, not pushed)

Each commit gated in the working tree (typecheck, web build, all tests).

- `b9a98ba` Workflow cards: a submitted step shows "Waiting for approval", not "Changes requested". Gate: typecheck 0 errors, web build clean, API 1427/1427, web 342/342.
- `39bfe5e` Lock workspaces; submit every step with links; Start rework. Gate: typecheck 0 errors, web build clean, API 1466/1466 (72 files), web 373/373 (48 files).

### Decisions applied
1. Status stays `Feedback` for both a submitted step and a sent-back step; the latest version tells them apart (`stepReviewState` in `@mmp/shared`). Every screen says "Waiting for approval" or "Changes requested" accordingly.
2. While locked, the API refuses workspace-only writes with 423 `WORKSPACES_LOCKED`: draft save, clip create, edit, replace, delete and reorder, and submit-clips. Reads, clip review, shoot review and Review Studio stay open.
3. Caption and hashtag fields are removed from the Post workspace too (`PostCaptionFields.tsx` deleted). Captions already saved stay in the database.

### What changed
- **Switch:** `WORKSPACES_LOCKED = true` in `@mmp/shared`, read through `apps/api/src/lib/workspaceLock.js` and `apps/web/src/lib/workspaceLock.ts` (tests can run the workspace code with it off). All workspace code and data are kept.
- **Locked screen:** the 7 workspace routes (`writing-studio`, `write`, `workspace`, `shoot`, `edit`, `design`, `post`) render `WorkspaceLockedPage`: lock illustration, "This workspace is locked for now", and "Submit with a link", which opens the submit dialog on Work Detail (`?submit=1`, owner only). No workspace buttons on My Work or Work Detail. No notification links to a workspace route (now covered by a test).
- **Submit:** `POST /api/work/:id/submit-link` (owner only): one Google Drive or Docs link, or one or more for Design, plus an optional note, using `isDriveLink`; the dialog shows "Make sure the link is shared with HACA reviewers." The version is written first and removed if the step save fails, so a step never waits for review without a version. A saved workspace draft is left unchanged and not attached. One shared `StepSubmitDialog` on My Work and Work Detail.
- **Old transition path:** submitting a review step through `/transition` is refused while locked (409 `USE_SUBMIT_LINK`). When unlocked, its version is created before the step save and rolled back on failure; the swallowed `try/catch` is gone.
- **Shoot:** the clip rule applies only to a version with clips (not a link version, on a step that has clips). A link version is approved with the mandatory 1–5 rating and message, or sent back with a message and root cause. Review Studio shows clip review only for clip versions (`clipReview` on the submission). Handoff passes the Shoot link.
- **Post:** live link only, shared `isLivePostUrl` (https, any host; rejects `http:`, `javascript:`, `data:` and credentials). The caption requirement is removed from the API and caption input is ignored. The live URL is saved on the piece and shown on the Tracker, opening in a new tab.
- **Rework:** all three revision paths (Review Studio and Work Detail, Shoot clip review, Feedback page) end in the same state through `applyChangesRequested`: status `Feedback`, latest version `changes_requested`, one revision counted, the reviewed round decided, no round running. "Start rework" (owner, `Feedback → In Progress`) starts the new round at the click and is refused with 409 while the latest version waits for review. "Resubmit link" closes the round. Resubmitting before Start rework is refused (409 `REWORK_NOT_STARTED`). The double revision count and the duplicate "revision requested" notification on the owner's move are fixed. Start rework notifies nobody.
- **Rework time:** shared `reworkTimeMs` (rounds after a changes-requested decision, same blocked and paused rule as work time). Shown on Work Detail ("Rework time: 2h 10m"), profile work history, project KPI step rows and the profile step CSV. No KPI formula changed.
- **From earlier steps:** Work Detail lists every approved link handed to the step (the Shoot link, every Design link) from the existing handoff, which already applies the Phase 3 visibility rules.
- **Waiting vs changes requested in lists:** `awaitingReview` is set on read, with nothing written, by `apps/api/src/modules/workItems/reviewState.js` for the Tracker, plan grid, calendar, work list, dashboard, team and profile pages, project report and feedback threads; the "waiting for approval" counts use it too. The reviewer's message and notes for a sent-back step come from the records each revision path already writes.

### Existing items (local DB)
48 steps. One open step with a workspace draft (Script, Blocked): it can submit a link and the draft stays. No versions awaiting review; no Shoot steps with clips under review. Two posted Post steps keep their saved captions. No data was changed.

### Tests
- New `apps/api/test/link_submit_locked.test.js` (41): lock refusals; link submission for every step type; invalid links; owner only; version and step saved together; old path refused; drafts kept; Shoot approved directly and sent back; clip rule kept for clip versions; file versions still reviewable; Post live link only and URL rules; Start rework then Resubmit with round times, rework time and revision counts; the same end state from all three revision paths; every workflow (Reel Full, Shoot + Edit, Edit only, With content, Design only, not posted) from start to finish with links and one rework, never stuck; list flags; no workspace links in notifications.
- New `apps/web/src/__tests__/WorkspacesLocked.test.tsx` (21): every workspace route behind the lock and Review Studio not; the locked screen and its button; no workspace buttons on My Work and Work Detail for any step type; the switch brings them back.
- Updated for the new rules: review decision integrity, timing, media and shoot, workflow and workspace journeys, Phase 5d (now "live link only"), tracker month roles, Phase 8 CSV (new Rework time column), web review flows and the Post workspace. Older workspace-flow test files run with the switch off.
- `scope_reset_r4` "Step 3" (approving a whole plan) has its own 30 s limit: it already took 11 s alone at `b9a98ba`, close to the 15 s default, and timed out under full-suite load.

### Browser check
Disposable `marketing_portal_uicheck` (10 test-only users, throwaway password); repo API on :8093 and web on :5301, proxied only to it. Reel Full and Static Post with links only, one rework on Shoot and one on Design, as writer, shooter, editor, copywriter, designer, poster, Creative Head, SM Manager and Executive, at 1440 and 390 px: **81 of 81 checks passed**, with no page errors, 5xx responses or alert dialogs and no page-level horizontal scroll. Disposable DB dropped and both servers stopped afterwards. Real DB unchanged (48 steps; latest step update before the run).

### Notes
- The seeded check rows had no workflow flags, so their label read "Reel · Edit only". Test data only.

## Phase 11: Calendar picker, account menu, Content Flow Tracker (Status: COMPLETE; committed locally, not pushed)

Each commit gated in the working tree (typecheck, web build, all tests).

- `375955d` Create plan, Step 1: the calendar list uses the same neutral cards as Step 2 with the standard calendar dot; the repeated "Creative calendar for …" line is gone.
- `2c85e57` Account menu: no purple; neutral role chip, muted icons, keyboard-only focus ring; Sign out stays red like the side menu.
- `770dc5e` Shared `formatShortDate` ("16 Nov", year only when not the current year, IST) and `formatShortDateTime`. Tracker month filter = the IST month of the publish date (same rule as the reports).
- `e63391a` Tracker flags: Needs owner = an open step with no owner (the old rule read a never-set `assigneeConfirmed` field, so every unstarted step counted; Profile's count uses the same flag). Waiting for approval = a Pending step (the old rule matched Feedback, i.e. changes requested).
- `54dae0d` Tracker redesign (no data rule changes):
  - Rows in three areas: title and chips (workflow, calendar, plan ID, project label, Urgent); the steps in order with connectors (equal-height chips: status, owner, due date, time labels; current step outlined; locked, skipped and "Not needed" muted; scrolls inside the row); publish date, current state line, live status and icon actions with a ⋯ menu (Skip / Restore step). Details expand into Waiting, Work time, Approval wait, Late by, Approval, Posting owner, Turnaround, Remarks. Phone: cards with vertical steps.
  - One filter bar: search, Month (built around today), Calendar, Type, Workflow, Current step, Owner, Status (Overdue, Done late, Blocked, On track, Posted, Needs owner, Waiting for approval, Not approved yet), Urgent only; sort by publish date or next due date; removable chips, Clear all, post count. Filters live in the URL; older links (?needsOwner=true, ?stageStatus=) still work, so the Profile "Needs owner" link now applies.
  - Approved rows by default; rows with no steps only under "Not approved yet". Approval (last creation step's approval date) and Posting owner (Post step owner) filled from existing step data, display only.
  - Fixes: Turnaround "—" or "N days" (it showed "d" because a stored null passed an `!== undefined` check); one date format; no monospace; "Final Date (F)" renamed "Publish date".
- Data notes: Approval and Posting owner were always empty because the API never set those fields. "Production Team" as an owner is the seeded shooter account renamed in the app (a data change, not code).
- Browser check (disposable `marketing_portal_uicheck`, test-only users, throwaway passwords; repo API on :8093 with env overrides, web on :5301): 17/17 at 1440, 1024 and 390 px — approved rows only, one-line pipelines with equal chips, one date format, no monospace, no page scroll at any width, chips and labels, current step, expand details (Turnaround "9 days"), filters combined and kept through a refresh, chips and Clear all, Not approved yet, the Profile link, Waiting for approval, sort by next due, Creative Head view, no page errors. Before and after screenshots taken at desktop and phone width. Disposable DB dropped. The real DB changed during the session only through the owner's own app use (Creative Head approval, rating and step updates, logins); none from the checks.

## Phase 10: Plan fixes, row delete, calendar names and row workflows (Status: COMPLETE; committed locally, not pushed)

Each commit gated in the working tree (typecheck, web build, all tests).

- `f4d720b` Excel upload: a file ExcelJS cannot read (broken zip, or comment links written as absolute paths by openpyxl) returns 400 `UNREADABLE_FILE` "This file couldn't be read. Download a fresh template and copy your rows into it." instead of 500; the original error is logged. Also fixes the older preview endpoint.
- `d2999d8`, `9ab848f` Publish time removed from the plan grid row panel and the Individual Work row form (nothing read it). New rows keep the 18:00 default; edits keep the stored time. No data change.
- `cba1979` Delete a plan row (SM Manager and Admin; others 403): unapproved rows, and approved rows while none of their steps has started (piece and unstarted steps removed, same rule as plan delete). Started work: 409 "This post has started work and can't be deleted.". Owners of removed steps notified once each; activity logged. Delete action on each deletable grid row, phone card and side panel; the confirm names the date and title.
- `b9c444a` Calendar display names: SM Calendar, Sales Calendar, Ads Calendar, Academics & Management Calendar, Other (keys unchanged; stored plan titles unchanged).
- `5161b7b`, `d5b2672` Row workflows:
  - Reel: Full, Shoot + Edit, Edit only. Static Post / Carousel Post: With content, Design only. Other types unchanged. Stored as flags; new `needsContent` has no default, so existing rows are not rewritten (missing = With content). Existing rows keep their flags and show the matching workflow.
  - Grid: Workflow dropdown next to Type; one "Script / Content" group (Script for reels, Content for design rows, also in the progress view); unused steps read "Not needed" with no inputs. Row panel: Workflow replaces the Needs script / Needs shoot checkboxes; changing Type resets it to the default. Read-only after approval.
  - Approval creates only the workflow's steps; deadlines counted back with the existing offsets. Autofill and the save suggestion skip unused steps.
  - Edit only needs a source video link (app upload or https drive.google.com / docs.google.com), checked on save, upload and submission.
  - Excel: optional Workflow (dropdown: Full, Shoot + Edit, Edit only, With content, Design only; blank = default) and Source Video Link columns; invalid pairs are row errors; "Script Owner" on a design row sets the Content owner (old Content Owner column still read); How to fill updated; older templates still upload.
  - "From the plan" on a step with no earlier step: the row's brief, plus the source video for Edit only (worked out on read). Workflow labels on Work Detail, Tracker and the Project KPI page.
- Browser check (disposable `marketing_portal_uicheck`, test-only users and throwaway passwords; repo API on :8093 with process env overrides, web on :5301): 20/20 — all five workflows in the grid, Script / Content and "Not needed", Add row workflow choices and reset, phone width with no page scroll, renamed calendars, approval, Work Detail label and "From the plan" with the Drive link, Tracker and Project KPI labels, read-only after approval, no page errors or 5xx. Disposable DB dropped afterwards; real DB counts and latest update times unchanged.

## Phase 9: Reset the local database and seed test users (Status: COMPLETE; committed locally, not pushed)

Three commits, each gated in the working tree: 9a `b556708`, 9b `5945fc0`, and this entry.

- Backups (outside the repo): `D:\haca-backups\2026-11-09_085137\` (Step 1) and `D:\haca-backups\2026-11-09_092010_pre-reset\` (just before the reset). Each has `mongodump\marketing_portal` (all 33 collections; counts checked) and `uploads\` (23 files, 179 MB). Restore: `mongorestore --uri=mongodb://127.0.0.1:27017 --drop <backup>\mongodump`.
- 9a, code:
  - `apps/api/scripts/reset-and-seed.js` rewritten: dry run by default; `--confirm` needs `--db-name` equal to the database in `MONGODB_URI`; refuses `NODE_ENV=production`, any non-local host and test or disposable databases. Keeps departments, automationrules, settings, counters, the admin (`ADMIN_SEED_EMAIL`) and its sessions; empties every other collection; deletes the files in `apps/api/uploads`; clears stale BullMQ jobs keeping the 4 reminder schedules; recreates Team Chat; seeds the 12 users from `SEED_PASSWORD_*` in `.env` (refuses if any is missing). Options `--uploads-dir`, `--skip-queues` (used by tests).
  - Startup `ensureBaselineUsers` now only creates the admin when missing (from `ADMIN_SEED_PASSWORD`); it no longer rewrites users or resets passwords on every start.
  - The 12 users' details (no passwords) are in `src/modules/people/seedUsers.js`.
  - Every hard-coded password removed from source and docs (`baselineUsers.js`, `reset-and-seed.js`, `DB_WIPE_PLAN.md`, `PROGRESS.md`). They remain in older git history.
  - Dev quick sign-in groups the accounts by role (Admin, Creative Head, SM Manager, Executive, Team members); the component is behind `import.meta.env.DEV`, so it is left out of production builds.
- 9b: the password guard test no longer contains a password literal.
- Profiles: no app code reads the `profiles` collection (the model was removed earlier; tests use a mock), so all 8 profiles were deleted. The old `priorities` records (High, Medium, Low) were deleted too.
- Reset run (confirmed), deleted: users 62 (12 old demo accounts, 49 test accounts on chat.com including 7 test admins, 1 suspended gmail.com SM manager), sessions 257, notifications 1141, activityevents 293, channelmembers 57, submissions 51, workitems 45, contentpieces 34, assignment_overrides 28, ratings 20, mediaitems 19, submissioncomments 14, mediamessages 12, feedbackentries 9, profiles 8, calendarplans 7, chatmessages 6, reportdefinitions 4, priorities 3, channels 2, blockers 2, accessrequests 1, sharegrants 1; 23 upload files. Redis was not running, so no queue jobs to clear.
- Kept: departments 7, automationrules 6, settings 1, the admin and its 74 sessions.
- Created: the 12 users (roles, job roles, departments and work preferences as in CONTEXT.md section 5) and Team Chat with all 13 members.
- Checks: each of the 12 users and the admin signs in through the dev quick sign-in and lands on the right page (team members on /my-work, others on /dashboard); quick sign-in shows all 13 grouped by role; the production build contains no quick sign-in, no demo emails and no encoded account list (test against `dist`). These sign-ins added 13 sessions.
- Final counts: users 13, departments 7, automationrules 6, settings 1, channels 1, channelmembers 13, sessions 87 (admin 75, users 12); every other collection 0.
- Tests: the script refuses without `--confirm` (dry run changes nothing), against a non-local URI, a test database or a mismatched `--db-name`, and when a seed password is missing; a confirmed run on a scratch database keeps config and the admin and seeds the 12 users; startup creates only a missing admin and never rewrites users; no password in the seed or startup source; quick sign-in grouping and its absence from the production build.

## Phase 8: Worker and Creative Head profile KPIs (Status: COMPLETE; committed locally, not pushed)

Five commits, each gated in the working tree (typecheck, web build, all tests): 8a `83f0988`, 8b `8b96687`, 8c `39e14b4`, 8d `7d76e9a`, and this entry.

- 8a, shared helpers in `@mmp/shared`: the profile period (this month, last 3 months, custom; IST days; steps belong by due date) and the previous period; `reviewStats` (changes-requested rate, rework); `workerOnTime` also returns the late rate and done-late count; `reviewerStats` (approvals vs changes requested, average wait from submission to decision) and `reviewQueueAge`.
- 8b, API:
  - `GET /api/team/:id/kpis`, read only, same access as the profile. One person's own figures: assigned, completed, in progress, open overdue, blocked; on-time (Late: earlier step excluded, with the delayed note); late rate and done-late count; changes requested; rework; first-pass (Post excluded); average rating (one per step, 3 minimum); elapsed work time total and by step type (history marked partial); the same person's last-period figures; charts (monthly trend by finish date, ratings, root causes, step types, calendars).
  - Creative Head section (admin, executive, the Creative Head on their own profile): reviews, approvals, changes requested, average approval wait, "Oldest item in the team review queue", plan approvals, charts (reviews per week, ratings given, root causes used). Counts submission decisions only; "N earlier approvals have no review record and are not counted." when such approvals exist.
  - `GET /api/team/:id/report`: the same plus the step list; admin, creative_head and executive only (others 403; a team member on someone else's profile 404). Neither returns contact details.
  - Fixes: header average rating and the Ratings tab use one rating per step (step-type averages only from 3); Performance counts completed steps by finish date and first-pass without Post (no data is "No data", not 100%); the placeholder revisionFlags block is removed; the Changes Log stays admin and creative_head only and returns the actor's email to admin only.
- 8c, web: Overview period picker and 12 KPI cards (each with what it is based on, and "Last period: …" as plain text: no colour, arrows or better/worse wording); Performance charts; a Reviews tab on Creative Head profiles (and Work/Performance when they own steps); "Download report" for admin, creative_head and executive: a print layout (`/team/:id/report`) for PDF and two CSVs (figures, steps) built from the same rows as the cards.
- 8d: the print layout shows one chart per row (they overlapped two to a row); "1 revision round".
- Decisions applied: A (period by due date; monthly trend by finish date), B (submission decisions only, with the legacy note), C (last period kept, neutral). Changes Log admin and creative_head only; queue label as requested.
- Tests updated for the approved rules: older rating fixtures rated one step several times; each rated version now has its own step (one rating per step). The 8-week load-trend fixture no longer falls into last week when the suite runs in the first half hour of a Monday (it failed once at 00:09 IST on 9 Nov).
- Browser test, 41 of 41, on a disposable database (dropped afterwards), desktop and 390 px phone width: worker profile cards, period picker, Performance charts; Creative Head Reviews tab with cards, legacy note and charts; CSV (every card value in the CSV, no contact details) and PDF (figures, charts, steps, review section; charts do not overlap) downloads; each role: admin, creative_head (own Reviews, download), executive (no contact details on screen or in the report, read only), sm_manager (KPIs, no download, report refused, no Reviews tab on a Creative Head), team_member (own profile with the transparency banner, no download, others not found); phone layouts fit the width with stacked cards; no page errors or 5xx.
- Clean-worktree gate: a fresh worktree of HEAD, `npm ci`, no `.env` and no secrets on the command line or in the environment; removed afterwards.
- Real database: no writes; read-only survey and checks only. Since the Phase 7 close-out the only change is one Creative Head login through the dev app at 18:00 UTC on 8 Nov (Chrome on Windows).

## Phase 7 close-out: reminders and priority (Status: COMPLETE; committed locally, not pushed)

One commit, gated in the working tree (typecheck, web build, all tests).

- Overdue notice (`overdue_escalation`):
  - Uses the shared IST calendar-day rule: a step is overdue from the day after its due date. Locked steps ("Waiting: earlier step late") are skipped.
  - The owner is notified once when the step becomes overdue, and one SM manager (the step's department's, else any active one) once the same day. Each notice is sent once per due date (a moved due date can make it due again).
  - The 4-hour escalation, the creative-head escalation path and the repeat notices are removed. Notification types: `overdue_owner`, `overdue_manager`.
- Revision flag:
  - A step is flagged when it reaches round 4 (three change requests), on the review decision and by the scheduled check; the 48-hour unclassified alert to creative heads and admins is kept.
  - The comparison with the worker's own average is removed (the "baseline" figures are gone from the Feedback and Issues pages too).
  - The Dashboard lists flags by project and step (owner name on the row only), sorted by project, never grouped, counted or sorted by person.
- Priority:
  - Only Normal and Urgent are accepted: the API schemas, Edit details, plan grid row panel, plan rows and the Excel upload (which reports "Priority must be Normal or Urgent").
  - Default Normal on every creation path, including direct work items (which defaulted to Medium).
  - Existing Low, Medium and High records are left unchanged in the database and shown as Normal (they were shown as-is, and High counted as Urgent). The database models still accept those stored values, so old records keep saving; the forms send a priority only when it is changed.
  - My Work (within each group) and Work Items sort Urgent first, then by due date.
- Tests updated for the approved rules: the overdue test fixture is now overdue by a day, not 6 hours; the overdue test checks `managerNotified` and `overdue_manager`; tests that sent High or Medium through the API now send Urgent or Normal.
- Real database: no writes and no migration; the only access was the read-only snapshot comparison.

## Phase 7: Reports, overdue and KPI (Status: COMPLETE; committed locally, not pushed)

Eight commits, each gated in the working tree (typecheck, web build, all tests): 7a `71f6a57`, 7b `745fcbd`, 7c `4afd138`, 7d `c49212f`, 7e `20885c6`, 7f `3a07bf3`, 7g `f3ac77a`, and this entry.

- 7a, shared rules in `@mmp/shared` (used by the API and web):
  - Dates compare by calendar day in Asia/Kolkata (`istDateKey`, `istDayDiff`, `istWeekKey`); `overdueDays` now uses them, so results no longer depend on the server or browser timezone.
  - `stepTimeLabels`: Overdue (unlocked, unfinished, today IST past the due date), Waiting: earlier step late (locked and past due; a locked step is never Overdue), Done N days late / Done on time (first submission, else a Post step's posting; 11:59 PM IST is on time), Late: earlier step (unlocked after its own due date, kept after it is finished), Blocked N days (active blocker).
  - `workerOnTime` leaves out "Late: earlier step" steps from count and total and reports "N steps delayed by earlier steps".
  - `projectDelivery` and `projectTimeLabel`: Overdue and Completed late, by publish date; a non-postable design is handed over when its Design step is approved.
  - KPIs: `stepElapsedWork` (submitted rounds minus blocked and paused time; older steps from history, marked partial), `ratingAverage` (3-rating minimum, else "Collecting baseline"), first-pass helpers (review steps only, Post excluded).
- 7b, retired report jobs:
  - weekly_report and month_end_report log "retired" and do nothing; they are no longer default rules; their records stay untouched.
  - The worker removes their repeat schedules from the BullMQ queue at startup and registers only the 4 reminder rules.
  - Startup never deletes or edits rule records: it only inserts missing defaults (it also used to bump `updatedAt` on every start).
- 7c, live reports API: `GET /api/reports/{overview,overdue,production,quality,projects}` and `GET /api/reports/projects/:id`.
  - Filters: month by publish date (IST; everything, including the step lists, follows it), calendar, step type.
  - Team-level only: owner names appear on list rows, sorted by due date; nothing is grouped, counted or sorted by person.
  - One rating per step, on the latest approved submission. A posted Post step without a posting time uses its piece's published time.
  - Older steps' times are read from the activity log and submissions (`workItems/history.js`), read only.
  - Team members get 403 on reports and 404 on a Project KPI page; the executive reads them.
- 7d, Reports page: the 5 reports with Recharts charts, CSV per table (built from the same columns as the screen), a print layout (`/reports/print`) for Save as PDF, and the read-only Project KPI page. No automation, scheduling, HTML preview or placeholder figures. The nav item is "Reports".
- 7e, removed: report definitions, generation, scheduled reports, HTML export, the old report aliases and the automation API (`/api/automation` list, toggle, run). Their routes return 404. `reports/service.js` and the automation controller, service and routes are deleted. Startup no longer upserts report definitions; the 4 records stay untouched.
- 7f, labels across the app: Work Items (Overdue / Done late / Blocked filter), My Work, Work Detail (owner and leadership only), Tracker (step labels, project label, Done late filter) and the profile Work tab.
- 7g, profiles: header Overdue counts open steps labelled Overdue; on-time rate by the new rule with the delayed note ("No data" instead of 100% when nothing is judged); Overview open overdue and blocked counts; Performance on-time card. Workers see only their own profile.
- Decisions applied: A (everything follows the publish-date month), B (retired jobs; schedules removed; rule records never deleted; report definitions untouched), C (automation API removed), D (locked steps never Overdue; "Waiting: earlier step late"; worker on-time excludes "Late: earlier step"; project figures unchanged).
- Routine decisions: Blocked N days uses the earliest active blocker record (an active record counts even if the step's status is not Blocked, per "has an active blocker"); the project on-time KPI counts every finished step and shows the delayed count beside it; first-pass also counts a step as not first-pass if any submission was sent back; Work Detail labels are hidden from other participants; dashboard (`/api/dashboard`) unchanged.
- Tests updated for the approved rules: tests of the removed routes now check the 404s or the live reports; the automation runner tests call the runner directly; the rule-list tests no longer expect the retired rules.
- Gate note: one 7d gate run failed only because the machine slept mid-run (a test step crossed its 15 s timeout and the 1-hour test tokens expired); it was re-run clean on the committed state (295 web, 1354 API) before 7e. One 7f run collided with a second run I had started by mistake on the same test database; the re-run alone passed.
- Browser test, 49 of 49, on a disposable database (dropped afterwards), at desktop and phone width (390 px):
  - All 5 reports with their charts drawn; Overview delivered 2 (one post, one handover); the locked Post step is not in the overdue list; the delayed Shoot step shows "Late: earlier step"; Quality average from one rating per step; root cause chart.
  - CSV download whose rows match the on-screen table exactly; print layout with fixed-size charts and every table, saved as PDF.
  - Project KPI page from the Projects report: four KPI cards, the delayed note, step rows with owner names and hours.
  - Tracker labels, project label and Done late filter; profile on-time with "1 step delayed by earlier steps", own Overview counts and Work-tab labels; a worker cannot open someone else's profile.
  - Team member: Reports and Project KPI page show not found (API 403 and 404). Executive reads reports with nothing to edit or generate.
  - Phone: every report and the Project KPI page fit the width, tables become row cards, charts draw at the phone width.
  - No page errors or 5xx.
- Clean-worktree gate: a fresh worktree of HEAD, `npm ci`, no `.env` and no secrets on the command line or in the environment; removed afterwards.
- Real database (`marketing_portal`): no writes from this phase (the Step 1 survey was read only). Against the Phase 6 snapshot it shows the user's own dev-app activity on 8 Nov: 7 logins (SM manager, admin, creative head), 8 report generations through the old routes still loaded in the running dev server, one work-item update ("Sample reels - Post"), and a plan calendar move at 15:18 UTC that touched 17 work items and sent 16 notifications. All of it happened before this phase's browser fixture was built, through the dev server, which this work never used.

## Phase 6: Small fixes (Status: COMPLETE; committed locally, not pushed)

Eight commits, each gated in the working tree (typecheck, web build, all tests): 6a `3d544e5`, 6b `dd87c5f`, 6c `2cbec11`, 6d `ea23f19`, 6e `b6e9096`, 6f `47dc987`, 6g `3cd4726`, and this entry.

- 6a, tests and repo:
  - The flaky TeamMemberRouteBoundaries test: "other roles still get the page" for `/reports` and `/workload` timed out at the default 1s while the lazy page modules compiled on first render. The test now loads those modules once up front and waits up to 5s.
  - The API tests set test-only JWT secrets in `apps/api/vitest.config.js`, so a fresh checkout with no `.env` passes. Real env values are never overridden.
  - `.gitignore` anchors the uploads rule to `/uploads/` and `/apps/api/uploads/`.
- 6b, blockers:
  - One path for blocking: a move to Blocked (from any screen) creates a Blocker record with the status it was in (`statusBefore`) and opens a blocked interval; leaving Blocked resolves the record.
  - Resolving returns the step to its status before the blocker (an explicit resume status is still honoured) and closes the interval.
  - The step owner, sm_manager and admin can resolve: "Resolve Blocker" on My Work and "Resolve blocker" on Work Detail; both resolve the record. The Issues page resume select defaults to the previous status.
- 6c, reopening:
  - "Reopen step" on Work Detail for creative_head and admin, on finished review steps only, never on their own step. Refused once the deliverable is posted, or a non-postable design is handed over (409 `DELIVERABLE_DELIVERED`).
  - On reopen, every unfinished later step is paused (`pausedBy`): it keeps its status, start time and rounds, is locked, and a started step gets a `paused` interval that work time subtracts like a blocked one. A step awaiting review is paused too; review decisions on it are refused (409 `STEP_PAUSED`) until it resumes.
  - A paused step resumes at its exact previous status when every earlier step that paused it is approved again. Owners are notified on pause (`step_paused`) and resume (`step_resumed`).
- 6d, outputs:
  - `GET /api/content-pieces/:id` with Phase 3 access (the same 404 to a team member not on the piece), each visible finished step with its latest approved output. Review Studio's Outputs tab reads it.
  - Work Detail's output section shows the step's approved output, not the latest submission. A participant's read-only Shoot view is headed "Approved footage".
- 6e, plans and publishing:
  - A plan can be deleted until any of its steps starts (left Not Started, has a start time, or has a submission). Deleting removes its unstarted steps and rows; after that, 409 `PLAN_HAS_STARTED_WORK`. Existing orphaned records are untouched. Delete Plan shows only while nothing has started.
  - Marking a Post step posted validates the content piece first: an invalid piece is a 400 `CONTENT_PIECE_INVALID` with nothing changed. It was a 500 after the step had already been saved as Published.
- 6f, screens and messages:
  - An executive opening My Work by URL is redirected to /dashboard.
  - The error fallback no longer mentions "diagnostics".
  - Attachment-only chat messages notify members ("<name> sent an attachment"). The notification needed text and failed silently; chat notification failures are now logged.
  - An unknown role in an admin role change is a 400 `INVALID_ROLE`, not a 500.
  - Performance tab work time read `netWorkTimeMs`, which the shared calculator does not return, so it was always 0. It now uses `submittedWorkTimeMs` in `@mmp/shared` (submitted rounds only), which the team digest uses too.
- 6g: test counts and outdated statuses in CONTEXT.md, WORKSPACES.md and this file.
- Routine decisions made: the owner gets `resolve_blocker`; the Issues page defaults to "previous status"; blocking by transition now creates a record; `createBlocker` opens an interval; `canReopen` is computed by the API; `approvedOutput` is an output field under the viewer rules; the content-piece GET returns the piece directly; plan delete returns 409 and removes only steps still unstarted at delete time; chat notification text for attachments and shared items.
- Tests updated for the approved rules: the actions test (owner now gets `resolve_blocker`), the review-integrity test (later steps keep their status but pause), the old reopen test, and the plan-delete test (an approved row with no started steps is now deletable).
- Browser test, 40 of 40, on a disposable database (`marketing_portal_uicheck`, dropped afterwards):
  - Blockers: the owner blocks, a record is created remembering In Progress, Resolve Blocker on My Work returns the step to In Progress and the record to Resolved with the interval closed. On Work Detail the creative head sees no resolve button, a non-participant gets 404, and the SM manager resolves.
  - Reopening: SM manager and step owner see no Reopen step; the creative head reopens; later steps pause, keeping status and start time, with the paused notice and a notification; after resubmission and approval they resume exactly, with the notice gone and a resume notification. Admin sees Reopen step. A posted deliverable shows no button and the API refuses with 409.
  - Plans: a plan with a started step shows no Delete Plan and the API refuses with 409, leaving it intact; a plan with nothing started is deleted from the UI with its row and steps.
  - No page errors or 5xx.
- Clean-worktree gate: a fresh worktree of HEAD, `npm ci`, no `.env` and no secrets on the command line or in the environment; the API tests ran on the vitest config's test-only secrets. (Phase 5's clean gate needed secrets passed on the command line because the tests then read them only from `.env`; 6a removed that need.) The worktree was removed afterwards.
- Real database (`marketing_portal`) unchanged against the Phase 6 snapshot: same collection counts and the same latest work-item update. The fixtures only read demo users from it.

## Phase 5: Asset handoff and Drive links (Status: COMPLETE; committed locally, not pushed)

Four commits, each gated in the working tree: 5a `a90692d`, 5b `ca01bd7`, 5c `23630eb`, 5d (this commit). Uploads stay local for testing; production storage comes in the deployment phase.

- Why: the poster saw no final assets, because Post read its own empty `deliverableUrl`. Post also never received the caption, which it read from a field that does not exist. Edit saw only the Shoot step's first clip, Design got no approved copy, and a multi-slide design kept only slide 1.
- 5a, saved output URLs:
  - One shared rule in `@mmp/shared` (`isDriveLink`, `isAppUploadPath`, `isAllowedOutputUrl`). A clip or submission URL must be a file uploaded through the app or an https link on drive.google.com or docs.google.com.
  - The API also checks that an uploaded file exists (`modules/uploads/outputUrls.js`). This covers submission files, fileUrl, linkUrl and drafts, clip create and replace (thumbnails: uploads only), and work-item deliverableUrl.
  - Only new values are checked: records saved before Phase 5 are untouched and may be re-sent.
  - `POST /api/submissions` keeps every design slide, and no longer copies local paths into linkUrl.
- 5b, handoff:
  - The work-item detail carries `handoff`: for each finished earlier step, its latest approved output, with Phase 3's fallback for legacy steps with no version marked approved. That is its files and links, Script or Content text, caption, hashtags and shot list, and a Shoot step's approved clips.
  - Phase 3 rules filter it, and existing external URLs come through as plain links.
  - A finished non-postable Design step shows `handover` to sm_manager, creative_head and admin. Its approval notifies active SM managers (`step_handover_ready`), once per approval, after the approval is saved.
  - 5b also required a caption on postable Script and Content steps; 5d replaced that (below).
- 5c, web:
  - Post lists the approved final cut or every design file, with Download or Open in Drive. The poster's own deliverableUrl is saved only if they attach one.
  - Edit's Footage shows every approved clip. Design shows Content's approved copy.
  - Drive link inputs (`components/DriveLinkInput.tsx`, using the shared rule and "Make sure the link is shared with HACA reviewers.") are on Script (alongside the document), Shoot (per clip), Edit (final cut) and Design (per file).
  - Drive clips show "Open in Drive" instead of playing.
  - Review Studio keeps the document in view when there is document text and lists links beside it. A links-only version opens in the link viewer, which lists every link. Uploads still preview and take pins; links take general comments.
  - Work Detail shows "Approved files for handover".
- 5d, caption and hashtags move to the Post step:
  - The Writing Studio no longer has a caption box. Script and Content submit the document, a Drive link, or both, with no caption.
  - Post has caption (required to post) and hashtags (optional) fields, with the Instagram (2,200) and LinkedIn (3,000) counters and Copy buttons (`components/PostCaptionFields.tsx`).
  - They are saved on the Post step (`postCaption`, `postHashtags`) only through the posted transition. Only the Post owner, sm_manager or admin may set them, so sm_manager and admin can now mark a Post step posted. Elsewhere they are refused with `CAPTION_NOT_ALLOWED`.
  - The API limits caption and hashtags together to 3,000 characters, LinkedIn's limit (`POST_CAPTION_MAX` in `@mmp/shared`). Over Instagram's 2,200 is a warning only.
  - After posting they show read-only. Captions saved on scripts earlier are untouched and never shown in Post. Design receives the approved copy only.
- Decisions applied: non-postable design handover on Design Work Detail plus SM notification; existing non-conforming URLs untouched; Content to Design handoff; Script is the document or a Drive link; caption and hashtags written on Post; Drive clips open in Drive; PDFs keep downloading.
- External clip URLs checked before the Drive-only rule. All 14 were demo data: 3 from Google's public sample-video bucket and 11 on cdn.example.com, none with an uploader.
- Tests updated for the new rules: placeholder hosts in fixtures became Drive links, journey fixtures save a caption for postable Script and Content steps, and the old Post and Review Studio fixtures use handed-over assets and an uploaded video.
- Browser test, 30 of 30, on a disposable database, after 5d:
  - Reel: the Writing Studio has no caption box. Script is a Drive link through the Writing Studio, with a non-Drive link refused. Shoot as an uploaded clip, with an external clip refused. Edit footage shows the approved clip. The Edit cut is uploaded. Post downloads the cut and starts with an empty caption box. Mark as posted stays disabled until the poster writes a caption. Caption and hashtags are saved on the Post step and show read-only after posting.
  - Static Post: Design gets the copy and no caption. A Drive slide is added in the UI plus an upload. Review Studio previews the upload and lists the Drive slide. Post gets both files.
  - Poster: the Drive-link design is approved, one SM notification is sent, and the handover panel shows for SM and not for executive.
  - Non-participant 404; no page errors or 5xx.
- Known, not fixed:
  - Review Studio has no inline PDF viewer (decision 6).
  - Clips and designs that are Drive links have no thumbnails.
  - The Work Detail "Worker Output Link" still shows the latest submitted link, not the approved one.
  - A disposable fixture with an invalid content piece made publishing return 500 after the step was saved. It was test data only, but publishing updates the piece after the step, so a bad piece fails the request.

## Phase 4: Uploads and sockets (Status: COMPLETE; committed locally, not pushed)

Four commits, each gated in the working tree: 4a `208f884`, 4b `69f290b`, 4d `74598d1`, 4e (this commit). Local `/uploads` stays public for development and testing; production file access will use signed URLs in the deployment phase.

- 4a, upload safety:
  - The general upload route accepts video, image and PDF only, matched on extension and type. Avatars accept images only. Files are stored under a random name with the server's extension (`modules/uploads/fileTypes.js`).
  - `/uploads` is served with `Content-Security-Policy: sandbox` and `nosniff`. Anything that is not an image or video downloads, including PDFs: "Open Full PDF" in the Design workspace now downloads.
  - Chat uploads need a valid channel id and membership before any file is written. Message attachments are built from the file on disk, and a share card sent by the client is ignored.
  - Chat links are http(s) or site paths only, in the API and the web (`lib/safeUrl.ts`). Report HTML is escaped, and the Reports preview frame is sandboxed.
- 4b, login tokens:
  - Tokens live only in the httpOnly cookies. Login and refresh no longer return them in the body.
  - The web stores no token and sends no Authorization header. Old copies in storage are cleared at start and at logout.
  - REST, uploads and the socket renew an expired access cookie once and retry once.
- 4d, sockets:
  - The handshake reads the cookie or an auth field, never the URL. It looks the user up, refuses suspended users, and takes the role from the database.
  - A user's sockets close on logout, suspension, forced logout, revoked sessions and any role or status change; the web reconnects once.
  - Leaving or removal takes a member's sockets out of the channel room. Read receipts and typing need membership, and executives cannot type.
  - No socket payload carries email, phone or WhatsApp (`lib/socketHub.js`).
- 4e, reports and metadata:
  - `POST /api/uploads/metadata` no longer attaches files to a submission.
  - Report work-item filters are limited to `departmentId` and `status`. Earlier, `format`, `report` and `month` reached the query and emptied reports, so the web's month filter returned nothing.
  - Weekly report blockers are limited to the report's own work items.
  - `/api/reports/individual` and `/individual/:userId` are removed.
  - Report emails go only to registered emails of active users; the automation default `creative_head@hacaforge.com` is dropped.
  - Deleting a clip deletes its local video and thumbnail file. Replaced clips and old versions keep theirs.
- Team performance digest: team-level totals only, for every role. Each figure and its source:
  - Active contributors: count of active team members and SM managers.
  - Steps in scope and steps completed: counts. Completed means Approved or Published, the same rule as `isFinished` in `workItems/access.js`.
  - On-time rate: shared `calculateIndividualWorkMeasures().isLate`, only for finished steps with a due date and a recorded submit or post time. Post time stands in for submit time.
  - Average work time: shared work time over submitted rounds only, so a live round never counts.
  - Average approval wait: shared approval wait, only where a decision was recorded.
  - Revision rounds recorded: sum of each step's stored `revisions` count.
  - Team and per-step-type rating: one rating per finished step, the rating on its latest approved submission (`approvedOutputOf`). No average below 3 ratings, the same rule as worker ratings.
  - Revisions per piece and workload: "Not available yet".
  - Removed: the per-person table and three hard-coded summary figures ("92%", "1.2 revisions per piece", "96%").
  - Every figure says how many steps it is based on.
- Browser test, all 5 roles on a disposable database, 49 of 49 checks. Covered:
  - Cookie login, with no token in storage after login, refresh and reload.
  - Sockets with no token in the URL.
  - Video upload and playback, including range requests.
  - PDF download, avatar upload and display, .html and .svg refused.
  - Chat attachment, media card and its video, live chat.
  - A stored `javascript:` link that does not render as a link.
  - A suspended user cut off from live chat at once.
  - Executive with no composer and no uploads.
  - Sandboxed Reports preview, team-only digest, logout.
  - No page errors and no 5xx.
- Known, not fixed:
  - Attachment-only chat messages create no notification, because the empty text fails validation.
  - The weekly report's own on-time rate still uses `updatedAt`.
  - Clip and submission URLs are not checked when a clip or submission is saved; chat now drops unsafe ones when shared.
  - A revoked or force-logged-out device can still reconnect until its 15-minute access token expires, the same as REST, because access tokens carry no session id.
  - `.gitignore` line `uploads/` also matches `apps/api/src/modules/uploads/`, so new files there need `git add -f`.
  - The month filter on reports is ignored, as it is not a work-item field; which date it should filter on is open.

## Phase 3.5: Landing the uncommitted work (Status: COMPLETE; committed locally, not pushed)

- Why: 138 uncommitted files sat under every phase. They caused conflicts, hid a leak in Phase 3, and made working-tree and clean-worktree test counts differ by 100 API and 114 web tests.
- Landed as 14 commits, each gated alone in a clean worktree except this notes commit: 422cd76, 0962ddf, af960a2, eb2b102, fe5062a, 3edfc8b, 092fc78, 8620857, 699c07c, 52587e7, aa52f41, 174d7a8, 3acb0eb, then this file.
- Sentry removal (group 1): `apps/api/src/config/sentry.js` and `apps/web/src/lib/sentry.ts` are deleted, with their imports and `SENTRY_DSN` / `VITE_SENTRY_DSN`. Two `SENTRY_DSN` keys are removed from `render.yaml`. No Sentry package was installed, and the web helper only wrote to the console, so no error reporting was lost. `ErrorBoundary` still catches render errors, shows its fallback and logs to the console; `components/__tests__/ErrorBoundary.test.tsx` (4) was added because nothing covered it. The fallback text still says "error diagnostics have logged the details", which now means the browser console.
- Split across groups by hunk: `packages/shared/src/index.ts`, `apps/web/src/App.tsx`, `apps/web/.env.example`, `apps/web/src/components/ErrorBoundary.tsx`.
- Moved between groups, with approval: the `ErrorBoundary` Sentry lines to group 1, and `CalendarTabs.test.tsx` from group 6 to group 7.
- Flaky test: `TeamMemberRouteBoundaries` failed 2 tests in the group 7 full web run and passed 8 of 8 when rerun alone. It passed in every other run. The cause is not proven; it looks timing-related under load.
- Smoke test after group 13, on a clean worktree and a disposable database: team_member (step owner and non-participant), sm_manager, executive, creative_head and admin. No page errors, broken screens or 5xx responses. No contact details or private notes reached the wrong role. Real database counts and last work-item update time unchanged.
- Incident: the disk filled during this phase and MongoDB aborted, because it could not write its diagnostic file. A private copy of the data was recovered and validated first, then the service was restarted by the owner. `marketing_portal` validated clean with counts unchanged; no repair was run. The npm cache and pnpm store were cleared to free space.
- Phase 3 close-out, reported and not fixed:
  - My Work has no "Resolve Blocker" button. A step owner has no working screen for it, only the API. Owner blocker resolution is planned for a later phase.
  - Work Detail's "Resolve blocker" shows only to a creative_head or admin who does not own the step. From the code, the creative_head gets a 403. It moves the step to In Progress but leaves the blocker record Active.
- Other known issues, not fixed: the web calls `GET /api/content-pieces/:id`, which has no route, so Review Studio's Outputs tab stays empty. An executive opening My Work by URL gets a 403 on the data but sees "All caught up". Demo passwords remain in `baselineUsers.js`, and in git history for `LoginPage.tsx`.
- Next phase, not started: `/uploads` protection investigation.

## Phase 3: Access boundaries (Status: COMPLETE; committed locally, not pushed)

- Root cause: most routes checked a role permission but not whether the person was on that deliverable. Any team member could read any work item, read revision notes through `/submissions/:id`, and resolve any blocker. Executives could write editor locks and clip seen marks, and received contact details.
- One access check in `workItems/access.js`. Someone not on the deliverable gets the same 404 body as a missing or invalid ID. A participant who may see the step but not do the action gets 403. Invalid-ID behaviour for other roles is unchanged.
- `router.param` runs after `authenticate`, so an unauthenticated request stays 401, and before route permission checks. It is set on each router, and explicit middleware is used where `:id` means different things on one router. A route inventory test covers every `:id` route, the `/api/work-items` aliases, and submission, clip, rating, comment and blocker IDs.
- Participants see pipeline status for every step. They see outputs only for their own step and approved earlier steps (`workItems/viewerRules.js`). Later outputs, unapproved versions, rejected clips and earlier-step review threads stay hidden.
- Revision notes, rating feedback and clip threads: step owner, admin, creative_head and sm_manager only. Executives are excluded.
- Contact details: `middleware/redactContact.js` removes email, phone and WhatsApp from every REST response for team_member and executive, at any depth, except their own record.
- `/transition` checks ownership before the same-status and invalid-move returns.
- Blockers: the list is scoped to deliverables a team member is on; leadership visibility is unchanged. Resolve and notify: step owner, sm_manager or admin. Behaviour change: creative_head cannot resolve or notify on a step they do not own, and neither can a dependency owner who is not the step owner.
- Editor locks: step owner or admin. Creative head and SM manager opening the Writing Studio get a 403 that the page already handles.
- Screens: decision controls, the comment box and the three viewer comment entry points are hidden from sm_manager and executive. Clip threads are hidden from executive and read-only participants. Ping and Resolve appear only for people allowed to use them.
- Isolation found a real leak: at HEAD, steps can be Mongoose documents and the filter copied their internals, including a later step's output. Fixed in the filter, with a test.
- Tests: `apps/api/test/access_boundaries.test.js` (66), `apps/web/src/pages/feedback/__tests__/ReviewAccessControls.test.tsx` (13). Older tests updated where they relied on removed behaviour. `IssuesExecutiveReadOnly.test.tsx` was also updated, but it belongs to an earlier uncommitted phase and is not in this commit.
- Checked in a browser on a disposable database: team_member (step owner, earlier-step and later-step participant, non-participant), sm_manager, executive, creative_head and admin. The read-only Shoot screen works for an allowed participant, showing the approved clip only, with no rejected clip or thread. Plan, tracker, team, calendar and dashboard screens work after redaction. Real writes: creative_head approval, sm_manager resolve, admin ping. Real database counts and last work-item update time unchanged.
- Not changed, for the next phase: Socket.IO `comment:new` sends the author's email to the step owner and head and admin rooms (`submissions/service.js`). Chat socket events and chat shared assets, reports, and public `/uploads` are not reviewed.
- Existing bug found, not changed: the web calls `GET /api/content-pieces/:id`, which has no route. Both callers handle the 404, so the Outputs tab in Review Studio stays empty.
- Next phase, not started: `/uploads` protection investigation.

## Approval integrity close-out (Status: COMPLETE; committed locally, not pushed)

- Rating, tags and note clear after a stale refresh and whenever the review item changes, in Review Studio and Shoot review.
- Shoot send-back now returns the step to In Progress, like a normal revision. The version closes and no rating is created. The send-back note goes to the owner's notification only; My Work shows a generic message for it.
- Round times: `workItems/rounds.js` keeps each round's submit time, on both submit paths. A round already submitted keeps its time and the next submission starts a new round.
- Fixed: `/transition` wrote the "changes requested" decision on the new round instead of the reviewed one.
- An owner cannot take a review step out of Pending or Feedback while its latest version awaits review: 409, on `/transition` and `POST /api/blockers`, with no revision counted. No real step or screen relied on this. `submit-clips` is exempt because it is the submission. Steps that do not require review are unaffected.
- My Work now uses the latest version's state: a resubmitted step shows as under review, and a sent-back step shows Rework with Resubmit. Blocked and help actions are hidden while under review, here and on Work Detail.
- Fixed: Resubmit in My Work from Feedback sent a same-status request that saved nothing. It now moves to Pending.
- Checked in a browser on a disposable database: Feedback page, owner resubmit, withdrawal blocked, Work Detail Shoot button, Shoot send-back and resubmission, reopening, and admin, sm_manager and executive review screens. Real database counts and last work-item update time unchanged.
- Found, not changed: Review Studio shows Approve and Request Revision to sm_manager and executive (the API returns 403), and the review queue returns contact emails to executives. Carried into Phase 3. There is no reopen button on any screen; reopening is API only. A superseded clip can still be approved, which has no effect on the step.
- Next: Phase 3 access boundaries investigation. KPI work not started.

## Approval integrity (Status: COMPLETE; committed locally, not pushed)

- Root cause: the approval rules were not in one place. Resubmitting did not retire older versions, the queue listed every submitted version, and each decision path checked different things.
- One shared check in `submissions/reviewDecision.js`, run before any write on approve, request revision, shoot review and Feedback "Revision Required": the version must be the latest real one and `submitted`, sent after the step's last decision, on a step in Pending or Feedback. creative_head and admin decide; nobody decides on their own work.
- Shoot approval needs every required clip approved on every route, with at least one clip. A clip replaced by a newer one no longer counts. Clip-level review is unchanged.
- Partial writes: MongoDB runs standalone, so there are no transactions. Everything is checked first, one atomic update claims the submission so only one decision can win, and a failed required write undoes the claim and anything written after it. Events and notifications run after the step is saved and cannot fail the decision. A process crash between writes is not covered.
- Feedback route: approval returns 409 and the option is gone from the page. `/transition` cannot approve a review step, with or without a submission. The Shoot exception and "Done and forward" are removed.
- Live caller found: My Work sent Shoot owners to `toStatus: 'Approved'`. No real step used it. My Work and Work Detail now send Shoot owners to the Shoot workspace.
- Fixed: `/transition` created Shoot and Edit submissions with `kind: 'media'`, which is not an allowed value, and the error was swallowed, so those steps got no submission. It now uses `video`.
- Reopening: creative_head and admin only, through `/transition`, never on their own work. Ratings stay. The old version cannot be decided again; a new submission and decision are needed.
- Downstream steps on reopen: nothing happens to them. They stay unlocked with their status unchanged, so a Post step can still go ahead. `reconcileContentPieceStageLocks` only ever unlocks. Left as is.
- Queue GET is read-only, and lists only the latest real version on a step awaiting review. Existing records were not changed, so the 7 stale real entries are hidden, not repaired.
- Review Studio shows a clear message on a 409 and refreshes the queue. Work Detail shows a message instead of approving a review step with no submission.
- Tests: `apps/api/test/review_decision_integrity.test.js` (152), `apps/web/src/pages/feedback/__tests__/ReviewDecisionFlows.test.tsx` (10). 27 older tests were updated because they relied on removed behaviour.
- Checked in a browser on a disposable database: approval, request revision, stale version, already decided, shoot approval with clips, shoot send back, no-submission message, My Work Shoot button. Real database counts and last work-item update time unchanged.
- Not checked in a browser: reopening, the Feedback page and the Work Detail Shoot button; API or unit tests cover them. Other roles' screens beyond creative_head and one team_member.
- Known limits: the star rating stays selected after a stale version refreshes, so a reviewer must re-check it. A resubmit from Feedback can overwrite that round's submit time; to review in the KPI phase. An owner can still pull back their own Pending or Feedback step to In Progress through `/transition`, which counts as a revision.
- `docs/PROGRESS.md` is not part of the commit, because it holds notes from other uncommitted phases.
- Next phases, not started: GET access, project KPIs.

## PATCH /api/work/:id access fix (Status: COMPLETE; committed in 9c4748d)

- Root cause: the route only checked `work.update.own`, which does not look at ownership, and `updateWorkItem` applied changes without checking the user. A team member who did not own an item could change its title, owner, deadline, priority and skip state.
- New guard `assertCanPatchWorkItem` runs before validation, so a blocked user learns nothing from validation errors. Ownership comes from the stored step. Requests are fully allowed or fully rejected. It covers `/api/work/:id` and `/api/work-items/:id`.
- admin, sm_manager: every field. executive: 403, unchanged.
- Step owner in any other role: `deliverableUrl` only, and 403 once the step is Approved or Published. An empty body stays allowed, because the deliverable flow can send one when no link was given.
- team_member owning another step of the same content piece: 403. Any other team_member: 404, with the same response for a non-participant item, a missing item and an invalid id.
- creative_head not owning the step: 403.
- A PATCH with a deadline now sets `deadline`, `dueDate` and `dueDateSource: 'manual'` together. A PATCH without one leaves all three alone.
- `dueDateSource` was added to the WorkItem schema (default null), because the field did not exist there and writes to it were dropped. Side effect: `plan.service.js` and `contentPiece.service.js`, which already set it on steps, now save it too. No data was changed or migrated.
- An empty PATCH is a true no-op: 200, nothing saved, no update event.
- Tests: `apps/api/test/work_patch_access.test.js` (230, each case on both paths). The original attack, rerun on the test database, now gets 404 and changes nothing.
- `dueDateSource` readers: plan grid and row panel read it from `ContentPiece.stagePlan`, a separate field. Nothing reads the WorkItem field, so saving it changes no behaviour today.
- Worker flow checked in a browser on the Design step, disposable database: with a link and with an uploaded file only, submission and link saved, step in Feedback (shown as Waiting for approval), and in the review queue. With neither, the form shows an error and sends nothing. Shoot and Edit screens were not run, and no screen sent an empty PATCH.
- Review of `/api/work/:id/transition`, not changed: it has an ownership check, but a same-status request returns the item with 200 and an invalid transition returns 400 before the check runs. A non-owner team_member gets 403, not 404.
- Next phases, not started: approval integrity, GET access, project KPIs.

## Calendar: status colours and individual work badge (Status: COMPLETE; committed in Phase 3.5)

- Month entries are coloured by status tone, with the status also in words for screen readers. Week, List, Custom and the preview use the shared status labels. A key under the calendar explains the colours and the badge.
- Individual badge: on work from an individual plan, or not part of any plan. `GET /api/work/calendar` now sends `isIndividual`. The word shows at 1536px and wider; narrower month cells show the icon only.
- Publish and Needed by dates now take the status of the piece's final step (a change: before, they showed Approved or Planned from the plan row). A row with no steps stays Approved or Planned.
- Fixed: `isOverdue` was never sent to the calendar (`.lean()` drops the virtual), so the overdue marker never showed. Week, List and Custom now show the exact days.
- Fixed: Publish entries have no priority, which the preview's code could not handle. "Open Workplace" now opens the final step, and is hidden when there is none. List view no longer prints "undefinedh".
- Checked read-only at 1600, 1024 and 360 on real November 2026 data: no overflow, no clipped day lists, badge visible at each width, Publish preview opens with no page errors. Admin only. On screen: Approved, In progress, Not started, Posted and Locked. Waiting, Changes requested and Blocked are not in the data, and no overdue entry is in November.
- Not changed: most pieces show two Publish entries on the same day (the publish date and the Post step).

## Login page: quick sign in for local development (Status: COMPLETE; committed in Phase 3.5)

- One-click buttons for Admin and the 12 demo accounts, shown only on the Vite dev server (`DevQuickLogin.tsx`, `LoginPage.tsx`).
- Accounts live in `apps/web/.env.local` (ignored by git), as base64 JSON in `VITE_QUICK_LOGINS`. Base64 is not encryption. No passwords are in source or in this file.
- Production build scan: 0 passwords and 0 demo emails in `dist`. The panel code itself is in the bundle but has no accounts and renders nothing.
- All 13 passwords matched their stored hashes (read-only compare). In the browser, Admin signed in for real and reached /dashboard; the other 12 buttons sent the right account, with the request stopped before it reached the API.

## Plan grid: Publish Time column removed (Status: COMPLETE; committed in Phase 3.5)

- Removed from the grid columns, with its cell code. Paste from Excel and the template never used this column.
- Kept: the Publish time field in the row side panel, and the saved value. From reading the API code (not run for this change): rows saved without a time get 18:00, and the import still accepts a publish time header.

## Work Detail workflow redesign (Status: COMPLETE; committed in Phase 3.5)

- Replaces the staggered look described below: cards sit in one aligned row with equal heights, joined by straight status-coloured arrows. Dashed arrows mean not reached or needs attention. Phones stack the cards with down arrows.
- Each card has a status-tinted head (step number and status), the step name, the worker row (photo, name, job role), then times, then deadline, days late and revisions.
- Photo comes from the shared `Avatar`: initials when there is no photo, a placeholder when unassigned. `GET /api/work/:id` now returns the owner's `avatarUrl`.
- On real data only 2 of 63 users have a photo and neither owns a work item, so real cards show initials today. A photo was confirmed loading on a card by changing the API response inside the test browser tab only.
- Checked read-only at 1536, 1024, 768 and 360 on three real items: no page overflow, arrows touch both cards and sit centred. Waiting, Changes requested, Blocked and Locked were not seen on real data.

## Work Detail workflow diagram (Status: COMPLETE; committed in Phase 3.5)

- `PipelineStepper.tsx` is now a workflow diagram: Start and End labels, status-coloured cards, curved connectors with ports, a summary strip, and a colour key. Phones stack the cards with straight lines.
- Lines are coloured by hand-off: done (solid green), active (solid blue), attention (dashed red), idle (dashed grey).
- Each card shows owner, deadline with days late, started, submitted or resubmitted, approved or posted, and revisions. The Post step has no submitted row. The summary shows overall started, finished and final deadline.
- `getWorkItemById` fills blank step times in the response from the activity log and submissions. Saved records are not changed, and saved times win. On real data before this change, 18 started steps had no start time, 12 had no submit time, and 13 finished steps had no finish time; all of these can be filled from that history.
- A time that truly has no record shows a dash on the card and "Not recorded" in the summary.
- Tests: `PipelineStepper.test.tsx` (8), `work_detail_step_times.test.js` (3).
- Checked read-only in a browser at 1536, 1024, 768 and 360 on two real items: no page overflow, lines end on their ports (0px off), cards in a row are equal height on wide screens. The Published colour key entry was added after this check and is covered by a unit test only. Waiting, Changes requested and Blocked colours are covered by unit tests or not seen on real data.

## Overdue days and Work Items table (Status: COMPLETE; committed in Phase 3.5)

- `overdueDays` and `formatOverdue` in `@mmp/shared` count whole calendar days, the same way as "Late by". `components/OverdueChip.tsx` shows "Overdue by 8 days", "Overdue by 1 day" or "Overdue today".
- Used on Work Items (table and grid), Dashboard, My Work, Work Detail, Team Directory, Team Workload and the Calendar item preview; the Calendar month dot's tooltip shows it too. The Tracker keeps its "Late by" column. Summary cards still show a count.
- `.status-chip` now has default padding at zero specificity, so existing padding classes still win. The Plan Grid row column was widened to fit.
- Work Items table: title on its own line with type and stage chips beneath; date with the overdue chip beneath; dates read "29 Oct 2026"; even cell spacing.
- Tests: `components/__tests__/OverdueChip.test.tsx` (4).

## Header and calendar filters (Status: COMPLETE; committed in Phase 3.5)

- **Header Team Chat:** new `components/HeaderChatAvatars.tsx`: 32px faces, one 6px overlap, 2px ring, "+N" chip for the rest of the team. Faces are recent DM partners, then group creators, then Team Chat members (photos first), never yourself. Hidden below 1024px. The Search chevron is also hidden below 1024px, where it overflowed its segment.
- **Calendar selector:** the chips became one labelled `ui-select` dropdown (colour dot for the chosen calendar); the "Viewing" text was removed.
- **Calendar Month tab layout:** row 1 is navigation or date range with the view tabs opposite; row 2 is the filters at full width.
- **Custom dates:** a fourth view, Custom, with From/To date pickers (default today + 30 days). It uses the existing `start`/`end` on `/api/work/calendar`, inclusive in local time, and shows the agenda. An end before the start shows an error and loads nothing. The range is not kept in the URL, so a reload returns to the Month view.
- **Departments:** "WhatsApp" came from the fixed `DEPARTMENTS` list in `@mmp/shared`, seeded into the DB by `seedReferenceData`; it has 0 people and 0 work items.
  - New `GET /api/departments?inUse=true`: departments with an active person or a work item. Without the flag, every department is still listed.
  - Calendar and Dashboard filters use it; the Dashboard's hardcoded fallback was removed, and a stale `departmentId` in the URL is cleared.
  - Team Workload chips show departments with members only (the "7 creative departments" copy was removed). Access Requests filters by departments named in its requests. Team Directory already used real members.
  - Every one of these filters is hidden when it has nothing to list.
  - Not changed: the sign-up and Access Requests assignment forms still use the fixed list; `seedReferenceData` still seeds all 7; no department records were deleted.
- **Tests:** `pages/calendar/__tests__/CalendarFilters.test.tsx` (6), `apps/api/test/departments_in_use.test.js` (2).
Note: on 5 Nov the machine had about 1.8 GB of free commit memory, and plain `npm test --workspace=@mmp/web` crashed a Vitest worker ("Zone Allocation failed – process out of memory", with about 78 MB of heap in use). The same suite passes with `npx vitest run --maxWorkers=2`. No test failed.

## Excel-style plan grid PG-4: Simpler full-screen grid (Status: COMPLETE; committed in Phase 3.5)

Baseline: 859 (API 674, web 185). Web-only change; no API, role or workflow rules changed.

**1. Full screen**
- New route `/calendar/plan-grid?calendar=&month=&plan=`, rendered with `Layout focusMode`: the header is unchanged, the sidebar is hidden, and content uses the full width.
- The Calendar tabs and panels are not rendered. One "Back to plans" button returns to `/calendar?tab=plans`.
- Calendar, month and plan are kept in the URL, so a reload keeps the place.
- Team members get the not-found page (RoleBoundary), and the API still returns 404.
- Older `?tab=plans&grid=1…` links redirect to the new route.

**2. Default planning view** (`plan-grid/columns.ts`)
- Columns (Publish Time since removed): Posting Date, Topic, Type, Brief, Publish Time, Script/Shoot/Edit/Posting Owner and Deadline, Content Link, Remarks.
- Posting Date, Topic and Type are frozen.
- Deadlines are native date pickers with "Set by you" for edited ones. A new row shows "Auto" until it is saved.
- Step owners use the Add Row rule: people with that step in their work preferences.

**3. Content/Design**
- No longer grid columns. They are shown, with owner and deadline, in the row panel's Steps & Deadlines section for design rows.
- Data, autofill, template/upload support and the API are unchanged.
- A row missing a step owner or deadline shows a ⚠ "Needs attention" marker (screen-reader text lists what is missing), and the panel shows a "Needs attention" chip with the list.

**4. Progress**
- The 10 Excel workflow columns (status, done date, approval, published, turnaround) are behind one "Show progress" toggle (`aria-pressed`).
- The toggle appears only once the plan has approved rows (before that every status is blank). It is not shown on phones.
- The per-group hide controls were removed.

**5. Dates**: Posting Date and every editable deadline use `<input type="date">` (keyboard accessible, no dependency).
- A picked date saves after 0.7 s or on blur.
- A single Excel-style value pasted into a date cell ("2 Nov, 2026", "16/11/2026", or month-resolved "05/11/2031") is read with the grid month.
- Read-only dates show as "2 Nov 2026".

**6. Row entry, one rule set**
- New `pages/calendar/planRowSteps.ts` holds the Add Row form's step logic: steps and offsets, auto deadlines, posting-date change, type/reel change, autofill merge, owner/deadline overrides and validation. `PlansTab`'s Add Row form now uses it.
- "Add row" opens the row panel with every Add Row field, Steps & Deadlines from the same helpers, owner suggestions from the same `POST …/autofill` endpoint, and the same checks before saving (required fields, past/after-publish/order, work preference, source video).
- Saving still goes through the grid API (validatePlanAndRows, same offsets).
- Typing in the grid, row panel edits and "Paste from Excel" (now its own dialog) all still work. Multi-row paste onto Posting Date/Topic/Type and other Excel-aligned cells still works too.
- Bug fixed: `calculateDueDateString` subtracted days in local time and read the result back in UTC, so in IST every Add Row deadline came out one day early until the autofill reply arrived. A posting-date change never refreshed it. It is now computed in UTC.

**7. Repeated actions** (inventory, then removals; no capability lost)

| Action | Removed | Kept (single entry point) |
|---|---|---|
| Add individual work | Plans tab header button | Calendar page header (SM/Admin only; it was shown to the Creative Head, whose plan creation the API refuses) |
| Open plan grid | Selected-plan "Open in grid"/"Review in grid"; wizard "Monthly Content Plan" option | Plans tab header: "Open plan grid" (SM/Admin) / "Review in plan grid" (CH) / "View plan grid" (Exec); opens on the selected monthly plan. The Feedback-page link to the grid stays (a different page). |
| Download Template | Plans tab header | Grid toolbar |
| Upload | (old modal was already unreachable; kept in code) | Grid toolbar |
| Submit for review | Selected monthly plan "Submit/Resubmit"; monthly row "Resubmit" | Grid toolbar (whole plan); row panel "Submit row"/"Resubmit row" (single row) |
| Approval actions | Monthly plans: PlansTab "Review Mode" (Approve All/Selected/Request Changes); Feedback page Approve buttons and row checkboxes/notes | Grid (Approve selected, Approve whole plan, row panel Approve/Request changes) |
| Add/Edit/Delete row (monthly) | Selected-plan "Add Row", row Edit/Rework/Delete, clickable step chips | Grid: Add row, cells, row panel (edit, delete) |

- Individual plans are not in the grid, so their Add Row, Submit and Creative Head review stay in the plan detail and on the Feedback page. They are their only entry points.

**8. Reliability**: browser check on a disposable stack (Vite :5298 → API :8091 → `marketing_portal_uicheck`, departments seeded; stopped and dropped afterwards).
- **SM, Reel through Add row:** suggested owners came back, and auto deadlines were Script 12 Apr, Shoot 15, Edit 18, Post 20. A manual Edit deadline was saved.
- **SM, Static Post typed in the grid:** the date was picked; Script/Shoot/Edit showed N/A; a Posting owner change and a manual Script deadline in the grid both autosaved. In the row panel, Content/Design steps were shown and a Design owner was set.
- **SM, paste and submit:** Paste from Excel (`28/04/2027`, `Carousal` → Carousel Post) was saved. After a reload the URL and rows were kept. Submit worked.
- **Creative Head:** approved the reel and returned the post with a note.
- **SM again:** the approved row was locked (0 inputs). Show progress listed the 10 progress columns. The feedback showed in the panel, and "Resubmit row" worked.
- **Admin:** edits but has no review actions.
- **Executive:** read-only, with only Back and Show progress; writes get 403.
- **Team member:** not-found page, and the API returns 404.
- At 1440/768/360 for SM, CH, admin and executive: sidebar hidden, Calendar tabs gone, header kept, page overflow 0, and no unlabelled fields, unnamed buttons, small targets or page errors. The only contrast flag is the disabled "Approve selected (0)", which is exempt.
- Fixed during the check:
  - Compact row status dots had no size, so they were invisible at 768px.
  - Plan list and detail periods were shown in local time: an IST viewer saw "4/1/2027 – 5/1/2027" for April. They are now shown as stored dates.

**Tests**
- Web: `PlanGrid.test.tsx` was rewritten (21). It covers default columns and the hidden Progress view, deadline maths and manual override, date picking, typing and paste into date cells, design owners in the panel with Needs attention, Add Row parity (same endpoint, steps and checks), Paste from Excel and multi-row paste, locked approved rows, and single-row submit.
- `CalendarTabs.test.tsx`: three tests were rewritten for single entry points. An individual-plan fixture proves its Add Row form and review stay.
- `PlanGridRoles.test.tsx`: phone and accessibility tests were updated for date pickers. The approval-tab tests now cover monthly (grid link only) and individual (review kept).

## Excel-style plan grid PG-3: Review, roles, mobile (Status: COMPLETE; committed in Phase 3.5)

Baseline: 841 (API 668, web 173). The 21:39–21:41 demo-account plan changes were left untouched.

**Approval restriction**
- `reviewPlan` (approve_all, approve_selected, request_changes, reject) now allows `creative_head` only; admin gets `403 FORBIDDEN_APPROVAL`.
- Admin keeps every other permission: plan create/edit, grid editing, submit, and step approvals in `transition.service` (unchanged).
- What depended on admin approval:
  1. The old plan detail "Review Mode" in `PlansTab` (`isCreativeHead` counted admin). It now shows for the Creative Head only.
  2. Feedback > "Plans waiting for approval" (`PlansApprovalTab`) showed Approve/Request Changes to everyone. It now shows them to the Creative Head only; others see "Only the Creative Head can approve or return plan rows." and a "View in plan grid" link.
  3. No API or web test depended on admin approving plan rows.

**Team member**: all `/api/calendar-plans/grid*` routes return 404, in the same body shape as the `/team` isolation 404; this was 403 in PG-1. Other roles are unchanged.

**Creative Head review in the grid**
- Paths in: Plans & Approval → "Review in plan grid"; selected monthly plan → "Review in grid"; Feedback → Plans waiting for approval → "Review in plan grid". The last uses a deep link: `/calendar?tab=plans&grid=1&gridCalendar=…&gridMonth=…&gridPlan=…`.
- The grid opens filtered to "Only rows waiting for review (n)", which can be switched off. There are no editing controls: cells are plain text, and the API still returns 403 for planning writes.
- Actions:
  - Select rows → "Approve selected" (`approve_selected`).
  - Row panel → "Approve row", or "Request changes" with a required note (`request_changes`).
  - "Approve whole plan" (`approve_all`, after a confirm dialog). VERIFY: it is enabled only when every row that is not yet approved is submitted, because the existing `approve_all` rule approves every row, drafts included.
- Review Feedback stays visible in the row panel.

**Executive**
- "View plan grid": a read-only note, plain-text cells, no Template, Upload, Paste, Submit, Review or Delete, and a row panel without Save or Delete.
- Grid data carries names only.
- Every direct write returns 403: grid rows, upload, review, submit, PATCH/DELETE/POST rows.

**Mobile and tablet**
- Below 1024px the frozen columns are narrower (100+116+170+132 px), so other columns scroll into view at 768px; row status shows as a dot with a screen-reader label.
- Below 640px the grid becomes row cards. Each card shows date, type, topic, status, owners and visible problems, with an "Edit row", "Review row" or "View row" button. The row panel then also edits Posting date, Topic, Type, the step owners and Remarks.
- "Add row" opens the panel for a new row. Submit stays in the toolbar. Paste is desktop/tablet only, with a note saying so.

**Accessibility**
- The table is named by calendar and month. Each row header reads "Row n: topic". Cells are named "Column, row n, topic". The Turnaround header includes its explanation.
- Failed cells have `aria-invalid` and a visible "⚠ message" under the cell, linked with `aria-describedby`.
- Row panels, the preview dialog and the new confirm dialogs (whole-plan approval, delete row; delete no longer uses `window.confirm`) all use `useDialogFocus`.
- Errors from actions taken inside the panel now show in the panel with `role="alert"`; before, they were hidden behind the drawer.

**Tests**
- API: `plan_grid_pg3.test.js` (6) covers:
  - the full flow (paste → submit → approve one row → return one with a note → approved row locked, returned row editable with feedback);
  - admin refused for all 4 review actions;
  - admin's other permissions;
  - the Creative Head blocked from planning edits;
  - executive read-only and 403 on 7 write routes;
  - team member 404 on 3 grid routes.
- Web: `PlanGridRoles.test.tsx` (12) covers Creative Head review, executive read-only, phone add/edit, accessible names and cell errors, and the admin and Creative Head views of the approval tab.
- Changed tests:
  - `plan_grid_pg1.test.js`: team member 403 → 404.
  - `PlanGrid.test.tsx`: the viewer test now expects plain text instead of disabled inputs.

**Browser check**
- Ran on the disposable stack: Vite :5299 → API :8090 → `marketing_portal_uicheck`, with 7 departments seeded there so approval could create steps. The stack was stopped and the DB dropped afterwards.
- SM pasted 2 rows (preview: `05/03/2027` → 5 Mar 2027, `Poster` → Static Post), saved and submitted. The Creative Head approved one and returned one. As SM, the approved row was locked and the returned row showed the feedback.
- Executive saw no actions and got 403 on writes; admin got 403 on review; the team member got 404 and saw no grid entry.
- 1440/768/360 for SM, Creative Head, executive and admin: page overflow 0; no unlabeled fields, unnamed buttons or small targets.
- Contrast flags:
  - "Approve selected (0)" is a disabled button, which is exempt.
  - "Approved" at 768 was screen-reader text measured against the status dot. Fixed by moving the label outside the dot.

## Excel-style plan grid PG-2: SM grid (Status: COMPLETE; committed in Phase 3.5)

Baseline: 816 (API 655, web 161).

**Data**
- `PLAN-2027-01-001` was repaired: the period end went from 2026-12-31 to 2027-01-31 23:59:59.999Z, and a re-check found 0 bad plans.
- Later, at 21:39–21:41 IST, the activity log shows "Test SM Manager" working in the app:
  - created `PLAN-2027-02-001`;
  - deleted `PLAN-2027-01-001` and `PLAN-2026-11-002`;
  - added and submitted a row.
- These were not script changes and were left as they are.
- Business timezone: Asia/Kolkata, as approved.

**Decisions applied**
1. Content Owner and Design Owner are optional columns placed after Script Owner and Edit Owner. They show N/A on rows without those steps. The 18 Excel columns are unchanged (`PLAN_GRID_COLUMNS`); the screen uses `PLAN_GRID_DISPLAY_COLUMNS`.
2. Reels default to Script + Shoot. The flags live in the row panel. A Script or Shoot owner on a variant without that step is a cell error ("This reel has no Script step…"); a Content or Design owner on a reel is flagged too.
3. Types: typed or pasted `Poster` → Static Post and `Carousal` → Carousel Post. The Type list offers all 15 documented types and sends `typeExact`, so the print Poster type stays selectable.
4. Slash dates:
   - An unambiguous DD/MM date is accepted.
   - Otherwise the date is accepted only when exactly one reading falls in the grid month (`resolvedByMonth`); anything else stays a cell error.
   - Paste and upload show a preview with the resolved date ("5 Jan 2027, from “05/01/2027”, read using the grid month") before saving.
5. Status mapping:
   - Approval and Done Date sources as proposed in PG-1.
   - Approval wording now matches the app: Pending = Waiting for approval, Feedback = Changes requested.
   - Locked steps show "Locked".
   - Turnaround is unchanged and has a header tooltip ("Days from row approval to publishing…").
6. Template and upload:
   - The template has the 18 columns plus Content Owner and Design Owner, with grey read-only headers, a Type list and a "How to fill" sheet. `?layout=legacy` still returns the older 23-column file.
   - New `POST /api/calendar-plans/grid/upload` (dry run first) matches owners by exact name. Older files are detected and still work: owner emails are resolved to people, and the old deadlines become step deadlines.
   - The older `/preview` endpoint also accepts exact names, with the same ambiguity error.
7. Paste speed: `buildAutofillContext()` loads members, open hours and 90-day revisions in 3 queries per request. The rules are unchanged, and earlier rows of the same paste still count in row order. A test checks it gives the same output as the per-row version. A 12-row paste loads members once.

**Bug fixed on the way**: the upload CSV sniff ("a comma in the first 100 bytes") also matched `.xlsx` zip bytes, so real Excel files were read as CSV and came back empty. Zip files are now detected first; this affected the older upload too.

**UI** (`pages/calendar/plan-grid/`: `PlanGrid.tsx`, `PlanGridPreviewDialog.tsx`, `PlanGridRowPanel.tsx`, `types.ts`)
- Plans tab: "Open plan grid" replaces "New Plan" and "Upload & Preview". "Add individual work" and "Download Template" stay. A selected monthly plan has "Open in grid". In the wizard, "Monthly Content Plan" now opens the grid.
- Grid:
  - Calendar and month pickers; a plan selector when a month has several plans (nothing merged; editing waits for a choice).
  - Two-row header with the 7 groups; every group except Plan can be collapsed, and collapsing hides columns without removing them.
  - Row column, Posting Date, Topic and Type are frozen. The grid scrolls inside its own box.
- Editing:
  - Text cells save on blur or Enter; Type and owner selects save on change. Owners are sent by id, which separates two people with the same name. "Auto-assign" returns the step to autofill, and suggested owners show an "Auto" chip.
  - Enter / Shift+Enter / ↑ / ↓ move between rows. ← / → move between cells at the text edges. Esc reverts.
- Paste: multi-row Excel paste from any cell (header row detected or not) goes through a dry-run preview, then save. Rows that fail stay in the grid unsaved, with the bad cells marked (`aria-invalid` plus a described error) and listed in a "rows need fixing" bar.
- Row panel: brief, publish time, priority, content link, reel steps, source video, step deadlines (auto or set by you, with "Use auto"), program/event, reference link, review feedback, row status, and delete.
- Submit for review uses the existing endpoint and is blocked while unsaved rows remain.

**Tests**
- API: `test/plan_grid_pg2.test.js` (13). `plan_grid_pg1.test.js` was updated: the ambiguous-date row now uses `03/04/2031`, and a month-resolved row and resolved-type checks were added.
- Web: `plan-grid/__tests__/PlanGrid.test.tsx` (12).
- Changed tests:
  - `step_deadlines_plan_form.test.js`: the 23-column test now requests `?layout=legacy`.
  - `CalendarTabs.test.tsx`: the SM and executive tests use the new entry point.

**Browser check** (SM, 1440/768/360, writes blocked, only dry-run validation allowed):
- No page overflow; grid and preview at 360 are 0 px wider than the page.
- No contrast failures, small targets, purple, unlabeled fields or unnamed buttons.
- 20 columns; the row panel traps focus.
- The paste preview resolved `05/01/2027` → 5 Jan 2027 and `Poster` → Static Post, and flagged "Nobody Here".
- December shows the plan selector.

## Excel-style plan grid PG-1: Data and API (Status: COMPLETE; committed in Phase 3.5)

Baseline before the change: 795 passing (API 634, web 161), typecheck and build clean.

**Period bug ("SM January 2027 shows 1/1/2027 - 12/31/2026")**
- Root cause: in the New Plan wizard, changing Period Start updated the title but left Period End at the previous default (31 Dec). The API never checked the order.
- Stored record: `PLAN-2027-01-001` (0 rows) has periodEnd `2026-12-31`. It was not rewritten. A dry-run repair finds only this plan: `scratchpad/repair-plan-periods.mjs`, with `--apply` only after approval.
- API fix:
  - New `resolvePlanPeriod` in `plan.service.js`. `month: 'YYYY-MM'` gives the whole month, from day 1 00:00Z to the last day 23:59:59.999Z (the existing date-only convention).
  - End before start is now rejected with `400 INVALID_PERIOD` for every kind. This is a reported behaviour change; it was accepted before.
  - Custom-range monthly plans that send no `month` still work, so the existing overlap-warning tests are unchanged.
- Wizard fix: changing Period Start now resets Period End to the end of that month, and the form refuses an end before the start.
- `APP_TIME_ZONE = 'Asia/Kolkata'` (VERIFY: no timezone is configured anywhere; IST is taken from the report schedules). A plan's month is read in IST, so plans stored at UTC midnight and at local midnight both land in the right month.

**Shared (`packages/shared`)**
- `PLAN_GRID_COLUMNS`: the 18 Excel columns with groups, editable/frozen flags and the owner step for each owner column.
- Month helpers: `monthPeriod`, `planMonthKey`, `monthKeyInAppTz`.
- Paste helpers: `parseClipboardTsv` (handles quoted cells) and `pastedRowsToCells` (header detection, or placement from the paste column).
- `parseGridDate` accepts `2 Nov, 2026`, `16/11/2026`, ISO dates and `Nov 2, 2026`. Ambiguous day/month dates are rejected, never guessed.
- `parseGridType` maps Poster → Static Post and Carousal → Carousel Post, otherwise exact app type names only.
- `matchGridOwner`: exact trimmed name; duplicate names count as ambiguous.

**API (`planGrid.service.js`, mounted before `/:id`)**
- `GET /api/calendar-plans/grid?calendar=&month=&planId=` returns the month's monthly plans (a selector when there are several, with `periodIssue` flags), rows in the 18-column shape plus app fields, and permissions. It never creates a plan.
  - People (names only) are returned to editors only.
  - Team members get 403.
- `POST /api/calendar-plans/grid/rows` accepts `{ calendar, month, planId?, rows:[{clientKey,rowId?,cells}] | tsv, startColumn?, dryRun? }`.
  - Only `sm_manager` and admin may use it.
  - Results are per row (`saved`, `valid`, `invalid`, `locked`) with `cellErrors` keyed by column, warnings and ignored workflow cells.
  - The draft plan is created on the first valid row. A month with several plans returns `409 PLAN_SELECTION_REQUIRED`; duplicates are never merged. Approved rows are locked.
  - It reuses the existing autofill (blank owners only), deadline offsets, `getPipelineForContent` and `validatePlanAndRows`. Existing plan rows are passed as context so duplicates are flagged on the new row.
- Existing endpoints are unchanged apart from the period checks above.

**Tests**: `apps/api/test/plan_grid_pg1.test.js` (21) covers month periods, the January bug, date/type/owner parsing, clipboard parsing, multi-row paste with the November column structure (synthetic data), unmatched and ambiguous values, autofill with manual overrides, bulk validation, approved-row lock, the duplicate-plan selector, role permissions (SM, admin, Creative Head, executive, team member), and the template download and upload preview.

**Open for approval (VERIFY)**: see the PG-1 report. Topics: Approval column source, done-date source, Content/Design owner columns, Reel step flags, `Poster` vocabulary, ambiguous slash dates, admin row review, the template/upload format, and paste speed (about 0.4 s per row from the existing autofill).

## Release fixes (Status: COMPLETE; committed in Phase 3.5)

Blockers
1. `LoginPage.tsx`: removed the "Demo quick-fill accounts" panel, so the client code has no hard-coded emails or passwords. A rebuilt `apps/web/dist` was scanned against every password and email in `apps/api/.env` and `baselineUsers.js`, plus demo patterns: 0 hits. **The admin password was shipped in earlier bundles, so it must be rotated outside this task.** The old quick-fill test was replaced: `pages/__tests__/LoginPage.test.tsx` now checks that the panel is absent and both fields start empty.
2. `MediaThread.tsx`: own-message bubble is now `bg-white border-ui-ink text-ui-ink`; it was white on white. Mark done, Reply and Reopen are 44px. New test: `workspaces/__tests__/MediaThreadBubble.test.tsx` (2).

Fix before release
3. `WorkListPage.tsx` rethemed: no purple, uppercase or font-black; status chips for status, priority and overdue; labelled `ui-select`/`ui-input` filters at 44px; named row-open button; view toggles carry `aria-label` and `aria-pressed`; grid cards are buttons inside a list.
4. `aria-label` added to the filter controls in `GlobalFilterBar`, `TrackerTab`, `TeamDirectoryPage` and `AccessRequestsPage` (16 controls).
5. Purple, indigo and gradients removed from `PersonWorkHistoryView`, `NotificationToast`, `ProtectedRoute`, the `App` spinner, `ErrorBoundary`, `AvatarCropModal`, `PersonWorkPage`, `LoginPage`, `SetPasswordPage` and `WelcomePage`. They now use ink, ui-card and ui-line. `WelcomePage` stays dark, on solid ink.
6. `CalendarPage`: out-of-month cells are no longer faded; only the date number is muted.
7. `ReviewStudioPage`: the role badge shows the viewer's role (`ROLE_LABELS`), not a hard-coded "Creative Head".
8. Removed the internal "Screen N •" labels on Feedback, Issues and Workload; removed the whole "Screen 14 • Phase 7" label on Reports.
9. Team member route boundaries: new `components/RoleBoundary.tsx` wraps `/reports`, `/workload`, `/feedback` and `/issues` in `App.tsx`. For `team_member` these pages never mount: there are no data requests and no counts, and the not-found state from `/team/:id` is shown instead. API behaviour and other roles are unchanged. New test: `src/__tests__/TeamMemberRouteBoundaries.test.tsx` (8), which renders the real `App` routes.

Verification: 12 affected routes × 5 roles × 1440/768/360 (180 views), with all non-GET API calls blocked.
- No page overflow, purple, gradients, unnamed buttons or unlabelled fields; no focus-ring gaps.
- writer1 sees "Page Not Found" on all four routes; the other roles see the pages.
- The remaining contrast hits are exempt or false positives: disabled Send Back button, disabled Approved radio label, and the hidden avatar "Edit" overlay.
- The remaining small targets, sub-11px text and uppercase weekdays are on the Later list (calendar chips, tracker link, team and profile chips) and were left as they are.

## Final polish follow-up (Status: COMPLETE)

- ShootReviewView clip gallery: each clip is now a `<button aria-pressed>` (44px min height); the cards contain no other controls. Works in the Shoot workspace and inside Review Studio.
- Design workspace: `MediaWorkspacePage` now passes the existing `revisionComments` (same submission comments the Edit workspace gets) to `DesignWorkspace`, which shows a read-only "Revision feedback (n)" section in the left panel with Creative Head/Admin comments (author, date, text). No API change; no write actions added. Share-to-chat button moved to the shared 44px primary button.
- Tests added: `apps/web/src/pages/work/workspaces/__tests__/GalleryAndDesignFeedback.test.tsx` (3): gallery clips are buttons with pressed state and can be selected; Design shows only reviewer feedback; nothing extra when there is none.
- Audit extended: clickable/target/contrast checks now scan the whole page (minus the frozen app shell) instead of only `<main>`, and treat `<summary>` as keyboard-operable. Re-run: workspaces (stored + editable) and Review Studio media — 0 issues; the only small targets are the 8 timeline markers (documented exception with a 44px list).
- Note: the local API on :8080 stopped during the checks (not caused by any code change); it was restarted with `npm run dev` against the normal `marketing_portal` DB.
- Gate: typecheck 0; web build clean; API 634 + web 150 = 784 passed, 0 failed.

## Final polish (Status: STOPPED — clip check found a keyboard bug; resolved in the follow-up above)

- Writing Studio: caption, snippet and comment fields now `ui-input ui-textarea` (visible borders). Editor untouched.
- Avatar crop: zoom slider uses a new scoped `.ui-range` (ink thumb, hairline track) plus `aria-label="Zoom"` and a 44px hit area. The global range rule (Teleprompter) is unchanged.
- Clip review live check on a disposable stack (API :8090 → DB `marketing_portal_uicheck`, Redis off, console email; Vite :5299 via a scratchpad config; real :8080/:5199 blocked; DB dropped and processes stopped afterwards):
  - Approve Clip and Reshoot Needed work for Creative Head in the Shoot workspace and in Review Studio (server: `approved` / `reshoot_needed`); Reshoot dialog opens with focus inside, closes on confirm; Send Back becomes enabled.
  - Videographer (step still Pending) sees the read-only review view: Scene B marked "Reshoot !" with an unread badge; the note is in that clip's thread. The "Reviewer Feedback" banner in the Shoot workspace only appears after Send Back (by design).
  - **Bug:** ShootReviewView clip gallery items are clickable `div`s with no tabindex/role (`apps/web/src/pages/work/workspaces/ShootReviewView.tsx` ~line 339, `onClick={() => setSelectedClip(clip)}`). Keyboard users can only review the default clip, in both contexts and for both roles. Not fixed (stop rule).
  - Audit gap found: the clickable-element check only scanned inside `<main>`; full-screen workspaces have no `<main>`, so their clickable `div`s were never checked (ClipCard root is covered by its "Open" button; the ShootReviewView gallery is not).
- Design revision view (read-only finding): request-revision stores the note as a `SubmissionComment` and in the notification text. `MediaWorkspacePage` loads it into `revisionComments` but passes it only to `EditWorkspace`; `DesignWorkspace` has no such prop. Work Detail's "Rework Feedback" banner reads `latestSubmission.feedback`/`rootCause`, which the Submission model does not have, so it never shows the note. A Designer currently sees the note only in Notifications. No feature added.
- Gate: typecheck 0; web build clean; API 634 + web 147 = 781 passed, 0 failed.

## UI Retheme UI-4C: Production workspaces, ShootReviewView, Review Studio media (Status: COMPLETE; committed in Phase 3.5)

- Baseline 781 (API 634 + web 147). Final gate: typecheck 0; web build clean; API 634 + web 147 = 781 passed, 0 failed. No tests added, changed or removed.
- Approach: the workspaces were full-screen dark apps. Chrome (headers, panels, forms, threads, checklists, dialogs) moved to the light theme with a scripted class mapper (dark neutrals → light surfaces; solid accents → ink; emerald/rose/amber tints → `status-tint status-approved/changes/waiting`; fields → `ui-input`/`ui-textarea`/`ui-select`; no gradients, uppercase or `font-black`). Media surfaces stay dark and neutral: `VideoPlayer.tsx` (excluded from the mapper), every `bg-black` well, clip thumbnails, the Review Studio stage.
- Files: `pages/work/workspaces/` — `MediaWorkspacePage`, `DesignWorkspace`, `ShootWorkspace`, `EditWorkspace`, `PostWorkspace`, `ShootReviewView`, `ClipCard`, `MediaThread`, `UploadManager`, `EarlierOutputsViewer`, `VideoPlayer`; `pages/feedback/review-studio/VideoPlayerViewer.tsx`, `ImageViewer.tsx`; `index.css` (new scoped `.ui-media-range` scrubber thumb).
- Accessibility:
  - Dialogs: ShootReviewView Reshoot, Approve Step and Send Back, and the Shoot clip lightbox → `role="dialog"`, labelled, `useDialogFocus`, named close buttons.
  - ClipCard: the whole card is mouse-clickable and contains other controls, so an "Open {clip}" button over the thumbnail is the keyboard path to the clip dialog; favourite has a name and `aria-pressed`; the shot select is named.
  - Workspace tabs (Edit, Shoot side panel) expose `aria-pressed`; Approve Step stars are named `N star(s)` with `aria-pressed` and are 44px; quality tags `aria-pressed`, 44px; Edit checklist toggles named, 44px; message fields, send buttons and back buttons named; visible labels paired with controls (Edit 5, Post 3, ShootReviewView 3, Design 2).
  - Review Studio media: all player controls 44px and named; Enter/Space toggles play on the video surface; speed buttons `aria-pressed`; timeline markers keep the 10px dot with a 24px named hit area (44px would overlap the seek bar and neighbours) plus a "Timecoded comments" list of 44px seek buttons; image pins keep their 28px look with a 44px hit area and a full name; **Add pin at centre** is the keyboard path to the existing pin form. Same 44px/naming/keyboard treatment on the workspace `VideoPlayer`.
  - Fixed during this pass (earlier-phase oversight): `.ui-textarea` only sets size and radius, so standalone uses had no field border. All uses outside Writing Studio now use `ui-input ui-textarea` (WorkDetail 7, Feedback 3, DecisionBar 2, ReviewStudioSidebar 1, Edit 3, ShootReviewView 3, ClipCard 1, Design 1, MediaThread 1).
  - Shoot sticky submit bar made opaque (`bg-ui-canvas`); Design slide-number badge opaque over images.
- Live check (non-GET `/api` aborted; an extra pass served each work item as "In Progress" in the browser only to reach upload/checklist states): Design, Shoot, Edit, Post as owner, creative_head and executive at 1440/768/360, every workspace tab, ShootReviewView in Review Studio — 55 views, 0 overflow, 0 undersized targets, 0 clickable non-controls, 0 unnamed controls, 0 unlabelled fields, no purple. Shoot clip dialog opens from the keyboard, focus inside, thread present, Escape closes. Review Studio: Approve Step dialog passes focus/trap/Escape/return. Media: controls 44px, keyboard play/pause works, timecoded list seeks, pin form opens at (50%, 50%), nothing saved.
- Feature presence (owner views): Design — copy, slide order, dimension guides, uploads ✓; Shoot — shot list, upload states, clip metadata, per-clip discussion, Approve Clip ✓ (Reshoot banner appears only when a clip is flagged); Edit — raw footage, pre-flight, revision checklist, cut upload ✓; Post — download, copy caption, copy hashtags, checklist, live URL, publish time ✓.
- Remaining gaps / VERIFY:
  - Edit workspace has **no zip download** of raw footage in the code (each clip/link is listed individually). Not added (no new features).
  - Design workspace shows no separate revision/version view in the owner screen; revision context comes from Work Detail and Review Studio. VERIFY intended behaviour.
  - Clip-level Approve/Reshoot buttons were not exercised live because every seeded clip is already approved; unit tests cover them.
  - The global `input[type=range]` thumb is still the legacy purple (`#7a6af6`) for non-media sliders (Teleprompter, avatar crop). Left unchanged because the Teleprompter must not change; the video scrubbers use the scoped `.ui-media-range`.
  - Writing Studio sidebar still uses standalone `ui-textarea` (caption, snippets, comments): fields have no visible border. Not changed in this pass because Writing Studio was out of scope; a one-line class fix each.
  - Role-specific views: creative_head and executive see the review view of each workspace, so owner-only tools are absent there by design.
- `docs/UI.md` rewritten to match the code (tokens, surfaces, controls/status, pipeline, shell, workspaces) with the requested corrections.

## UI Retheme UI-4B: Writing Studio (Status: COMPLETE; committed in Phase 3.5)

- Baseline: 781 (API 634 + web 147, from the root-cause correction). Final gate: typecheck 0; web build clean; API 634 + web 147 = 781 passed, 0 failed. No tests changed.
- Files (all in `pages/work/writing-studio/`), style/semantics only:
  - `WritingStudioPage.tsx`: header, loading, read-only banners (`status-*`, `role="status"`), Submit as the single primary action, status chip no longer uppercase, title is an `h1`; fallback-link modal → `glass-modal` dialog + `useDialogFocus`; layout: below `md` the docked sidebar stacks under the canvas (was squeezing the A4 page to ~40px at 360).
  - `WritingStudioRibbon.tsx`: tabs and toggle tools (bold, italic, align, lists, highlight, zoom, link, comments, focus) use `aria-pressed` with an ink active state; all tools 44px; icon-only tools named; coloured icon tints removed; one primary per tab (Insert Template, Export .docx); selects use `ui-select` and are named; Rename/Link → dialogs with `useDialogFocus`. Font list (incl. Manjari/Gayathri), formatting commands, import/export and print handlers unchanged.
  - `WritingStudioSidebar.tsx`: light panel; tabs → `ui-tabs`; uppercase labels removed; duration/hook/caption/shot-list tools restyled in place (no logic change); caption/hashtag fields labelled; snippet actions visible on keyboard focus and on touch screens; comment cards: the jump-to-text action is now a button around the quote and text (was a clickable `div` containing a Resolve button and a reply input); reply input and send button named.
  - `WritingStudioStatusBar.tsx`: light bar; save status in an always-mounted `role="status"` region with `status-*` chips; zoom select named, 44px.
  - `FindReplaceModal.tsx`, `VersionHistoryModal.tsx`: dialog semantics + `useDialogFocus`; version rows were clickable `div`s → `<button aria-pressed>`; responsive split view. Text change: "FIND" / "REPLACE WITH" → "Find" / "Replace with" (labels now tied to their inputs).
  - `WritingStudioCanvas.tsx`: canvas backdrop colour only.
- Unchanged by design: `TeleprompterModal.tsx` (byte-identical), A4 page (`.a4-page` stays white, 210mm), print stylesheet and `writing-studio-*` print classes, Malayalam fonts, TipTap editor config, script table, autosave and single-editor lock, `.docx`/`.txt` import/export, hook/duration/shot list/caption tools.
- Bug found and fixed during checks: Rename, Link and Find dialogs used `autoFocus`, so focus moved inside before `useDialogFocus` could record the opener and fell back to `<main>` on close. Now the hook focuses the field (Find uses `initialFocusRef`); focus returns to the opener.
- Live check (non-GET `/api` aborted, so the editor lock and autosave never wrote): writer1, creative_head, admin, sm_manager, executive at 1440/768/360 — 0 overflow, 0 undersized targets, 0 clickable non-controls, no purple; A4 white at 794px; Manjari/Gayathri present; print media hides header/ribbon/status bar and keeps A4 white; all 5 dialogs pass focus-in, Tab trap, Escape, focus-return; Teleprompter opens and closes with Escape. An editable state was served in the browser only to reach the fallback-link dialog.
- Remaining gaps / VERIFY:
  - Links inside the document still render with the editor's `text-indigo-600` class (`WritingStudioCanvas.tsx:82`). Left unchanged: it is part of the editor output saved into document HTML.
  - The Teleprompter keeps its own dark styling and small controls (left unchanged as instructed).

## Root-cause correction: 7 canonical revision root causes (Status: COMPLETE)

- Investigation: new writes accepted non-canonical values. Classify (`revisionClassifySchema` + service) allowed all 12 `REVISION_ROOT_CAUSES`; `request-revision` accepted any string (stored only in ActivityEvent metadata). Screens: Review Studio had its own 5 values, Work Detail its own 6, Feedback and Issues & Blockers offered all 12. `RevisionFlag.rootCause` enum keeps all 12, so legacy values remain valid on read. No migration needed or done.
- Changes:
  - `@mmp/shared`: `revisionClassifySchema.rootCause` and `submissionReviewRevisionSchema.rootCause` → `z.enum(CANONICAL_REVISION_ROOT_CAUSES)` (request-revision stays optional); added `CanonicalRevisionRootCause`, `LEGACY_REVISION_ROOT_CAUSES`, `isCanonicalRevisionRootCause`. Shared `dist/` rebuilt (gitignored).
  - API: classify service checks the canonical list; reference data `revisionRootCauses` → canonical list; media reshoot transition passes `'Technical error'` instead of `'Technical issue'` (the transition ignores it; nothing stored).
  - Web: Review Studio (`DecisionBar`), Work Detail Request Rework, Feedback Classify and Issues & Blockers Classify all render `CANONICAL_REVISION_ROOT_CAUSES` from `@mmp/shared`; local lists removed. The UI only offers Classify on unclassified flags; re-classifying a legacy flag through the API now requires a canonical value.
- Tests: added `apps/api/test/revision_root_causes_canonical.test.js` (20: canonical list, request-revision rejects 4 legacy/non-canonical values and accepts canonical, classify rejects each legacy value and accepts each canonical value, legacy re-classify needs canonical, legacy flag readable via list and dashboard and not rewritten) and `apps/web/src/pages/feedback/__tests__/RootCauseChoices.test.tsx` (6: all four screens show exactly the 7 values; legacy flags render on Feedback and Issues with GET-only requests). Updated to canonical values: `review_studio_and_workspaces.test.js` (`Creative Choice` → `Creative direction unclear`), `workspaces_ws4_journeys.test.js` (`Off brief` → `Brief unclear`), `ReviewStudio.test.tsx` (`quality` → `Brief unclear`, 2 assertions).
- Gate: typecheck 0; web build clean; API 634 + web 147 = 781 passed, 0 failed.

## UI Retheme UI-4A: Work Detail, Feedback, Review Studio (Status: COMPLETE; committed in Phase 3.5)

- Baseline: 755 (API 614 + web 141). Final gate: typecheck 0; web build clean; API 614 + web 141 = 755 passed, 0 failed. No tests added, changed or removed (no test depended on a changed class).
- Files changed (style/semantics only; no route, API, permission, workflow, timer or data change):
  - `pages/work/WorkDetailPage.tsx`: gradients/purple/indigo removed; one primary action at a time, other actions secondary (`ui-btn`, 44px); status chips use `status-*`; uppercase micro-labels → sentence-case `ui-muted`; workspace launch cards → one calm light card; tabs → `ui-tabs`/`ui-tab` with `aria-pressed`; copy/delete/close icon buttons named; **rating card is now light with an ink heading (white-heading fix)**, stars stay amber with `role="img"` + text score; all 7 modals light `glass-modal` with `role="dialog"`, `aria-labelledby` and `useDialogFocus`; 15 form labels paired with their controls; star pickers named (`N star(s)`, `aria-pressed`), tag toggles `aria-pressed`; `motion-safe` on pulse/spin.
  - `pages/feedback/FeedbackPage.tsx`: dark purple cockpit → light page header + 4 metric cards; main tabs and filters → `ui-tabs`; thread cards were clickable `div`s → `<button aria-pressed>`; flag banner/round chips → `status-*`; radio group labelled, 44px; textareas named; Classify modal → dialog semantics + `useDialogFocus`, labels paired. Text change: "ROUND n" → "Round n" (was all-caps in source).
  - `pages/feedback/PlansApprovalTab.tsx`: plan header was a clickable `div` with a nested `button` → one `<button aria-expanded>` (chevron decorative); table checkboxes named with 44px hit areas; row note inputs named; status chips `status-*`; purple removed.
  - `review-studio/ReviewStudioPage.tsx`, `ReviewStudioSidebar.tsx`, `DecisionBar.tsx`: shell, header, sidebar and decision bar moved to the light theme; indigo/purple removed; viewer switcher → `ui-tabs` with `aria-pressed` + names; queue/back buttons named; comment cards: body is a `<button aria-pressed>`, Resolve stays a separate button; versions use `aria-current`; stars 44px with `aria-pressed`; root-cause select labelled.
  - `review-studio/DocumentViewer.tsx`, `ImageViewer.tsx`, `VideoPlayerViewer.tsx`, `LinkOpenerViewer.tsx`: media stage stays dark; only indigo accents → white/neutral, `motion-safe` on hover zoom/pulse, close button named. Media, pins, timecodes, slide order, players unchanged.
- No new hard-coded colours (only Tailwind neutral/white inside the dark media stage).
- Live check (Puppeteer, all non-GET `/api` aborted; browser-only stubs for one submitted plan, one flagged thread, and one work item served as Pending): admin, creative_head, sm_manager, executive, team_member at 1440/768/360 on `/work/:id` (incl. a rated item), `/feedback` (both tabs), Review Studio — 0 overflow, 0 clickable non-controls, 0 undersized targets outside the media stage; header height unchanged (72px). Every dialog: focus in, Tab/Shift+Tab trapped, Escape closes, focus returns. Review Studio: Approve disabled until a star is chosen (mandatory rating), stars keyboard-operable, root-cause select present, version switching by keyboard (v4 → v2), 8 timecode markers render. Contrast flags only on disabled controls (exempt).
- Remaining gaps / VERIFY:
  - Root causes differ across screens (unchanged, behaviour): Review Studio DecisionBar sends 5 values (`quality`, `Creative Choice`, `Technical Flaw`, `Brief Ambiguity`, `Scope Change`); Work Detail Request Rework offers 6 others; Feedback Classify lists all 12 `REVISION_ROOT_CAUSES` while its label says "1 of 7". None match the 7 canonical causes exactly. Needs a product decision.
  - `ShootReviewView` (shared with the Shoot workspace, UI-4C) still has indigo accents and renders inside Review Studio for Shoot items.
  - Inside the dark media stage, video controls (20–28px), timeline markers (10px) and image pins (28px) are under 44px; the `<video>` element has a click handler without a keyboard equivalent. Left unchanged (dense media tools, positioned on media).
  - The Review Studio document canvas was already a dark panel (not white); left unchanged.
  - The sidebar returns to the Comments tab after switching version (pre-existing: loading unmounts it).

## Restore admin user-management actions (Status: COMPLETE; committed in Phase 3.5)

- Baseline (MongoDB running): typecheck 0; web build clean; API 591 + web 117 = 708.
- Restored in the existing flow, admin only, no new routes or backend changes:
  - `/team`: **Invite user** (`InviteUserDialog.tsx`, `POST /api/people`; name, email, role, optional job role; no password field).
  - `/team/:id`: **Change role** (two-step: choose, then confirm showing current and new role; `PATCH /api/team/:id { role }`), **Reset password** (confirm; `POST /api/team/:id/reset-password`), **Force logout** (confirm; `POST /api/team/:id/force-logout`), in `AdminAccountActions.tsx`.
  - Shown only when the viewer is `admin` and the profile is not their own. All dialogs use `useDialogFocus`, `role="dialog"`, labelled titles, 44px buttons. Errors show in the dialog (`role="alert"`) and keep it open; success shows in an always-mounted `role="status"` region.
- Backend behaviour confirmed (unchanged):
  - Invite creates the account with `mustSetPassword: true` and sends **no email**; the person sets a password via "Forgot password?" on the sign-in page. Duplicate email → 409. No email-format check on the server; missing name → 500 (UI validates both).
  - Reset password only sets `mustSetPassword: true` (no token, no email, no password returned). Sign-in is blocked until the person uses "Forgot password?". Existing sessions are **not** ended.
  - Force logout deletes all sessions (refresh stops working); an existing access token stays valid until it expires (`JWT_EXPIRES_IN`, default 15m).
  - Role change takes effect on the next request (auth reloads the user from the DB). An unknown role is rejected by the model enum but returns 500, not 400.
  - Self-service: the API allows an admin to change their own role, reset their own password and force-log-out themselves. The UI hides all of these on the admin's own profile (same rule as Suspend).
- Tests added: `apps/api/test/admin_user_management_api.test.js` (23), `apps/web/src/pages/team/__tests__/AdminUserManagement.test.tsx` (24). No existing tests changed.
- Live check (Puppeteer, our Vite on 5199, all non-GET `/api` calls aborted): `/team` and `/team/:id` at 1440 and 360 — 0 overflow, 0 targets under 44px, 0 clickable non-controls; every dialog: focus moves in, Tab/Shift+Tab stay inside, visible focus, Escape closes, focus returns to the opener; confirm with a failed request shows an error and no success. Non-admin roles (creative_head, sm_manager, executive, team_member) see none of the four actions. Only flag: the existing avatar "Edit" hover overlay (invisible until hover; unchanged).
- Final gate: typecheck 0; web build clean; API 614 + web 141 = 755 passed, 0 failed.

## UI-4A pre-checks (Status: RESOLVED, see entry above)

- Baseline: typecheck 0; web build clean; API 589 + web 117 = 706 passed.
- Admin DM privacy (API): message reads were already covered (`chat_system.test.js`, admin gets 403). Added 2 tests: admin cannot open a non-member DM's details (403/404, no channel or messages returned), and another pair's DM is not in admin's channel list. Chat behaviour unchanged. API 591 passed.
- Admin user management from `/team` (`WorkerProfilePage.tsx`):
  - Present: Suspend / Reactivate (line ~694), edit registered email (Edit Profile modal, admin on another person, line ~1609).
  - Missing in the UI: Invite user, change system role (Edit Operational Details edits job role, department and capacity only), reset password, force logout. The API still has `POST /api/people`, `PATCH /api/team/:id` (accepts `role` from admin), `POST /api/team/:id/reset-password`, `POST /api/team/:id/force-logout`.
  - Invite, role edit and reset-password UI were in `pages/admin/UsersPage.tsx`, deleted as unrouted in commit `11ed385` (2026-11-03). Force logout had no UI there either.
- Per instruction, UI-4A build not started. No UI files changed.

## Privacy check + UI Retheme UI-3C: Admin, Settings, Chat (Status: COMPLETE; committed in Phase 3.5)

### Privacy check: team member boundaries
- Before: as team_member, `GET /api/team` returned 403 (confirms the resource exists); other people's profile reads already returned 404; `GET /api/team/:other/changes` returned 403.
- Change (`apps/api/src/modules/team/routes.js`): `notFoundForWorkers` middleware in front of the directory and `/:id/changes` routes. Roles without `team.profile.view` (team_member only) get 404 `NOT_FOUND` for the directory and for another person's records; their own `:id` is unchanged. Admin, creative_head, sm_manager and executive are unchanged.
- Tests (`apps/api/test/team_profile_api.test.js`): "team_member is denied access to /api/team with 403" now expects 404 (requested behaviour change). Added: 404 on another member's changes log; 404 for every read of another profile (base, overview, work, performance, ratings, activity); creative_head still lists the directory (200).
- Live as team_member: `/team` shows "Failed to load directory · Not found", `/team/:other` shows "Profile Not Found"; no other person's name or email appears. Own profile loads (200).
- Workload: `/api/workload` returns 200 with only the requesting member (1 department, 1 member, summary from self). No teammate data exposed; behaviour unchanged.
- Gate after the check (UI-3C baseline): typecheck 0; build clean; API 589 + web 116 = 705 passed.

### UI-3C findings
- `/admin/users` only redirects to `/team` (rethemed in UI-3B); no separate Admin Users screen exists.
- `/admin/access-requests` (requires `user.approve`) → `AccessRequestsPage`. `/settings` → `SettingsPage`. `/chat`, `/chat/:channelId` → `ChatPage` with `GroupModal`, `ShareToChatModal`, `MediaCardPlayer`, `EmojiPicker`.
- Clickable non-controls found: Group modal member rows (`<div onClick>`). Converted to `<button aria-pressed>`.
- Dialogs without keyboard handling: Access Requests action modal, Group modal, Share to Chat modal, in-chat video player, chat info drawer (< xl).
- `useDialogFocus` bug (dev only): under React StrictMode a dialog that mounts already open (Group, Share to Chat) lost focus to the opener straight after opening, and focus went to `<main>` on close. Production builds do not double-mount. Fixed in the hook (see below).

### UI-3C changes
- `AccessRequestsPage.tsx`: page title scale; pending count and request status as shared chips (pending → waiting, approved → approved, rejected → changes, info needed → in-progress); filter bar as one panel; status filter as the shared tab track (buttons with `aria-pressed`, 44px); cards as `glass-card` with selection outline; decision notes as status tints; Approve / Reject as 44px shared buttons; "Request More Info" icon button named; action modal with `role="dialog"`, `aria-labelledby`, named Close and `useDialogFocus`; long emails truncate (no overflow at 360). Approve / reject / info / bulk approve logic and Admin-only gating unchanged.
- `SettingsPage.tsx`: page title scale; tab buttons keep `<button>` with `aria-pressed`, ink active pill; panels as `glass-card`; success / error banners as status tints with `role="status"` / `role="alert"`; password rules use the approved tone; buttons shared (sign-out buttons neutral secondary). Validation and actions unchanged.
- `ChatPage.tsx`: panes as `glass-card`; message area takes the card surface; other people's bubbles white with `--ui-line`; message toolbar and composer icon buttons 44px named; send button ink; "jump to latest" 44px; info tabs on the shared tab track (still `role="tab"` / `aria-selected`); archived chip and notice in the waiting tone; mention highlight ring ink; destructive menu items neutral text with icon; "Add" members 44px; info drawer uses `ui-scrim` / `ui-drawer` and `useDialogFocus`. Executive read-only notice, DM privacy, `@everyone`, group creation rules, mentions, reactions, pins and media cards unchanged. No presence or typing indicators added.
- `GroupModal.tsx`, `ShareToChatModal.tsx`: `glass-modal`, `role="dialog"`, `aria-labelledby` on the existing heading, named 44px Close, shared buttons, error as `role="alert"` tint, `useDialogFocus`. Group member rows are toggle buttons.
- `MediaCardPlayer.tsx`: decorative gradient header strip removed; Approved chip shared; "Watch" is a 44px secondary button; Unshare 44px neutral; video player dialog named with `useDialogFocus` and a 44px "Close player" button. Media is not tinted (dark backdrops behind video and images are kept on purpose).
- `EmojiPicker.tsx`: neutral palette mapped to tokens.
- `lib/useDialogFocus.ts`: a run counter skips the focus restore when a newer run has started, and the original opener is kept across the StrictMode re-run.
- Hard-coded colour: `#1e5a3c` for met password rules = the existing `.status-approved` text colour (7.1:1 on white).

### Verification
- Final gate: typecheck 0 errors; web build clean; API 589 + web 117 = 706 passed, 0 failures. Tests added: `useDialogFocus` StrictMode test (fails without the hook fix). No existing web test changed.
- Screens at 1440 / 768 / 360 for admin, executive, creative_head, sm_manager, team_member (Settings, Chat; Access Requests for admin): 0 horizontal overflow, 0 text-contrast failures, 0 interactive targets under 44px, 0 clickable non-controls.
- Access Requests with pending items: the seed has none, so the list response was stubbed in the browser only (two placeholder applicants, nothing stored). Approve, Reject and Request More Info dialogs open, are named, trap Tab, close on Escape and return focus; no overflow at 360. Confirm was never pressed.
- Chat: every non-GET API call except login was blocked during checks (8 read-marker posts per run), so no read state changed. Executive: no composer, no reactions, no New group, read-only notice shown. Team member: no New group. Group modal and info drawer pass the keyboard checks for every role that has them. No presence dots or typing text.
- Settings tabs: Enter selects, `aria-pressed` follows.
- Reduced motion leaves nothing animating. Header: `Layout.tsx` unchanged in this pass.

### Remaining / VERIFY
- VERIFY: DM privacy against live data. The seed has no DMs, so the "admin cannot read another pair's DM" check had nothing to test; chat API code was not touched.
- VERIFY: shared media cards with real data (none in the seed); covered by `ChatSuite` / `ChatSharePolish` tests.
- Access Requests checkboxes are 16px native inputs with adjacent labels (unchanged).
- For UI-4: Login / auth screens, Feedback page (dark hero), workspaces and Work Detail remain on the old palette.

## UI-3 fixes + UI Retheme UI-3B: Team and reporting (Status: COMPLETE)

### Fix 1: executive read-only Issues screen
- Route: `POST /api/blockers` (and `PATCH /:id/resolve`, `POST /:id/notify`) require `work.request` or `work.update.own` (`apps/api/src/modules/blockers/routes.js:10-13`). Executive holds neither; admin, creative_head, sm_manager and team_member hold at least one. The API already returned 403 for executive, so no backend change was needed.
- UI (`IssuesBlockersPage.tsx`): "Report Deliverable Blocker" and its modal, "Ping Owner", and "Resolve & Unblock" and its modal now render only when the user holds one of those two permissions (same check as the API). No other role changes.
- Tests: `apps/api/test/executive_role.test.js` + 2 (executive gets 403 on resolve and notify; create was already covered). New `apps/web/src/pages/issues/__tests__/IssuesExecutiveReadOnly.test.tsx` (2): executive sees none of the three actions; team_member still sees all three. Permissions come from the real `ROLE_PERMISSIONS`.
- Live: executive at 1440 and 360 sees no blocker actions; `POST /api/blockers` as executive → 403; admin still sees the report button.

### Fix 2: remaining modal keyboard handling
- `useDialogFocus` + `role="dialog"`, `aria-modal`, `aria-labelledby` on My Work "Mark blocked" and "Submit" modals and Tracker "Assign" and "Change date" modals.
- Found and fixed (pre-existing): Tracker row action buttons did not stop the click reaching the row, so Assign / Change date also opened the timeline dialog on top. The Actions cell now stops propagation (`TrackerTab.tsx`, Actions `<td>`).
- Live (1440 and 360): focus moves to Close, dialog named, Tab / Shift+Tab stay inside, Escape closes, focus returns to the opener for all four. My Work modals were opened against a client-side copy of the queue with one item marked In Progress (nothing saved).
- Gate after the fixes (UI-3B baseline): typecheck 0; build clean; API 586 + web 116 = 702 passed.

### UI-3B findings
- Routes: `/team` → `TeamDirectoryPage`; `/team/:id` and `/profile` → `WorkerProfilePage` (My Profile is the self view); `/workload` → `TeamWorkloadPage`; `/reports` → `ReportsPage`. All use `ProtectedRoute`; access is enforced by the API (team_member gets a permission error on Team Directory and a self-scoped Workload, unchanged).
- Not reachable from any route (left unchanged): `ProfilePage.tsx`, `ProfileView.tsx`, `ProfileDrawer.tsx`, `RatingsFeedbackSection.tsx`, `PersonWorkPage.tsx`.
- Recharts is used only in `WorkerProfilePage` (two single-series bar charts).
- Workload band colours were duplicated in Workload, Team Directory, Worker Profile and the Dashboard workload section (emerald / amber / rose).
- Existing "Load (Highest first)" sort on Team Directory is a capacity sort, not performance; unchanged.

### UI-3B changes
- `index.css`: `.band-healthy` (blue), `.band-high` (neutral ink), `.band-overloaded` (coral) with `.band-chip`, `.band-tint`, `.band-bar`. Text 7.5 / 10.2 / 6.6:1.
- `lib/statusTone.ts`: `bandClass()`, `bandForPct()` (same thresholds; real percentages passed in, only bar widths are capped as before).
- `TeamWorkloadPage.tsx`: page title; overload alert in the coral band tint; one KPI card where Healthy / High / Overloaded are pressed filter buttons with the band label and icon; 44px department toggles; member name and expanded work rows are buttons; band chips and bars; recommendation modal with `useDialogFocus`.
- `TeamDirectoryPage.tsx`: page title; filter panel; 44px status toggles; cards as `glass-card`; name is a link; band chips and bars; count chips use status tones.
- `WorkerProfilePage.tsx` (`/team/:id`, `/profile`): header panel; avatar is a button only when self/admin; status, verified and notice chips use shared tones; one KPI card; shared tabs and range select; charts use `--ui-blue`, muted axes, `--ui-line` grid and direct value labels; Reassign, Edit Operational Details and Edit Profile modals with `useDialogFocus`; 3-rating minimum, redaction and action gates untouched.
- `ReportsPage.tsx`: page title (decorative gradient removed); shared tabs; report and rule cards; rule toggle is a named 44px `role="switch"` with `aria-checked`; status chips; viewer panels and table; preview and rule-details modals with `useDialogFocus`.
- `TeamDashboardPage.tsx`: workload band summary and member bars use the shared band classes (shared consistency).

### Verification
- Final gate: typecheck 0 errors; web build clean; API 586 + web 116 = 702 passed, 0 failures. No existing test changed.
- Screens at 1440 / 768 / 360 for admin, executive, creative_head, sm_manager, team_member: 0 horizontal overflow, 0 text-contrast failures, 0 interactive targets under 44px, 0 clickable non-controls.
- Privacy and access: executive sees no email/WhatsApp, the "Contact details restricted" note, and no profile actions; creative_head sees Reassign + Edit Operational Details; sm_manager sees Reassign; admin sees all four. Team member boundaries unchanged.
- Keyboard: band filter (Enter toggles), member drawer, recommendation, rule details, Edit Profile, Reassign and Edit Operational Details dialogs all move focus in, trap Tab, close on Escape and return focus. Reduced motion leaves nothing animating.
- Header: `Layout.tsx` unchanged in this pass.

### Remaining
- Avatar initials still use their per-person gradient (existing identity colours).
- Rating stars remain amber (rating glyph).

## UI Retheme UI-3A: Work and planning (Status: COMPLETE; committed in Phase 3.5)

Visual and accessibility only. No route, API, data, permission or label-text changes.

### Baseline (clean, before any edit)
- Typecheck 0 errors; web build clean; API 584 + web 114 = 698 passed.

### Findings
- Routes `/my-work`, `/calendar` (Plans, Tracker tabs), `/issues`, `/notifications` all use `ProtectedRoute` with no role list; role gating is inside the pages (e.g. `PlansTab.tsx:198-201`, `TrackerTab.tsx:81`). `PlansApprovalTab` lives under `/feedback` and is not in this batch.
- Calendar is custom markup; FullCalendar is not installed.
- Before: 227 purple/indigo/violet uses, 1 gradient hero (`IssuesBlockersPage.tsx:334`), 42 decorative `uppercase`, 88 `text-slate-400`, 45 `text-slate-500` (4.36:1 on the card, fails AA), 44 native controls without shared classes, two one-off plan colour maps (`PlansTab.tsx:171,179`), and clickable non-controls (`MyWorkPage.tsx:518` h3, `PlansTab.tsx:1234` row div, `TrackerTab.tsx:475` tr, `IssuesBlockersPage.tsx:510,621` h3).
- No test asserts classes on these screens.
- Pre-existing, unchanged: executive sees "Report Deliverable Blocker" on `/issues` (never gated, same in HEAD). Flagged for a decision; access rules were not changed.

### Changes
- `MyWorkPage.tsx`: page title on the canvas; six KPI tiles → one card with hairline dividers; filter chips → shared tabs (`aria-pressed`); search → `ui-input` with a name and a 44px clear button; cards lose tinted borders/backgrounds (overdue = thin coral outline); priority, status, "waiting", rework and blocked use shared tones; card actions → `ui-btn` (44px); open-detail and copy-link → named icon buttons; title is now a button inside the heading; modals use shared buttons, scrim and close button; upload progress uses `ui-blue`.
- `PlansTab.tsx`: header → frosted panel; plan list → card with dividers, rows are buttons (`aria-pressed`); `STATUS_BADGES` / `ROW_STATUS_BADGES` now hold shared tones (labels unchanged); calendar tags use `.cal-*` dots; Approve All / New Plan / Submit → primary, Request Changes / Rework → coral tint, others secondary; icon buttons named; four modals → `glass-modal`.
- `TrackerTab.tsx`: filter area → frosted panel; quick filters → 44px pressed toggles; table in a card; topic is a button that opens the timeline (row click kept for the mouse); timeline modal uses `useDialogFocus`; locked stage cells no longer use `opacity-60` (fixed the contrast failure); row actions → shared buttons; owner, topic and "Skip step" hit areas raised to 44px without growing rows.
- `IssuesBlockersPage.tsx`: gradient hero → page title + one KPI card (coral icons for blocker counts); toolbar → panel with shared tabs, select and search; cards → `glass-card`; clickable titles → buttons in headings; actions and modals → shared buttons and surfaces.
- `NotificationsPage.tsx`: page title; tabs → shared tabs; search named; list → card with dividers; unread = blue dot + screen-reader "Unread:" + bolder title (was background only); named 44px icon actions; titles wrap on mobile with the time below.
- All five files: purple/indigo → ink/neutral by meaning; `text-slate-400/500` → `ui-muted`; decorative uppercase removed (weekday headers kept); native controls → `ui-select` / `ui-input`; scrims → `ui-scrim`.
- `index.css`: `.ui-textarea` (multi-line variant of `.ui-input`); `animate-ping` added to the reduced-motion rule.

### Verification
- Final gate: typecheck 0 errors; web build clean; API 584 + web 114 = 698 passed, 0 failures. No tests changed.
- Screenshots of every batch screen at 1440 / 768 / 360 as admin, executive, creative_head, sm_manager and team_member: 0 horizontal overflow.
- Live audit (admin, executive, team_member; 1440 and 360): 0 text-contrast failures; 0 interactive targets under 44px; reduced motion leaves nothing animating.
- Keyboard: My Work title (Enter opens the item) and tabs (Space toggles); plan row (Enter selects); Tracker topic opens the timeline with focus inside, Tab trapped, Escape closes, focus returns; Issues and Notifications tabs.
- Role gates: the number of permission/role conditions per file is identical to HEAD and no diff line touches one. Executive: no plan create/upload actions, no Tracker Actions column.
- Header identical to the pre-change capture apart from the notification count (data) and avatar image resampling.

### Remaining for UI-3B / UI-3C / later
- `PlansApprovalTab` (`/feedback`) and `FeedbackPage` are outside 3A.
- My Work and Tracker modals other than the timeline do not yet move focus or close on Escape.
- Tracker remains a wide table that scrolls inside its card on mobile.

## Accessibility fixes before UI-3 (M1–M5) (Status: COMPLETE; committed in Phase 3.5)

From the pre-UI-3 review. Visual and accessibility changes only; no copy, route, API, data or RBAC changes.

### Baseline
- The baseline run started for this pass overlapped the edits (its web run already included the new test file), so it is not a clean pre-edit baseline. The last clean baseline on unchanged code is the Dashboard + Calendar pass: API 584 + web 109 = 693.

### Changes
- **New:** `apps/web/src/lib/useDialogFocus.ts`. Moves focus into a dialog on open, closes on Escape, keeps Tab / Shift+Tab inside, returns focus to the opener on close, or to `<main>` if the opener no longer exists. No dependency.
- **M1** `CalendarPage.tsx`: month chips, week cards and list cards are now `<button type="button">` (previously clickable `div`s). Inner `div`/`h4` became `span`s with the same classes (a button may only contain phrasing content). No nested interactive elements existed. Visible ink focus ring added.
- **M2** `CalendarPage.tsx`: preview modal uses the hook; initial focus on Close.
- **M3** `PersonWorkHistoryDrawer.tsx`: `role="dialog"`, `aria-modal`, `aria-labelledby` (heading id via `useId`), and the hook; initial focus on Close.
- **M4** `TeamDashboardPage.tsx`: "Today's priorities" rows are `<button type="button">` with the same navigation. The `h4` / `div` / `p` inside became `span`s. No nested interactive elements existed.
- **M5** `Layout.tsx`: sidebar padding `px-3.5` → `px-[13px]`. Nav links now 44×44; rail width (72px), breakpoints, items and behaviour unchanged.

### Tests
- Added `apps/web/src/lib/__tests__/useDialogFocus.test.tsx` (5 tests): initial focus, Escape, Tab / Shift+Tab trapping and focus pulled back in, focus restored to the opener, fallback to `<main>` when the opener is gone. No existing test changed.

### Verification
- Typecheck 0 errors; web build clean; API 584 + web 114 = 698 passed, 0 failures.
- Live, as admin and executive, at 1440 and 360: calendar item reachable by Tab and opened with Enter; focus lands on Close; Tab and Shift+Tab stay in the dialog; Escape closes; focus returns to the item. Same for the Tracker work-history drawer (returns to the owner button). "Today's priorities" row reachable by Tab, Enter opens `/work/<id>`. Sidebar links 44×44, rail 72px. 0 horizontal overflow. Executive: 0 action buttons on Dashboard and Calendar. Header identical to the previous capture.
- Executive access: calendar items, the preview modal, Tracker owner buttons / drawer and priority rows were all already available to executive (navigation or read-only views); none are actions.

## UI Retheme corrections: Dashboard + Calendar (Status: COMPLETE; committed in Phase 3.5)

Rollback point before this pass: commit `642a5df` (UI-1 + UI-2).

### Findings
- One dashboard component (`pages/dashboard/TeamDashboardPage.tsx`) serves admin, creative_head, sm_manager and executive; team_member is redirected to My Work. All fixes apply to every leadership role.
- `GlobalFilterBar` is used only on the Dashboard (not Calendar or Tracker).
- The executive test (`DashboardRoleViews.test.tsx:310`) expects the word "Executive" on the dashboard, and the hero role chip is the only place it appears there, so the role chip was kept (restyled with the shared `.role-badge`), not removed.
- Calendar identity colours live in `@mmp/shared` `CALENDARS`, which the API also uses; left untouched. The UI now uses `.cal-*` dot classes instead.

### Changes
- `TeamDashboardPage.tsx`: purple hero → plain page title on the canvas (role badge, 28–32px ink title, 15px muted line, ink "New Deliverable" + outlined "Calendar & Plans"; same permission gate). Filters, month plan status and KPIs in one `.glass-panel`; month plan status in a `.glass-card`; 7 KPI cards → one card with a hairline-divided stat strip (2 / 4 / 7 columns, Overdue spans the leftover cells), stats are now keyboard-reachable buttons. Approval queue in a `.glass-panel` with two `.glass-card`s and an ink "Open Approvals Console". Other sections moved to panels. All "Section N •" prefixes removed; uppercase tracking labels → sentence case; purple → ink / ui-text; progress bars → `ui-blue` on `ui-line`; plan-status colour map replaced by shared status tones; overdue and blocked use coral tones. Overdue KPI no longer pulses.
- `CalendarPage.tsx`: plain page title; one control panel (row 1: `ui-tabs` view tabs + calendar selector; row 2 on the Month tab: circular prev/next, Today, month title, three `ui-select` filters with labels, Month/Week/List `ui-tabs`); month grid in its own panel with `bg-ui-card` day cells, a 1.5px ink ring for today and an ink date dot; event chips `bg-ui-blue-soft`; neutral calendar tags with dots; preview modal uses shared buttons, icon button and chips. "Calendar:" / "Viewing:" colons removed.
- `GlobalFilterBar.tsx`: no own surface (sits in the panel); "Universal Filters" pill removed; the active-filter count now shows on the Reset button.
- `index.css`: `.ui-tab` raised to 44px (touch target; nothing used it before); `.cal-dot` + `.cal-<key>` (ink, blue, coral, grey, hollow ring for Other).

### Verification
- Typecheck 0 errors; web build clean; API 584 + web 109 = 693 passed, 0 failures. No tests changed.
- Screens: Dashboard, Calendar, Tracker at 1440 / 768 / 360 as admin and as executive. 0px horizontal overflow on all 18.
- Executive: no "New Deliverable", "Add individual work" or "Open Approvals Console" anywhere. Admin sees all three.
- Dashboard title block at 360px ends at 37% of the first screen.
- Header identical to the UI-2 capture apart from the notification count, which changed in the data (2 → 1).

### Remaining gaps
- `TrackerTab.tsx` and `PlansTab.tsx` internals (uppercase labels, purple accents, native selects) were out of scope.
- Capacity-band colours on the dashboard workload section are still emerald / amber / rose.

## UI Retheme UI-2: Shared Components (Status: COMPLETE; approved, UI-3 built on it)

Decisions applied: Plus Jakarta Sans for page content (header, its flyouts and the sidebar keep the system font); sidebar recoloured only; one shared CSS class set for statuses and roles (no new React component).

### Gate
- Before (04 November 2026): typecheck 0 errors; web build clean; API 584 passed (35 files); web 109 passed (16 files). Baseline 693.
- After: typecheck 0 errors; web build clean (same pre-existing chunk-size warning); API 584 passed; web 109 passed. 693, 0 failures. No tests changed.

### Root findings
1. **Font:** Plus Jakarta Sans is loaded by the Google Fonts link in `apps/web/index.html:13` (weights 300–800) but never applied: `font-sans` on `<body>` resolved to Tailwind's default stack. Fixed by setting `fontFamily.sans` in `tailwind.config.js`; `.shell-scope` pins the old stack on `<header>` and `<aside>` in `Layout.tsx`.
2. **No portals.** No `createPortal` in the app; modals, drawers, toasts and popovers render in place, so they inherit the body font. The search modal and toasts sit outside `<header>` and use Plus Jakarta Sans; header flyouts sit inside it and do not.
3. **UI-1 regression found and fixed:** `.glass-modal` used `rgba(var(--ui-card-hover-rgb), 0.94)`, which is invalid with space-separated channels, so every `.glass-modal` was transparent. Now `rgb(var(...) / 0.94)`.
4. **Status colour maps (8 sites, conflicting colours: "In Progress" was blue in some places and green in others):** `CalendarPage.tsx:56` `STATUS_COLORS`, `TrackerTab.tsx:78` `STAGE_STATUS_COLORS`, `PipelineStepper.tsx:53-86`, `WorkDetailPage.tsx:~617`, `MyWorkPage.tsx:~487`, `WorkListPage.tsx:~275` and `~320`, `WorkerProfilePage.tsx:~966`, `PersonWorkHistoryView.tsx:~113`, `WritingStudioPage.tsx:~591`, `TeamDashboardPage.tsx:~695`. All now use `.status-chip/.status-tint/.status-dot` + `.status-<tone>`.
5. **Role colour maps:** one map, `ProfileView.tsx:386` `getBadgeStyle`; role chips also at `TeamDirectoryPage.tsx:355` (all grey) and `WorkerProfilePage.tsx:611` (all black). All three now use `.role-badge .role-<role>`.
6. **Not step statuses (left alone):** plan statuses (`PlansTab.tsx:171,179`, `TeamDashboardPage.tsx:231`), review-round badge (`FeedbackPage.tsx:692`), clip statuses (`ClipCard.tsx:138`), capacity bands, account Active/Suspended.
7. **PipelineStepper** is rendered only on Work Detail (`WorkDetailPage.tsx:679`), reached from My Work. UI.md says My Work cards include it; they do not.
8. **Shared controls:** there are still no Button/Tabs/Input/Select/Table components. UI-2 adds the class set and applies it in shared components; page call sites move in UI-3/UI-4.
9. **Overflow from the font change:** Calendar tab row +9px at 360px (fixed: `overflow-x-auto`). Issues page already overflowed 84px at 360px before this work (+13px with the new font); fixed by letting its filter row wrap.
10. **Pre-existing, not fixed (UI-4):** `WorkDetailPage.tsx:1100` rating block puts `bg-gradient-to-br … text-white` beside `.glass-card`; the `.glass-card` `background` shorthand has always cancelled the gradient, so the heading is white on a light card.

### Changes
- `index.css`: `.shell-scope`; content focus ring (`main`, dialogs); `.ui-btn/-primary/-secondary`, `.ui-icon-btn` (44px), `.ui-tabs/.ui-tab`, `.ui-input/.ui-select` (in `@layer components` so utilities can adjust them); `.ui-table`; 8 status tones + `.status-chip/.status-tint/.status-dot`; 5 role tones + `.role-badge`; `.ui-avatar` (header keeps its old 1px ring); `.ui-drawer`, `.ui-scrim`; reduced-motion stops `animate-pulse`/`animate-bounce` and control transitions.
- `tailwind.config.js`: `fontFamily.sans`.
- `lib/statusTone.ts` (new): maps raw status/role to a tone class name. No colours.
- `Layout.tsx`: `shell-scope` on header and sidebar; sidebar surface → frosted panel, ink active pill, `ui-muted` items, ink focus ring, coral badge, `ui-line` divider. Width, breakpoints, items and behaviour unchanged. Search modal: scrim, pill input, neutral hover.
- `PipelineStepper.tsx`: rebuilt as stage cards joined by thin connectors with nodes (blue = completed hand-off, coral dashed = changes requested/blocked, grey = not reached). Ink = current stage. Icons plus screen-reader text for every state. Navigable stages are now `<button>`s (same navigation). Equal-width grid from md up, scrolling inside the panel when there are many stages; vertical spine below md.
- `GlobalFilterBar.tsx`, `ProfileDrawer.tsx`, `PersonWorkHistoryDrawer.tsx`, `AvatarCropModal.tsx`, `Avatar.tsx`: shared surfaces and controls.
- Status call sites listed above; role call sites listed above; `ui-table` on all 7 `<table>`s.

### Verification
- Screens: Dashboard, My Work, Work Detail (pipeline), Calendar, Team, search modal, Add-work modal at 1440/768/360; pipeline with 7 synthetic stages (changes requested, blocked, locked, long names) at all three widths. 0px horizontal overflow on all, and on 14 routes at 360px.
- Header band identical to the pre-UI-2 capture (max 6/255 per channel, 0 pixels over 15). Account menu and notifications flyout identical.
- Keyboard focus visible on sidebar items, modal inputs and results, pipeline stages, buttons and selects. Reduced motion confirmed (`animate-pulse` → `none`).
- Status and role chip contrast: 5.7:1 to 19.7:1.
- Note: a dev server started before this change keeps the old Tailwind config cached. Restart `npm run dev` to see the new font.

### Remaining for UI-3 / UI-4
- Page-level buttons, tabs, inputs and selects still use inline purple and indigo styles (dashboard hero, Calendar tabs, "Open Writing Studio", etc.).
- Recharts colours, KPI strip, eyebrow labels, Dashboard panel grouping, My Work card borders by status.
- Workspaces (Writing Studio, Review Studio, media) apart from the Writing Studio status chip.

## UI Retheme UI-1: Foundation (Status: COMPLETE; approved, UI-2 built on it)

Visual-only. Reference: cool grey-blue canvas, frosted panels, near-white cards, near-black active states.

### Precondition gate (04 November 2026, before any edit)
- `npm install` clean; `npm run typecheck` 0 errors; `npm run build --workspace=@mmp/web` clean.
- `@mmp/api` 584 passed (35 files); `@mmp/web` 109 passed (16 files). Total 693, 0 failures.

### Findings that differ from UI.md (VERIFY items resolved)
1. **Plus Jakarta Sans is not rendering.** `index.html` puts Tailwind `font-sans` on `<body>`; Tailwind's default `font-sans` is the system stack and, as a utility, overrides the `@layer base` body rule. Computed font on every screen: `ui-sans-serif, system-ui, …` (Segoe UI on Windows). Not changed in UI-1; needs a decision because the fix also changes header typography.
2. **FullCalendar is not a dependency.** The calendar month grid is custom markup in `CalendarPage.tsx`. UI.md §3.3 is wrong.
3. **Recharts** is used only in `pages/team/WorkerProfilePage.tsx`.
4. **Status colours are not in `@mmp/shared`.** The shared package maps labels only; colours are duplicated per page (`CalendarPage.tsx:56` `STATUS_COLORS`, `TrackerTab.tsx:78` `STAGE_STATUS_COLORS`, `ClipCard.tsx:138`, `PipelineStepper.tsx:53-86`, `TeamDashboardPage.tsx:231`). Role badges: `ProfileView.tsx:386`.
5. **No shared Button, Tabs, Input, Select, Modal, Table, StatusChip, RoleBadge or KPI component exists.** All inline Tailwind. Shared components that do exist: `Avatar`, `PipelineStepper`, `GlobalFilterBar` (used only by `TeamDashboardPage`).
6. **No app footer exists.** The only `<footer>` is the Writing Studio status bar (`WritingStudioStatusBar.tsx:37`, opaque, unchanged). No `.shell-footer` was created.
7. UI.md §1.2 glass values did not match code (panel 0.75 vs 0.7, card 0.82/20-24px vs 0.78/18px, modal 0.95 vs 0.88, pill track slate vs white).
8. `.glass-*` rules are unlayered and come after `@tailwind utilities`, so they override same-specificity utilities beside them (`glass-card rounded-2xl` renders at the glass radius). Precedence kept to limit churn.
9. Accent debt for UI-2–4: ~1,215 purple/indigo/violet utility uses and 116 hard-coded `#7a6af6`.

### Changes
- `apps/web/src/index.css`: `:root` tokens (`--ui-*`, radii, shadows, `--shell-surface`); flat canvas on `body`; `.shell-header`, `.shell-sidebar`, `.shell-popover`, `.shell-menu` hold the old shell look (opaque `#F8F9FF` measured from the old rendered pills); `.glass-panel/.glass-card/.glass-modal/.glass-pill-container/.pill-active` restyled in place; card hover is colour-only and only on clickable cards (no lift); reduced-motion guard.
- `apps/web/tailwind.config.js`: `ui-*` colours (alpha-capable), `rounded-ui-panel/card/control`, `shadow-ui-panel/card/modal`.
- `apps/web/index.html`: removed `bg-slate-50` from `<body>` (it overrode the canvas colour).
- `components/Layout.tsx`: header pills and hanging tab `glass-panel` → `shell-header`; tab corner fills → `var(--shell-surface)`; sidebar → `shell-sidebar`. Class names only.
- `components/NotificationCenter.tsx` → `shell-popover`; `components/UserMenuDropdown.tsx` → `shell-menu` (header flyouts frozen).
- `components/NotificationToast.tsx`, `pages/chat/EmojiPicker.tsx`: `glass-panel` → `glass-modal` (overlays need the opaque top-layer surface to stay legible).
- Removed element: the white 1px outline on every `.glass-card` (now transparent, same box size).

### Verification
- Typecheck 0 errors; web build clean; API 584 passed, web 109 passed (693, 0 failures). No tests changed.
- Header pixel check vs baseline at 1440/768/360 on Dashboard, Calendar, Reports, Team: surfaces within 2 RGB units, text and icons identical. Zero horizontal overflow at all 12 captures.
- Contrast: `--ui-muted` 5.7:1 on card, 4.8:1 on canvas; `--ui-blue` 2.4:1 and `--ui-coral` 3.1:1 on card, so not for text.

### Remaining gaps (expected, later phases)
- Page sections that use inline `bg-white` instead of `.glass-card` (most of Dashboard) are still white; calendar day cells are white inside near-white cards. UI-3.
- Purple primary buttons, eyebrow labels and decorative "Section 1 •" numbering remain. UI-2/UI-3.

## Phase PE: Profile Edit, Mobile OTP Verification & Mandatory Welcome Step Removal (Status: COMPLETE)

### Precondition & Final Verification Counts (Verified 03 November 2026)
- **Database Baseline:** 13 canonical users verified in MongoDB.
- **`npm install`:** Clean install, strictly 0 new npm dependencies.
- **`npm run typecheck`:** PASSED cleanly (**0 TypeScript errors** across `@mmp/shared`, `@mmp/api`, and `@mmp/web`).
- **`npm run build`:** PASSED cleanly across all workspaces:
  - `@mmp/shared`: Built cleanly.
  - `@mmp/web`: Vite production bundle generated cleanly in 12.93s.
- **Test Suite Results:**
  - `@mmp/api`: **583 tests passed across 35 test files (100% green)**, including all 9 tests in `apps/api/test/phone_otp_profile.test.js`, 34 tests in `apps/api/test/profile_and_settings.test.js`, and 16 tests in `apps/api/test/team_profile_api.test.js`.
  - `@mmp/web`: **109 tests passed across 16 test files (100% green)**.
  - Total: **692 tests passing, 0 failures**.

### Key Deliverables & Changes Completed
1. **Mandatory Welcome Setup Gate Removed:**
   - Deleted the onboarding blocker in `RootRedirect` (`apps/web/src/App.tsx`) that formerly forced uncompleted profiles to `/welcome`. Authenticated users now transition directly into their home/workspace (`/my-work` or `/dashboard`).
   - Route `/welcome` redirects to `/profile`.
2. **Official Email Security (Admin-Only Modification):**
   - Registered email address is strictly locked against modification by non-admin users.
   - User profile update schema (`profileUpdateSchema` in `@mmp/shared`) excludes `email` to block unauthorized payload attempts.
   - Profile UI displays a clear 🔒 lock badge and notice explaining that official email changes require Administrator intervention.
   - Administrators retain the capability to adjust user emails via `PATCH /api/team/:id`.
3. **SMS OTP Service for Mobile Phone Verification:**
   - Dedicated `PhoneVerification` model (`apps/api/src/modules/profile/phoneVerification.model.js`) storing cryptographically secure 6-digit OTPs with 10-minute expiry and rate-limiting safeguards.
   - Added `POST /api/me/phone-otp/send` and `POST /api/me/phone-otp/verify` endpoints.
   - When a user modifies their mobile number, an OTP verification token (`phoneVerificationToken`) is required before `PATCH /api/me/profile` allows the update.
   - Updated `Person` schema to record `phoneVerified` and `phoneVerifiedAt`.
4. **Standard, High-Quality Profile UI:**
   - Prominent "Edit Profile" action for self-view and administrators on `/profile` and `/team/:id`.
   - Comprehensive Edit Profile modal featuring:
     - Avatar crop trigger integration (`AvatarCropModal`).
     - Full legal name and preferred name / nickname inputs.
     - Official locked email field with security notice.
     - Mobile phone input with integrated OTP request, 6-digit verification code field, feedback alerts, and countdown resend timer.
     - WhatsApp number with "Same as mobile number" sync checkbox.
     - Bio / About textarea with dynamic 500-character counter.
     - Interactive chip managers for Languages (max 5) and Skills (max 10).
     - Verified phone badge and official email indicators in profile header cards.

---

## Phase TP: Team Directory and Worker Profile (Status: COMPLETE)

### Precondition & Final Verification Counts (Verified 03 November 2026)
- **Database Seed:** Verified clean re-seed with 13 canonical users; all 13 canonical credentials authenticated via bcrypt.
- **`npm install`:** Clean install, strictly zero new npm dependencies.
- **`npm run typecheck`:** PASSED cleanly (**0 TypeScript errors** across `@mmp/shared`, `@mmp/api`, and `@mmp/web`).
- **`npm run build`:** PASSED cleanly across all workspaces:
  - `@mmp/shared`: tsup ESM/CJS/DTS build success.
  - `@mmp/web`: Vite production bundle generated cleanly (built in 17.00s).
- **Final Test Counts:** **683 tests passed across 50 test files (100% green, 0 failures)**:
  - `@mmp/api`: **574 tests passed across 34 test files** (including 16 tests in `apps/api/test/team_profile_api.test.js`).
  - `@mmp/web`: **109 tests passed across 16 test files** (including 4 tests in `apps/web/src/pages/team/__tests__/TeamProfileSuite.test.tsx`).
  - Monorepo Total: **683 passed tests, 0 failures (100% green)**.

### Architecture & Key Deliverables Completed (Phase TP)
1. **Team Directory (`/team`):**
   - Mounted at `/team` and added to main navigation for `admin`, `creative_head`, `sm_manager`, and `executive`.
   - Comprehensive directory list displaying avatar, name (preferred name first), role, job role, department, status, load % & band, 'Now' deliverable indicator, and active counts (in progress, waiting for approval, late).
   - Filter bar: search, role, department, status, load band, and has late work only toggle.
   - **Strict Whitelist Sorting:** Limited strictly to `name`, `department`, `jobRole`, `load`. Strictly zero ranking/sort on performance, speed, or ratings.
2. **Polymorphic Worker Profile (`/team/:id` and `/profile`):**
   - Unified component displaying member profile to leadership at `/team/:id` and to the worker themselves at `/profile`.
   - **Worker Transparency Notice:** Prominently alerts workers on self-view: *"Your work history, timings and ratings are visible to the Admin, Creative Head, SM Manager and Executive."*
   - **Anti-Harvesting Isolation:** `team_member` attempting to access `/team/:otherId` receives **HTTP 404 Not Found**.
   - **Executive Privacy Redaction:** Contact details (`email`, `phone`, `whatsappNumber`) are stripped/null for `executive` viewers.
   - **KPI Strip & 3-Rating Threshold:** Displays load & band, in progress, waiting, late, on-time rate, and average rating. Average rating is **strictly hidden until $\ge 3$ ratings exist**, displaying a confidentiality notice otherwise.
   - **Global Date Range Control:** Presets for 7d, 30d, 90d, this month, last month.
3. **Six Profile Tabs:**
   - **Overview:** Right Now active deliverables with live elapsed work time, Next Up queued deliverables with due dates, 8-Week load trend chart (`recharts`), work breakdown by step type & calendar, skills & preferences, plus operational summary for non-worker roles.
   - **Work:** Filterable assigned deliverable steps with expandable timeline traces (`assignedAt`, `unlockedAt`, `startedAt`, `submittedAt`, `decisionAt`, `approvedAt`, `postedAt`), revision rounds, and paused interval logs.
   - **Performance:** Individual craftsmanship metrics (on-time rate, average days late, first-pass approval rate, revision rate, average work time by step type, waiting to start, approval wait, blockers raised count & duration), monthly output trend chart, and previous period comparison deltas. Anti-ranking guarantee notice.
   - **Ratings:** Feedback summary, star score distribution, and constructive review feedback comments ($\ge 3$ threshold enforced).
   - **Activity:** Person's domain operational events feed (assignments, starts, submissions, decisions, step comments; strictly zero chat content or stats).
   - **Changes:** Audit log of modifications to `jobRole`, `departmentId`, `workPreferences`, and `weeklyCapacityHours` (who, when, old, new). Visible **only to `admin` and `creative_head`**.
4. **Role Action Modals:**
   - Reassign Steps modal (`admin`, `creative_head`, `sm_manager`).
   - Edit Operational Details modal (`admin`, `creative_head`).
   - Administrative controls: Suspend/Reactivate, Reset password, Force logout (`admin` only). Executive has zero mutation buttons.
5. **Specification Documentation:**
   - [`docs/TEAM_PROFILE.md`](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/docs/TEAM_PROFILE.md) authored as single source of truth for Team Directory and Worker Profile.
   - [`docs/METRICS.md`](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/docs/METRICS.md) updated with 8-week load trend formula.

---

## Phase IT1: Individual Tracking and Timing from Each Worker's Start (Status: COMPLETE)

### Precondition & Final Verification Counts (Verified 02 November 2026)
- **`npm install`:** Clean install, strictly zero new npm dependencies.
- **`npm run typecheck`:** PASSED cleanly (**0 TypeScript errors** across `@mmp/shared`, `@mmp/api`, and `@mmp/web`).
- **`npm run build`:** PASSED cleanly across all workspaces:
  - `@mmp/shared`: tsup ESM/CJS/DTS build success.
  - `@mmp/web`: Vite production bundle generated cleanly (built in 24.58s).
- **Final Test Counts:** **663 passed tests, 0 failed across 48 test files**:
  - `@mmp/api`: **558 passed tests across 33 test files** (including 8 tests in `apps/api/test/individual_tracking_and_timing.test.js`).
  - `@mmp/web`: **105 passed tests across 15 test files** (including `apps/web/src/pages/work/WorkerIndividualTiming.test.tsx`).
  - Monorepo Total: **663 passed tests, 0 failures (100% green)**.

### Architecture & Key Deliverables Completed (Individual Tracking and Timing)
1. **Timestamping per Stage and Round:**
   - Work items track timestamps: `unlockedAt`, `assignedAt`, `startedAt`, `submittedAt`, `decisionAt`, `changesRequestedAt`, `resubmittedAt`, `approvedAt`, `postedAt`.
   - `intervals` log array tracking paused intervals (`blocked`, `pending`) with `{ kind, startedAt, endedAt, reason, note }`.
   - `rounds` array capturing each revision cycle `{ roundNumber, startedAt, submittedAt, decisionAt, outcome, intervals }`.
2. **Start Precondition Guard (`MUST_START_BEFORE_SUBMIT`):**
   - Workers cannot submit without starting. Submitting from `'Not Started'` without having started is rejected with HTTP 400 `MUST_START_BEFORE_SUBMIT`.
   - Transition to `'In Progress'` stamps `startedAt` and closes paused intervals.
   - Legacy records without timestamps display neutral dash (`'—'`).
3. **Shared Metrics Engine (`packages/shared` & `docs/METRICS.md`):**
   - `formatDuration(ms)` producing compact formatted strings: `'1d 4h'`, `'3h 20m'`, `'45m'`, `'0m'`, or `'—'`.
   - `calculateIndividualWorkMeasures(item, nowDate)` computing:
     - Waiting to start (`startedAt - unlockedAt`).
     - Net work time (gross round work time minus blocked and pending periods, summed across rounds).
     - Approval wait (`decisionAt - submittedAt`).
     - Late by (calendar days between submission date and step due date).
4. **Worker Screens (Removal of Shared Clocks & Countdowns):**
   - Removed shared countdown clocks, time-of-day deadlines, and derivations from publish date on worker views.
   - Workers see their step due DATE only.
   - Once started, workers see elapsed individual work time (`"Working for 2h 15m"` excluding blocked/pending time).
   - After submission, workers see their work time and approval wait.
5. **Per-Person Work View (Drawer & Full Page):**
   - Implemented `PersonWorkHistoryDrawer` and `PersonWorkHistoryView`, mounted at route `/team/members/:id/work` and drawer on Team Load and Content Flow Tracker.
   - Scoped access: elevated roles can view any member; `team_member` can only view their own history (HTTP 403 otherwise).
   - Sections: Now, Next (locked/not started with due dates), Done (last 30 with individual metrics).
   - Interactive Step Timeline modal breaking down each round, pause intervals, and timestamps.
   - Neutral summary: completion count, on-time rate, average work time by step type, average approval wait, revision count. Strictly zero performance rankings.
6. **Content Flow Tracker Timing Columns:**
   - Added Waiting, Work Time, Approval Wait, and Late by columns to Tracker.
   - Row click opens step timeline modal.
   - Worker view scoped to their own stage items.
7. **Reports & Non-Ranked Alphabetical Digest:**
   - Creative Production Report: added average waiting to start and average work time per step type.
   - Team Performance Digest: members listed strictly alphabetically with individual work metrics (zero ranking or speed-based ordering).

---

## Phase SD1: Step Deadlines in the Plan Row Form (Status: COMPLETE)

### Precondition & Final Verification Counts (Verified 02 November 2026)
- **`npm install`:** Clean install, strictly zero new npm dependencies.
- **`npm run typecheck`:** PASSED cleanly (**0 TypeScript errors** across `@mmp/shared`, `@mmp/api`, and `@mmp/web`).
- **`npm run build`:** PASSED cleanly across all workspaces:
  - `@mmp/shared`: tsup ESM/CJS/DTS build success.
  - `@mmp/web`: Vite production bundle generated cleanly (built in 18.33s).
- **Final Test Counts:** **654 passed tests, 0 failed across 46 test files**:
  - `@mmp/api`: **550 passed tests across 32 test files** (including 9 tests in `apps/api/test/step_deadlines_plan_form.test.js`).
  - `@mmp/web`: **104 passed tests across 14 test files** (including 6 tests in `apps/web/src/pages/calendar/CalendarTabs.test.tsx`).
  - Monorepo Total: **654 passed tests, 0 failures (100% green)**.

### Architecture & Key Deliverables Completed (Step Deadlines in the Plan Row Form)
1. **Dynamic Main Date Label & Pipeline Selection:**
   - Main date label dynamically displays **"Publish date"** for deliverables that go live (`Reel`, `Static Post`, `Carousel Post`, `Story`) and **"Needed-by date"** for internal design types (`Flyer`, `Poster`, `Brochure`, `Banner`, `Document`, `Merchandise`).
   - Retained optional `postingTime` ("Publish time") input field.
2. **Dynamic Steps Section & Pipeline Variants:**
   - Reels include interactive toggles for `Needs script` (adds Script stage) and `Needs shoot` (adds Shoot stage; when toggled off, renders a required `Source video link` URL field). Always includes Edit and Post stages.
   - Design types include Content and Design stages; Post stage included only for postable types.
   - The Post stage line displays the assigned posting owner and is pinned to the publish date.
3. **Autofill Deadlines & Suggested Offsets ($F - \text{offset}$):**
   - Implemented standard backwards calendar day offsets from publish/needed-by date $F$:
     - **Reel with Script & Shoot:** Script $F-8$, Shoot $F-5$, Edit $F-2$, Post $F$.
     - **Reel with Shoot only:** Shoot $F-5$, Edit $F-2$, Post $F$.
     - **Reel with Edit only:** Edit $F-2$, Post $F$.
     - **Postable Design:** Content $F-5$, Design $F-2$, Post $F$.
     - **Non-postable Design:** Content $F-5$, Design $F-2$.
   - Interactive date pickers for each stage with dynamic offset hint chips (`5 days before publish`, `On publish date`).
   - Manual override tracking: editing a date sets `dueDateSource: 'manual'` and displays a `'Set by you'` badge. When $F$ is updated, manual deadlines are preserved while auto-deadlines are cleanly recalculated.
4. **Suggested Owners & Work Preferences:**
   - Autofills owners based on lowest workload and stage qualification (`workPreferences`), tagging with reason badges (`Work preference: <Stage>`, `Load: <Pct>%`, or `'Set by you'`).
   - Graceful fallback when no team member holds a preference: marks select with warning banner `'No available person with this role; assign manually'`.
   - Permitted SM Managers and Admins to be assigned as posting owners without triggering worker work preference mismatch.
5. **Real-Time Row Form Validation & Submit Guards:**
   - Blocks invalid inputs with clear messages: past dates, deadlines $> F$, out-of-order stage sequence (Script $\ge$ Shoot $\ge$ Edit; Content $\ge$ Design), missing source video on Reels without shoot, and unqualified owner selections.
   - Tight buffer warning highlighted when last creation stage is due $\ge F-1$.
   - Form Save/Submit button is disabled while validation errors exist.
6. **Plan Grid & Import Enhancements:**
   - Plan rows table includes a **Steps** column displaying step avatar chips with deadline badges. Clicking any chip opens the Edit Plan Row modal.
   - 23-column standard Excel import template downloaded via `GET /api/calendar-plans/template/excel`.
   - Preview import calculates blank deadlines ($F - \text{offset}$) and suggests owners, tagging them in the preview table.
7. **Calendar Visibility:**
   - Calendar month view displays both stage deadlines (`${stageKey} due: <topic> (<owner>)`) and live publish events (`Publish: <topic>`).
   - Scoped visibility: workers view only their assigned stage items, while managers/admins view all events.

---

## Phase CC1: Creative Calendar & Multiple Calendars (Status: COMPLETE)

### Precondition & Final Verification Counts (Verified 02 November 2026)
- **`npm install`:** Clean install, strictly zero new npm dependencies.
- **`npm run typecheck`:** PASSED cleanly (**0 TypeScript errors** across `@mmp/shared`, `@mmp/api`, and `@mmp/web`).
- **`npm run build`:** PASSED cleanly across all workspaces:
  - `@mmp/shared`: tsup ESM/CJS/DTS build success.
  - `@mmp/web`: Vite production bundle generated cleanly.
- **Final Test Counts:** **644 passed tests, 0 failed across 45 test files**:
  - `@mmp/api`: **541 passed tests across 31 test files** (including 11 tests in `apps/api/test/creative_calendar_multical.test.js`).
  - `@mmp/web`: **103 passed tests across 14 test files**.
  - Monorepo Total: **644 passed tests, 0 failures (100% green)**.

### Architecture & Key Deliverables Completed (Creative Calendar & Multiple Calendars)
1. **Renaming & Scope Consistency:**
   - Renamed "Monthly Marketing Calendar", "Marketing Calendar", and "SM Calendar" to "Creative Calendar" across navigation, headers, breadcrumbs, notifications, emails, docs, rules, and OpenAPI descriptions.
   - Renamed report from "Weekly Marketing Report" to "Weekly Creative Report" (and digest job to "Weekly Creative Executive Digest").
   - Product name kept strictly untouched.
2. **Multiple Calendars Support (5 Fixed Calendars):**
   - Added stable calendar keys and visual palette in `@mmp/shared`:
     - `sm` (SM) - Violet
     - `sales` (Sales Team) - Emerald
     - `ads` (Ads Team) - Amber
     - `academics_management` (Academics and Management) - Sky
     - `other` (Other) - Slate
   - `CalendarPlan` model updated with required `calendar` field and compound index `{ calendar: 1, periodStart: 1, periodEnd: 1 }`.
   - Propagated `calendar` to `ContentPiece` and `WorkItem`.
   - Removed legacy `forTeam` row field and its import column.
3. **Plan Creation Wizard & Duplicate Period Blocking:**
   - 3-step wizard in `PlansTab.tsx`:
     - Step 1: "Which calendar is this for?" (5 calendar selection cards with descriptions & colors).
     - Step 2: "Plan Type" (Monthly or Individual work).
     - Step 3: Details form with dynamic default title `<Calendar Name> <Month Year>` (editable).
   - Period overlap validation: scoped per `{ kind: 'monthly', calendar }`. Exact duplicate start/end period on the same calendar is strictly blocked with HTTP 400 `EXACT_DUPLICATE_PERIOD`. Partial overlap surfaces an advisory warning `OVERLAPPING_PERIOD`.
4. **Individual Work Management:**
   - 1-row plan of kind `individual`.
   - Dedicated "Add individual work" button in Creative Calendar and Plans views.
   - Moving calendar via `PATCH /api/calendar-plans/:id/calendar`: Allowed freely during Draft or Changes requested; once approved, restricted to SM Manager and Admin only. Emits `plan.calendar_moved` ActivityEvent and notifies leadership.
5. **Creative Calendar UI & Filtering:**
   - Top selector bar in `CalendarPage.tsx` supporting: All, SM, Sales Team, Ads Team, Academics and Management, Other.
   - Persistent synchronization with URL query parameter `?calendar=`.
   - Month, Plans, and Content Flow Tracker tabs filter seamlessly by selected calendar.
   - Deliverables and timeline chips styled with calendar-specific colors.
   - Worker scoping preserved: Workers only see their own assigned stage items on the calendar.
6. **Data Migration Script (`scripts/migrate-calendars.js`):**
   - Safe, idempotent migration script with dry-run default, local database enforcement, external JSON backup export to temporary directory, and rollback mechanism.
   - Assigns `calendar: 'sm'` to existing plans and pieces and unsets deprecated `forTeam`.
   - Dry-run tested and verified.

---

## Phase CH2: Share to Chat, Media Cards, Access Grants, and Chat Polish (Status: COMPLETE)

### Precondition & Final Verification Counts (Verified 01 November 2026)
- **`npm install`:** Clean install, strictly zero new npm dependencies.
- **`npm run typecheck`:** PASSED cleanly (**0 TypeScript errors** across `@mmp/shared`, `@mmp/api`, and `@mmp/web`).
- **`npm run build`:** PASSED cleanly across all workspaces:
  - `@mmp/shared`: tsup ESM/CJS/DTS build success in 3.08s (`dist/index.d.ts` 123 KB).
  - `@mmp/web`: Vite production bundle generated in 14.85s (2215 modules transformed, 0 bundle errors).
- **Final Test Counts:** **637 passed tests, 0 failed across 44 test files** (+22 tests in this phase):
  - `@mmp/api`: **534 passed tests across 30 test files** (+17 tests in `apps/api/test/chat_share_polish.test.js` covering approved-only gating, destination channel membership verification, ownership checks, grant creation, signed HMAC streaming/download, revocation cutoff, and submission approval atomic sharing).
  - `@mmp/web`: **103 passed tests across 14 test files** (+5 tests in `apps/web/src/pages/__tests__/ChatSharePolish.test.tsx` verifying channel population, snapshot preview, custom note submission, inline video player modal, and real-time revoked state transition).
  - Monorepo Total: **637 passed tests, 0 failures (100% green)**.

### Architecture & Key Deliverables Completed (Share to Chat & Chat Polish)
1. **Scoped ShareGrant Model (`apps/api/src/modules/chat/shareGrant.model.js`):**
   - Implemented `ShareGrant` schema: `{ mediaItem, channel, message, grantedBy, revokedAt, isRevoked }`.
   - Indexes on `{ channel: 1, isRevoked: 1 }` and `{ mediaItem: 1 }`.
2. **Backend Endpoints & Access Control (`apps/api/src/modules/chat`):**
   - `POST /api/chat/share`: Strict role checking (asset owner, creative_head, sm_manager, admin). Status must be approved. Sharer must be a member of destination channel. Executives blocked. Generates `ChatMessage` of kind `media_share` with snapshot metadata.
   - `GET /api/chat/shared-asset/:grantId`: Verifies requester channel membership; ensures grant is not revoked (HTTP 403 `SHARE_REVOKED`). Signs short-lived 15-minute download/stream URL (`token` & `expires`). Leaks zero review comments, ratings, or pipeline internals. Supports `?download=1` direct streaming header.
   - `POST /api/chat/share/:grantId/revoke`: Sharer, creative_head, or admin sets `revokedAt`. Emits revocation and transforms card to revoked state.
   - Atomic approval sharing: `approveWithRating` supports `alsoShareToTeamChat: true`, creating chat share within the same transaction.
3. **Frontend Workspaces & Polish (`apps/web/src`):**
   - `ShareToChatModal`: Integrated in Shoot, Edit, and Design workspaces (`ClipCard`, `MediaThread`, `DesignWorkspace`, `EditWorkspace`) and Review Studio (`ReviewStudioPage`).
   - `MediaCardPlayer`: Inline media preview with play modal, direct signed download link, approved badge, owner attribution, note display, and role-gated "Unshare" button with instantaneous revoked notice.
   - "Shared media" right drawer tab in `ChatPage.tsx` listing all active shared deliverables with scroll-to-message navigation.
   - Review Studio decision bar includes `[ ] Also share to Team chat` checkbox for Creative Head approving final cut.
   - Consistent UI standards adhered to: responsive layout, smooth scrolling, reserved image heights to prevent layout jumps, and accessible contrast.

---

## Phase CH1: Team Chat, Groups, Direct Messages, and Real-Time Socket Architecture (Status: COMPLETE)

### Precondition & Final Verification Counts (Verified 29 October 2026)
- **`npm install`:** Clean install, 0 dependency changes, strictly zero new npm packages added.
- **`npm run typecheck`:** PASSED cleanly (**0 TypeScript errors** across `@mmp/shared`, `@mmp/api`, and `@mmp/web`).
- **`npm run build`:** PASSED cleanly:
  - `@mmp/shared`: tsup ESM/CJS/DTS generated in 3.30s.
  - `@mmp/web`: Vite production bundle generated in 12.22s (`dist/assets/ChatPage-Cc5Sbq-A.js`, 2214 modules transformed).
- **Final Test Counts:** **615 passed tests, 0 failed across 42 test files** (+44 new tests):
  - `@mmp/shared`: TypeScript contracts & Zod schemas built into package bundle.
  - `@mmp/api`: **517 passed tests across 29 test files** (+33 tests in `apps/api/test/chat_system.test.js`, updated permission snapshots in `executive_role.test.js`, `permissions.test.js`, `scope_reset_r2.test.js`).
  - `@mmp/web`: **98 passed tests across 13 test files** (+11 tests in `apps/web/src/pages/__tests__/ChatSuite.test.tsx`).
  - Monorepo Total: **615 passed tests, 0 failures (100% green)**.

### Architecture & Key Deliverables Completed
1. **Source of Truth Specification (`docs/CHAT.md` & Rules):**
   - Wrote comprehensive master specification in `docs/CHAT.md` and `haca-forge/docs/CHAT.md`.
   - Updated `.agent/rules/` files (`00-project-context.md`, `00-scope-and-roles.md`, `01-engineering-rules.md`, `03-business-rules.md`) strictly keeping all files under 8,000 characters.
   - Updated `docs/BUILD_PLAN.md` and `docs/OPEN_QUESTIONS.md`.
2. **Channel Model & Management (`apps/api/src/modules/chat`):**
   - **Team Chat:** Singleton system channel (`general-team`). Automatically joins all active users upon activation; suspended/deactivated users lose access immediately. Immutable (cannot be renamed, archived, or left). Executive users are read-only members.
   - **Groups:** Created by `creative_head`, `sm_manager`, and `admin` (`chat.group.create`). Owner controls membership and group rename/archive; members can leave; owner must transfer ownership or archive before leaving; admin can manage any group. Archived groups become read-only and are listed under Archived.
   - **Direct Messages (DMs):** 1:1 private channels between any two active users who are not executives. Strictly private from admin inspection; zero group DMs.
3. **Messages, Rich Interactions & Media Security:**
   - Text limit: 4,000 characters; Unicode emoji picker built-in (84 emojis across 4 categories with zero npm dependencies); @mentions with autocomplete (`@everyone` restricted to leaders/admin).
   - Quoted replies, 24-hour edit window (`[edited]` flag), deletion placeholders (`"Message deleted"`), admin deletion logging in `ActivityEvent`.
   - 6 fixed reactions (👍, ❤️, 😂, 🎉, 👀, ✅), up to 10 pinned messages per channel.
   - Attachments: Images ($\le 20$ MB), Documents ($\le 25$ MB), Video ($\le 100$ MB) with max 5 files per message; stored in unguessable UUID directory paths with filename sanitization.
   - Plain text links (no preview scraping); read receipts (`Seen by N` for groups, double-tick for DMs), unread dividers, real-time typing indicators, jump-to-latest button, infinite scroll history (50 per page), in-channel and cross-channel message search, deep links (`/chat/<channelId>?m=<messageId>`).
4. **Real-Time Socket.io Architecture:**
   - Authenticated handshake via JWT; database membership check on room join (`chat:join`) and every emit.
   - Socket events: `chat:message:new`, `chat:message:edited`, `chat:message:deleted`, `chat:reaction:toggled`, `chat:pin:toggled`, `chat:typing`, `chat:read`.
   - Optimistic message sending with retry UI.
5. **Scoped "Share to Chat" (`ShareGrant` Model):**
   - Only approved outputs (clips, final cuts, design images/PDFs, documents) can be shared from workspaces, Review Studio, and clip cards by output owner, `creative_head`, `sm_manager`, or `admin`.
   - Scoped `ShareGrant`: grants channel members read-only access to view and download *that asset only*; upstream pipelines, review comments, ratings, and steps remain private.
   - Unshare revokes grant immediately, showing `"This asset is no longer shared in this channel. Access was revoked."`
   - Creative Head Review Studio decision bar includes optional `[ ] Also share to Team chat` checkbox during approval.
6. **Zero Surveillance Rule Strictly Enforced:**
   - No leaderboards, message volume metrics, or individual chat ranking reports anywhere in the application.

---



### Precondition Verification & Baseline Counts (Verified 29 October 2026)
- **`npm install`:** PASSED cleanly (`up to date, audited 780 packages in 35s`, 0 install errors).
- **`npm run typecheck`:** PASSED cleanly (0 TypeScript errors across `@mmp/shared`, `@mmp/api`, and `@mmp/web`).
- **`npm run build`:** PASSED cleanly:
  - `@mmp/shared`: tsup ESM/CJS/DTS compiled in 3.79s.
  - `@mmp/web`: Vite production bundle compiled in 24.36s (2204 modules transformed).
- **Initial Baseline `npm test`:** **521 passed tests, 0 failed across 38 test files**:
  - `@mmp/shared`: No tests needed (typings and Zod schemas).
  - `@mmp/api`: **450 passed tests across 27 test files** (0 failures).
  - `@mmp/web`: **71 passed tests across 11 test files** (0 failures).
  - Total: **521 passed tests, 0 failed**.
- **`npm run lint`:** References `eslint .`; eslint is not present in devDependencies per the project's zero-new-dependencies constraint (documented in previous phases).

### Final Implementation & Verification Counts
- **`npm run typecheck`:** PASSED cleanly with **0 errors** across all workspaces (`@mmp/shared`, `@mmp/api`, `@mmp/web`).
- **`npm run build`:** PASSED cleanly in 24.52s across all workspaces.
- **Final `npm test`:** **571 passed tests, 0 failed across 40 test files** (+50 new tests):
  - `@mmp/shared`: No test runner required (pure schemas & types).
  - `@mmp/api`: **484 passed tests across 28 test files** (+34 in `test/profile_and_settings.test.js`).
  - `@mmp/web`: **87 passed tests across 12 test files** (+16 in `ProfileSettingsSuite.test.tsx`).
- **Zero New Dependencies:**
  - Standard HTML5 2D Canvas was used to build the responsive client-side image cropper (`<AvatarCropModal />`), adhering strictly to the constraint of zero external cropping dependencies.
- **Ratings & Feedback Integration:**
  - `<RatingsFeedbackSection>` component integrated on `ProfileView.tsx` directly underneath the role panel slot, displaying summary rating stats, distribution bars, monthly trends, and teammate feedback.

### Architecture & Key Deliverables Completed
1. **Data Model Extensions (`Person` / `User` & `Session`):**
   - Added profile attributes: `avatarUrl`, `avatarStorageId`, `preferredName`, `phone` (E.164 validated), `whatsappNumber`, `languages` (up to 5), `about` (up to 200 chars), `skills` (up to 10 tags <= 30 chars), `preferences` (`startPage`, `dateFormat`, `timeFormat`, `weekStart`), `notificationPrefs` (category switches: `mySteps`, `approvalsRevisions`, `messagesComments`, `deadlinesOverdue`, `planUpdates`, `system`), `profileCompletedAt`, `lastLoginAt`.
   - New `Session` model tracking active sign-ins (`deviceLabel` from user agent, SHA-256 `ipHash`, `refreshTokenFamily`, `refreshTokenHash`, `lastUsedAt`, `revokedAt`).
2. **Backend Services & Strict Endpoints (`apps/api`):**
   - Strictly validates all payloads via Zod (`.strict()`), disallowing unauthorized modifications to `role`, `email`, `department`, `jobRole`, `capacity`, or unrecognized properties.
   - Mounted endpoints: `GET /api/me/profile`, `PATCH /api/me/profile`, `POST /api/me/avatar` (png/jpg/webp <= 5MB, old file deleted), `DELETE /api/me/avatar`, `GET /api/me/settings`, `PATCH /api/me/settings`, `POST /api/me/password` (min 8 chars, 1 uppercase, 1 digit, different from current, rate limited with mandatory security alert email), `GET /api/me/sessions`, `DELETE /api/me/sessions/:id`, `POST /api/me/sessions/revoke-others`, `POST /api/me/change-request` (notifies all active admins & records `ActivityEvent`), `GET /api/people/:id/profile` (strict contact masking; workers restricted to teammates sharing content pieces), `PATCH /api/people/:id/basic-info` (admin only), `DELETE /api/people/:id/avatar` (admin only), `POST /api/me/welcome` (first login completion).
   - `ActivityEvent` audit records created with field names only (values never recorded).
   - In-app and email notification suppression respects user notification switches while security alerts are non-suppressible.
3. **Frontend Components & Pages (`apps/web`):**
   - `<Avatar />`: Universal component (sizes `xs`, `sm`, `md` [40px], `lg`, `xl`) with initials fallback, deterministic ID-derived accessible gradient, and lazy loading. Completely removed online presence dots.
   - `<AvatarCropModal />`: Canvas circular crop modal with zoom slider, drag pan, and preview.
   - `<UserMenuDropdown />`: Compact top-nav dropdown with "View profile", "Settings", and "Sign out".
   - `<ProfileView />`: Header card, edit/discard about form with character counter and dirty-state warning, read-only work details with change request modal, and 5-variant role panels:
     - `admin`: Pending access requests link & team distribution by role.
     - `creative_head`: Stages waiting approval link & plans waiting review link.
     - `sm_manager`: Content pipeline status, stages needing owner count, and late items.
     - `executive`: Company operational throughput summary (read-only).
     - `team_member`: Active deliverables in flight, capacity workload band, and on-time rate.
   - `/profile`: Main profile route (`/account` and `/my-account` redirect to `/profile`).
   - `/settings`: Unified layout for all roles with tabs for Security (password change & active sessions list), Notifications (role-scoped category toggles), and Preferences (landing page, date/time format, week start).
   - `/welcome`: First-login profile completion wizard requiring name and phone.
   - `<ProfileDrawer />`: Slide-out teammate profile drawer with strict contact masking.
4. **Idempotent Migration Script:**
   - `scripts/migrate-profile-completed.js` created with dry-run mode, JSON backup, and rollback capabilities. Verified in dry run mode without database mutations.

---

## Phase WS3.2: Editor Workspace Video Player & Live Discussion Sync (Status: COMPLETE)
- **Problem Statement:**
  - In Editor's workspace (`/work/:id/workspace`), when an edited video was submitted and Creative Head requested revisions (`status: 'Feedback'`), the edited cut video player and live chat feedback stream were not displaying, leaving the workspace empty or trapped on the upload tab.
  - In read-only mode (when awaiting approval), editors and reviewers visiting the edit step fell through to a generic viewer rather than showing the rendered cut and live feedback thread.
- **Root Cause & Fixes:**
  1. **Read Mode Trap in `MediaWorkspacePage.tsx`:**
     - Previously, when `modeInfo.mode === 'read'`, only Shoot stage was handled and other stages fell through to `EarlierOutputsViewer`.
     - Fixed `MediaWorkspacePage.tsx` to render `EditWorkspace` with `readOnly={true}` when `stageKey === 'Edit'`, ensuring the cut player and live feedback are always accessible in read mode.
  2. **Tab Stuck on Upload & Video Player Resolution in `EditWorkspace.tsx`:**
     - `activeTab` was initialized based on `hasExistingCut` at initial mount. If props loaded asynchronously, `activeTab` stayed stuck on `'upload'`, which hid the video player and chat entirely.
     - Resolved `effectiveCutUrl` across `activeVideoUrl`, `propActiveVideoUrl`, `currentSubmission?.fileUrl`, `currentSubmission?.linkUrl`, `versions[0]?.fileUrl`, and `workItem.deliverableUrl`.
     - Added automatic tab sync to switch to `'cut'` whenever an existing cut is detected or when in `readOnly` mode.
     - In `activeTab === 'cut'`, rendered `<VideoPlayer url={effectiveCutUrl} ... />` whenever `effectiveCutUrl` is truthy, with a quick upload revised cut drawer underneath.
     - In `readOnly` mode, displayed a clean deliverable status banner and hid submission dropzones.
  3. **Backend `fileUrl` Persistence on `Submission` Model:**
     - Added `fileUrl: { type: String, default: '', trim: true }` to `submissionSchema` in `apps/api/src/modules/submissions/model.js` so local `/uploads/...` paths are directly stored and returned.
  4. **Creative Head Revision Notes in Live Discussion:**
     - Updated `requestRevision` in `apps/api/src/modules/submissions/service.js` to automatically create a `SubmissionComment` and broadcast `comment:new` over Socket.IO when a reviewer submits a revision note, ensuring feedback immediately appears in the editor's live chat stream.
     - Enhanced `isReviewer` detection in `EditWorkspace.tsx` to handle all creative roles and team member checks.
  5. **Performance & Infinite Loop Fix in React `useEffect`:**
     - Removed default parameter `[]` array instantiation in `propRevisionComments` and `propRawFootage` destructuring, and memoized comment updates to eliminate memory leaks and ensure rapid ~0.4s test execution.
- **Verification:**
  - Automated tests: **8/8 passed** in `Workspaces.test.tsx` (including dedicated video player, live discussion, and read-only tests).
  - API integration tests: **16/16 passed** in `workspaces_ws4_journeys.test.js` and **6/6 passed** in `review_studio_and_workspaces.test.js`.
  - Typecheck: `npm run typecheck` passed with 0 errors across `@mmp/shared`, `@mmp/api`, and `@mmp/web`.
  - Production build: `npm run build` completed successfully in 14.12s.
- **Precondition Verification & Baseline Counts:**
  - `typecheck`: Passed with 0 errors across `@mmp/shared`, `@mmp/api`, and `@mmp/web`.
  - `build`: Passed (`@mmp/shared` tsup ESM/CJS/DTS in 4.5s, `@mmp/web` Vite production bundle in 35.00s).
  - `test`: **477 passed tests, 0 failed** across entire monorepo:
    - API (`@mmp/api`): 426 passed tests across 25 test files.
    - Web (`@mmp/web`): 51 passed tests across 8 test files.
    - Total: 477 passed tests, 0 failed.
  - `lint`: npm run lint references eslint; dependencies strictly preserved per zero new dependencies constraint.
- **Root Cause & Resolution:**
  - Owner opening workspace during `Feedback` status was previously routed to read-only `view` mode instead of `edit` mode.
  - Fixed `getWorkspaceMode` logic in `@mmp/shared/src/index.ts` so step owner in `Feedback` or `In Progress` status correctly receives `mode: 'edit'`.
  - Added unit and integration test coverage across all role permutations.

## Phase WS3: Shoot Workspace: Clips, Per-Clip Feedback and Tools (Status: COMPLETE)
- **Precondition Verification & Final Results:**
  - Precondition baseline: 426 API tests, 51 Web tests (477 total passed).
  - Final tests: **514 passed tests, 0 failed** across entire monorepo:
    - API (`@mmp/api`): 450 passed tests across 27 test files (+21 in `media_and_shoot_workspace.test.js`, +3 in `local_uploads.test.js`).
    - Web (`@mmp/web`): 64 passed tests across 9 test files (+13 in `ShootWorkspaceSuite.test.tsx`).
    - Total: 514 passed tests, 0 failed.
  - `typecheck`: Passed with 0 errors across `@mmp/shared`, `@mmp/api`, and `@mmp/web`.
  - `build`: Passed (`@mmp/shared` tsup ESM/CJS/DTS in 4.5s, `@mmp/web` Vite bundle in 19.58s).
  - `dependencies`: **Zero new dependencies added.** Reused existing Multer package, Mongoose models, Zod, and Tailwind/Lucide ecosystem.
  - `storage`: Replaced the external client-side upload service with a dedicated local project upload engine (`apps/api/uploads/`), served statically via Express on `/uploads` and proxied through Vite, resolving HTTP 401 external credentials errors while preserving MongoDB `MediaItem` models and document references.

## Phase WS3.1: Creative Review Studio & Media Workspace Footage Display (Status: COMPLETE)
- **Problem Statement:**
  - After shooter uploaded footage clips and submitted the Shoot step for approval, Creative Head / Creative Manager opening Review Studio (`/feedback/review-studio`) saw a dark card displaying only the raw string text `"Clips submitted for review"` instead of the uploaded footage clips.
- **Root Cause:**
  1. `detectViewerType(sub)` in `ReviewStudioPage.tsx` checked only `sub.fileUrl` or `sub.contentUrl`. Because Shoot deliverables store media as a collection of clips (`sub.files` and `MediaItem` collection), `sub.fileUrl` was undefined, causing it to fall through to `setViewerType('document')`.
  2. `DocumentViewer` rendered `sub.textContent || sub.notes`, displaying only the notes string `"Clips submitted for review"`.
  3. `ShootReviewView` was only mounted under `/work/:id/workspace` and was not wired into `ReviewStudioPage.tsx`.
  4. In `MediaWorkspacePage.tsx`, any user accessing Shoot workspace in `read` mode was redirected to an empty `EarlierOutputsViewer` rather than showing the uploaded Shoot deliverables in read-only mode.
  5. In `VideoPlayer.tsx`, clips with image extensions (`.jpg`, `.jpeg`, `.png`, `.webp`) attempted to load into HTML5 `<video>`, which fails for still assets.
- **Resolution:**
  1. **`ReviewStudioPage.tsx`:**
     - Embedded `ShootReviewView` directly into the Review Studio queue when the active submission is a `Shoot` deliverable (`isShootStage`), passing `stageItemId`, `hideHeader={true}`, and `onFinishReview` to advance the queue.
     - Enhanced `detectViewerType(sub)` to inspect `sub.files[0]`, `sub.kind`, and `sub.deliverableType` when `sub.fileUrl` is not directly on the root.
     - Guarded `DecisionBar` and viewer switcher tabs so Shoot's dedicated per-clip review suite and rating bar take precedence.
  2. **`ShootReviewView.tsx`:**
     - Added `hideHeader?: boolean` and `readOnly?: boolean` props.
     - Displayed coverage badge in the Clips Gallery header so it remains visible without top header.
     - Fixed `selectedClip` reset when navigating between queue items so the first clip of the new item is selected.
  3. **`VideoPlayer.tsx`:**
     - Added image detection (`.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`, `.svg`, `data:image/`) rendering `<img>` for photo assets and `<video>` for video footage with full thread referencing support.
  4. **`MediaWorkspacePage.tsx`:**
     - In `modeInfo.mode === 'read'` for Shoot steps, renders `ShootReviewView` with `readOnly={true}` so teammates, owners, and creative managers can always inspect uploaded clips.
  5. **`apps/api/src/modules/media/service.js`:**
     - Populated `fileUrl: clipFiles[0]?.url` on `Submission` creation and updated `WorkItem.deliverableUrl`.
- **Verification:**
  - `npm --workspace=@mmp/web test`: **65 passed tests** (including new `ReviewStudioPage with Shoot Submissions` test).
  - `npm --workspace=@mmp/api test`: **450 passed tests**.
  - `npm run typecheck`: **0 errors** across all workspaces.
  - `npm run build`: Production build succeeded in 18.78s.

## SM Manager My Work Section & Posting Workflow Enhancements (Status: COMPLETE)
- **User Request:**
  - "SM Manager will may have the work of social media work upload like the posting role will the the work of sm maneger so is a work that assing to sm maneger he need to upload the post and add social loink as the reference , so add the my work section also for sm manger"
- **Implementations:**
  1. **Navigation & Sidebar Integration (`apps/web/src/components/Layout.tsx`):**
     - Added `My Work` (`/my-work`) to `navCategories` under the Schedule group for `sm_manager` with `CheckSquare` icon and description.
     - Added `My Work` (`/my-work`) to left desktop icon `sidebarItems` immediately adjacent to Dashboard for `sm_manager`.
     - Automatically included in mobile drawer navigation and search jump index.
  2. **Posting Workspace Asset Uploading & Social Link Reference (`apps/web/src/pages/work/workspaces/PostWorkspace.tsx`):**
     - Enhanced `PostWorkspace` with an interactive post media upload dropzone supporting images, videos, and PDFs via `ResumableUploadTask` (`/api/uploads/file`).
     - Added support for pasting external asset links (Google Drive, Figma, Dropbox).
     - Added live status badge displaying attached post asset details and replace button.
     - Enhanced publication form to capture and validate live social post URL reference (Instagram, LinkedIn, YouTube, TikTok, Facebook).
     - Passes both `deliverableUrl` (uploaded creative post) and `publishedUrl` (live social reference link) upon marking as posted.
  3. **Workspace Orchestration (`apps/web/src/pages/work/workspaces/MediaWorkspacePage.tsx`):**
     - Updated `handleMarkAsPosted` to forward `deliverableUrl` alongside `publishedUrl` to the backend transition endpoint.
     - Forwarded `deliverableUrl` and `publishedUrl` into `PostWorkspace` props.
  4. **My Work Quick Modal (`apps/web/src/pages/work/MyWorkPage.tsx`):**
     - Enhanced the Quick Submit / Mark as Posted modal with file upload capability (`ResumableUploadTask`) and validated live social reference link input for the `Post` stage.
     - Added direct "Workspace" quick launch button on deliverable cards for interactive stages (`Shoot`, `Edit`, `Design`, `Post`).
  5. **Unit & Integration Test Coverage:**
     - Created `apps/web/src/components/__tests__/LayoutNavigation.test.tsx` verifying that `My Work` is rendered in navigation for `sm_manager`.
     - Added test in `apps/web/src/pages/work/workspaces/__tests__/Workspaces.test.tsx` verifying post asset attachment, live social reference URL validation, and transition execution.
- **Verification:**
  - `npm --workspace=@mmp/web test`: **68 passed tests** across 10 test files (0 failures).
  - `npm --workspace=@mmp/api test`: **450 passed tests** across 27 test files (0 failures).
  - Monorepo Total: **518 passed tests** (0 failures).
  - `npm run typecheck`: **0 errors** across all packages.
  - `npm run build`: Production bundle built successfully in 16.71s.

## Demo Quick-Fill Accounts Update (Status: COMPLETE)
- **User Request:**
  - "add - shooter@demo.haca.local : [password removed], editor1@demo.haca.local : [password removed] , also in Demo Quick-Fill Accounts in login page"
- **Implementations:**
  1. **MongoDB Verification:**
     - Verified `shooter@demo.haca.local` (Test Shooter, role `team_member`, workPreferences `['Shoot']`) and `editor1@demo.haca.local` (Test Editor One, role `team_member`, workPreferences `['Edit']`) already exist with active status, `mustSetPassword: false`, and password hashes matching `[password removed]` and `[password removed]`.
     - Confirmed both authenticate with status 200 via `POST /api/auth/login`.
  2. **Login Page Quick-Fill Accounts (`apps/web/src/pages/LoginPage.tsx`):**
     - Added quick-fill buttons for **Shooter (Worker)** (`shooter@demo.haca.local` : `[password removed]`) and **Editor (Worker)** (`editor1@demo.haca.local` : `[password removed]`) to the 2-column quick-fill grid.
  3. **Unit Tests Added (`apps/web/src/pages/__tests__/LoginPage.test.tsx`):**
     - Added unit test asserting Shooter and Editor buttons render in Demo Quick-Fill Accounts and correctly autofill email and password fields on click.
- **Verification:**
  - `npm --workspace=@mmp/web test`: **69 passed tests** across 11 test files (0 failures).
  - `npm run typecheck`: **0 errors** across all packages.
  - `npm run build`: Production bundle built successfully in 16.77s.

### Backend Architecture & Endpoints
1. **Data Models (`apps/api/src/modules/media/model.js`):**
   - `MediaItem`: `stageItemId`, `submissionId`, `kind` ('video' | 'image'), `url`, `storageId`, `thumbnailUrl`, `title`, `shotRef`, `take`, `tags[]`, `notes`, `favourite`, `order`, `version`, `replacesId`, `durationSeconds`, `width`, `height`, `orientationOk`, `sizeBytes`, `status` ('uploading' | 'uploaded' | 'waiting_review' | 'approved' | 'reshoot_needed'), `decidedById`, `decidedAt`, timestamps.
   - `MediaMessage`: `mediaItemId`, `authorId`, `text`, `timeSeconds`, `replyToId`, `seenBy[]` (`userId`, `seenAt`), `doneAt`, `doneById`, timestamps. Immutable (no update endpoint).
2. **REST Endpoints (`apps/api/src/modules/media/routes.js` & `controller.js`):**
   - `POST /api/clips`: Create clip record after signed upload. Calculates 9:16 vertical ratio ($1.6 \le \text{height}/\text{width} \le 1.9$).
   - `GET /api/work/:stageItemId/clips`: List clips for stage item with unread counts per viewer.
   - `PATCH /api/clips/:id`: Update metadata (`title`, `shotRef`, `take`, `tags`, `notes`, `favourite`, `order`). Approved clips locked.
   - `POST /api/clips/:id/replace`: Replaces clip with a new version; original clip remains archived in history.
   - `DELETE /api/clips/:id`: Delete clip (only permitted while clip is not approved and stage item is editable).
   - `PUT /api/work/:stageItemId/clips/reorder`: Reorder clip display sequence.
   - `POST /api/clips/:id/messages`: Post message with optional `timeSeconds` and `replyToId`. Step owner, `creative_head`, and `admin` have write access; `sm_manager` and `executive` are read-only; others receive 403 Forbidden.
   - `GET /api/clips/:id/messages`: List chronological thread with resolved `replyToPreview`.
   - `POST /api/clips/:id/messages/seen`: Mark thread messages as seen for current user.
   - `PATCH /api/clips/messages/:messageId/toggle-done`: Mark feedback message as done / reopen.
   - `POST /api/clips/:id/review`: Approve clip or mark `reshoot_needed` (feedback text mandatory).
   - `POST /api/work/:stageItemId/finish-review`: If any clip is `reshoot_needed`, step moves to `Feedback` (Changes requested); if all clips are approved, approves step with 1–5 rating score and unlocks `Edit` stage. Blocks approval if clips are `waiting_review` or `reshoot_needed`.
   - `POST /api/work/:stageItemId/submit-clips`: Validates submission ($\ge 1$ clip, none uploading, all flagged clips replaced) and transitions eligible clips to `waiting_review`.
3. **Stage Handoff & Isolation:**
   - In `apps/api/src/modules/workItems/service.js`, `getWorkItemById` attaches `approvedClips` (with `title`, `shotRef`, `tags`, `notes`) read-only when stage is `Edit`.
4. **Notifications:**
   - Automated notification triggers for clips submitted (to `creative_head`), new messages (to opposite side), and clip review decisions (to shooter).

### Frontend Components (`apps/web/src/pages/work/workspaces/`)
1. `UploadManager.tsx`:
   - Concurrency queue (2 parallel uploads).
   - Pause, resume, retry, cancel per upload.
   - Camera recording capture (`capture="environment"`) and drag-and-drop file picker.
   - Tab-close protection (`beforeunload` warning when uploads are in flight).
   - Background upload persistence across in-app navigation via singleton module queue.
2. `ClipCard.tsx`:
   - Thumbnail preview, duration formatting, file size, 9:16 vertical badge.
   - Inline title editing, shot link dropdown, take counter, tag selector (`A-roll`, `B-roll`, `Interview`, `Cutaway`), notes textarea, favourite star.
   - Version replacement button, delete button (conditional), lock icon for approved clips.
   - Unread message counter badge.
   - Revision highlight banner with latest reviewer feedback on top when flagged.
3. `VideoPlayer.tsx`:
   - Speed playback controls (`0.5x`, `1x`, `1.25x`, `1.5x`, `2x`).
   - Frame stepping forward/backward, loop toggle, fullscreen, mute/unmute.
   - "Reference this moment" button injecting current playback time into message composer.
4. `MediaThread.tsx`:
   - WhatsApp-style chat bubbles (mine right, theirs left) with author name, role chip, and timestamp.
   - Quoted replies (`replyToPreview`) with jump-to-source indicator.
   - Interactive timestamp chips (`at 0:12`) that seek video player.
   - Sent (`✓`) and seen (`✓✓`) status ticks.
   - Feedback Done toggle (`doneAt`, `doneById`) with Reopen capability for reviewers.
   - Auto-scroll with floating "Jump to latest" button.
   - Plain-text sanitization with non-clickable links by default.
   - Read-only permission state for `sm_manager` and `executive` roles.
5. `ShootReviewView.tsx`:
   - Creative Head / Admin review cockpit: clip gallery with status, unread counts, shot coverage bar.
   - Side-by-side video player and WhatsApp feedback thread.
   - Action buttons: "Approve clip" and "Reshoot needed" (message required).
   - Sticky summary bar: "Send back (Changes requested)" and "Approve Step with Rating" (1–5 stars + quality tags).
6. `ShootWorkspace.tsx`:
   - Split-screen workspace: upload dropzone + clip cards on left; docked sidebar tabs (Brief, Script, Shot list) on right.
   - Shot checklist with coverage metrics (`"X of Y shots covered"`) and one-click shot linking.
   - Submit for approval bar with live validation reason display and shot coverage summary.
   - Mobile-optimized: player modal opens as full bottom-sheet on 360 px viewport with $\ge 44\text{ px}$ touch targets.
7. `MediaWorkspacePage.tsx`:
   - Dispatches `ShootReviewView` for `mode === 'review'` and `ShootWorkspace` for `mode === 'edit'`.

### Automated Test Suites
1. **API Integration Tests (`apps/api/test/media_and_shoot_workspace.test.js` - 21 tests):**
   - Clip creation with 9:16 aspect ratio validation and size limits.
   - Metadata updates and approved-clip lock enforcement.
   - Clip replacement versioning (replacesId tracking).
   - Clip deletion restrictions on approved clips and submitted steps.
   - Message posting permissions: Step owner, creative_head, admin can post; sm_manager and executive read-only; others 403.
   - Thread seen receipts and toggle-done/reopen lifecycle.
   - Per-clip review decisions (Approve, Reshoot needed with mandatory comment).
   - Step finish review: All approved -> rating & approval; any reshoot -> feedback stage.
   - Step approval blocked while clips are waiting_review or reshoot_needed.
   - Submission validation: empty clip guard, uploading guard, and revision replacement guard.
   - Shot coverage calculation against Script stage scenes.
   - Edit step receives only approved clips read-only.
2. **Web Component Tests (`apps/web/src/pages/work/workspaces/__tests__/ShootWorkspaceSuite.test.tsx` - 13 tests):**
   - `ClipCard`: Renders metadata, 9:16 badge, tags, and locks approved clips.
   - `VideoPlayer`: Speed toggle, frame stepping, loop, and "Reference this moment" click handler.
   - `MediaThread`: Chat bubbles, quoted replies, timestamp chips seeking player, seen ticks, read-only role banner, toggle done/reopen.
   - `ShootReviewView`: Clip gallery, unread counts, review buttons, step approval enabled/disabled based on clip statuses.
   - `ShootWorkspace`: Submit validation disable reason, tab docking, 360 px layout with $\ge 44\text{ px}$ touch targets.
   - `UploadManager`: Rejection of files exceeding 500 MB video limit.



## Phase WS2: Writing Studio (Status: COMPLETE)
- **Precondition Verification & Final Results:**
  - `typecheck`: Passed with 0 errors across `@mmp/shared`, `@mmp/api`, and `@mmp/web`.
  - `build`: Passed (`@mmp/shared` tsup ESM/CJS/DTS in 4.5s, `@mmp/web` Vite bundle).
  - `test`: **410 passed tests, 0 failed** across entire monorepo (API: 381 passed across 22 test files; Web: 29 passed across 5 test files).
  - Added new automated test suites:
    - `apps/api/test/writing_studio_api.test.js` (14 comprehensive integration tests for session lock, anchored comments, draft autosave, empty submission guard, shotlist handoff to Shoot step, Malayalam Unicode preservation).
    - `apps/web/src/lib/__tests__/scriptTools.test.ts` (14 unit tests for duration maths, hook checks, caption platform limits, scene table extraction, and 7 templates).
    - `apps/web/src/lib/__tests__/docxUtils.test.ts` (4 unit tests for DOCX export, Malayalam support, and browser download).

### Allowed New Dependencies (Strictly Constrained)
| Package | Version | Justification |
| :--- | :--- | :--- |
| `@tiptap/react` | ^2.11.5 | React component wrapper for ProseMirror rich text editor. |
| `@tiptap/pm` | ^2.11.5 | ProseMirror core engine packages (state, view, model, transform). |
| `@tiptap/starter-kit` | ^2.11.5 | Standard formatting extensions (headings, bold, italic, strike, lists, code, blockquote). |
| `@tiptap/extension-table` | ^2.11.5 | Multi-column scene table editing with add/remove rows/cols and cell navigation. |
| `@tiptap/extension-table-row` | ^2.11.5 | Table row DOM specification for scene tables. |
| `@tiptap/extension-table-cell` | ^2.11.5 | Table cell DOM specification. |
| `@tiptap/extension-table-header` | ^2.11.5 | Table header cell DOM specification. |
| `@tiptap/extension-underline` | ^2.11.5 | Underline text styling. |
| `@tiptap/extension-highlight` | ^2.11.5 | Text background highlight. |
| `@tiptap/extension-text-align` | ^2.11.5 | Paragraph and heading alignment (left, center, right, justify). |
| `@tiptap/extension-subscript` | ^2.11.5 | Subscript styling for technical notations. |
| `@tiptap/extension-superscript` | ^2.11.5 | Superscript styling for footnotes and indices. |
| `@tiptap/extension-color` | ^2.11.5 | Inline text color selection. |
| `@tiptap/extension-text-style` | ^2.11.5 | Inline CSS style attributes for text runs. |
| `@tiptap/extension-image` | ^2.11.5 | Image insertion support for visual references. |
| `@tiptap/extension-link` | ^2.11.5 | Hyperlink insertion and navigation. |
| `@tiptap/extension-task-list` | ^2.11.5 | Interactive checklist container. |
| `@tiptap/extension-task-item` | ^2.11.5 | Interactive checklist checkbox item with checked state toggling. |
| `docx` | ^9.1.1 | Single DOCX export library generating Microsoft Word `.docx` documents. |
| `mammoth` | ^1.9.0 | Single DOCX import library converting incoming `.docx` files to semantic HTML. |
| *Native Print* | N/A | PDF export uses browser print (`window.print()`) with `@media print` A4 canvas rules; zero extra PDF libraries. |

### Tasks Completed
1. **Writing Studio Page**: Opened from Content / Script step page (`/work/:id/writing-studio` and `/work/:id/write`), with brief & earlier outputs docked in side panel.
2. **Editor**: A4 page view, zoom controls (50%–150%), 6 ribbon tabs (Home, Insert, Script, Review, View, File), full formatting (B, I, U, S, sub/sup, font family, font size, colors, alignments, lists, interactive checklists, tables, images, links, page breaks, undo/redo, find & replace, counts, spellcheck with language setting, focus mode, autosave with 'Saved' indicator and local buffer resilience in `localStorage`, version history with preview & restore, single-editor session lock with heartbeat, import .docx/.txt/paste, export .docx/PDF via print/TXT, print, rename, Malayalam fonts (Manjari, Gayathri) and Unicode text preservation.
3. **Comments**: Anchored comments in side panel (`/api/work/:id/comments`), writer replies, resolves, and jumps to anchor in document.
4. **Script tools**: 7 pre-structured templates (Reel, Explainer, Student Voices, Event Promo, Poster Copy, Carousel, Story), two-column scene table with numbering & duration totals, duration estimator with target duration chips (15s, 30s, 60s, 90s) & warnings, hook check (12-word limit), caption & hashtag section with platform limits (Instagram 2,200, LinkedIn 3,000), automatic shot list generator stored with submission for Shoot step, teleprompter mode (fullscreen high-contrast auto-scrolling with speed/mirror controls), personal snippets (local collection only).
5. **Submit for Approval**: Guarded when document is empty with tooltip/error; studio enters read-only mode while Waiting for approval; unlocks on revision with last version loaded and comments visible.
6. **Fallback**: External link submission modal remains accessible via secondary option.
7. **Responsive**: Desktop-first glass UI; collapses gracefully on 360px mobile view with toolbar menu and scrollable A4 view.

---

## Phase WS1: Submissions, Review and Ratings Backend (Status: COMPLETE)
- **Precondition Verification & Final Results:**
  - `typecheck`: Passed with 0 errors across `@mmp/shared`, `@mmp/api`, and `@mmp/web`.
  - `build`: Passed (`@mmp/shared` tsup ESM/CJS/DTS in 6.4s, `@mmp/web` Vite production bundle in 40.26s).
  - `test`: Passed all 378/378 baseline tests before expanding into WS2.
  - Submissions, ratings, reviews, review queue, and editor session lock endpoints active.

## Work Actions by Role and Wording (Status: COMPLETE)
- **Precondition Verification & Final Results:**
  - `typecheck`: Passed with 0 errors across `@mmp/shared`, `@mmp/api`, and `@mmp/web`.
  - `build`: Passed (`@mmp/shared` tsup ESM/CJS/DTS, `@mmp/web` Vite production bundle in 11.92s).
  - `test`: Passed 378/378 tests (API: 367 tests across 21 test files, Web: 11 tests across 3 test files). Added 32 new tests across `security_probe.test.js` and `work_actions_and_wording.test.js`.
  - `database`: `marketing_portal` verified clean (13 users, 8 campaign pieces, 13 work items, 0 orphaned test items). `marketing_portal_test` dropped cleanly after automated tests.
  - `security`: Closed security gap where non-owners (e.g. Creative Head) could trigger submit, block, and publish on worker tasks; now strictly forbidden with 403 `FORBIDDEN_ACTION`.

### Summary of Implementations
1. **Shared Action Rules (`packages/shared/src/index.ts`)**:
   - Implemented canonical `getAvailableActions(user, stage, piece)`, `getActionDisabledReason`, `WORK_ACTION_KEYS`, and `ACTION_LABELS`.
   - Worker actions strictly require stage ownership (`isOwner`); Creative Head and admin can only `approve` and `request_revision` when `Pending` and `!isOwner`.
   - SM Manager and admin can `change_owner`, `change_date`, `skip_step`, `resolve_blocker`.
   - Executive and all other roles have zero actions.
2. **Backend API Guards (`apps/api/src/modules/workItems/transition.service.js` & `service.js`)**:
   - `transitionWorkItem` checks `getAvailableActions`. Unauthorised worker transitions return 403 `FORBIDDEN_ACTION`.
   - Self-approval blocked (403 `FORBIDDEN_SELF_APPROVAL`). SM Manager cannot approve (403 `FORBIDDEN_APPROVAL`).
   - `deleteWorkItem`: Only allowed for `sm_manager` and `admin` when task is in `Not Started` state (403 `CANNOT_DELETE_STARTED_WORK` / `FORBIDDEN_DELETE`). Audited via `work_item.deleted`.
3. **Frontend UI Alignment**:
   - `WorkDetailPage.tsx`: Cleaned wording (`Owner`, `Links and files`, `Details`, `History`, `Steps`), removed Brand Profile strip/badge, replaced 6-step bar with glassmorphic `PipelineStepper`, added delete confirmation modal.
   - `MyWorkPage.tsx` & `TodoPrioritiesPage.tsx`: Actions rendered strictly from `getAvailableActions`.
   - `WorkListPage.tsx` & `CalendarPage.tsx`: Removed standalone item creation modal and button; individual works created as 1-row calendar plans.
   - `TrackerTab.tsx`: Button wording updated to `Skip step`, `Restore step`, `Change date`.
4. **Wording Sweep**:
   - Cleaned `Lead`, `TL`, `Team Lead`, `Deliverable`, `Brand`, `Audit Stream` and the old product name across code, comments, errors, docs, and UI.

---

## Worker Portal & Personal Stage Assignments Fix (Status: COMPLETE)

### Overview & Root Causes Resolved
1. **Empty Queue After Database Wipe**: When running the local database wipe preserving users, the local database was devoid of active uncompleted deliverables for creative team members (`role: 'team_member'`). A background seed script crashed due to unsupplied required fields on `CalendarPlan.create`, leaving writers, designers, editors, shooters, and posters with 0 work items.
2. **Missing Deliverable & Submission Details in UI**: Work cards previously omitted current worker deliverable URLs, live publication links, reviewer feedback notes from the Creative Head, and task instructions/briefs.
3. **Consolidated Worker Navigation**: Cleaned redundant `/todo` routing in favor of `/my-work` ("Focus Cockpit"), added interactive category filters (`All Work`, `Stage Assignments`, `Deliverables`, `Submissions & Reviews`), live search, and full stage workflow badges with stage-specific icons.
4. **Enhanced API**: `/api/my-work` now populates briefs, reference links, and attaches the latest Creative Head revision feedback to items in `Feedback` status.

---

## Phase 0: Retire and Archive (Status: COMPLETE)

### 1. Executive Summary
Phase 0 successfully stripped the legacy request-and-pipeline ticketing modules, legacy testing suites, and obsolete UI views while preserving all core platform infrastructure, authentication, socket communications, notifications, background worker foundations, and the critical **Access Requests** enabler (both public request flow and admin review). A unified, modern glassmorphic `PlaceholderPage` shell now serves all 14 HACA Team-Space destinations, and navigation has been updated to reflect the full HACA Team-Space information architecture.

**Crucially, zero MongoDB collections were dropped or altered.** All 24 collections remain intact for the non-destructive data migration in Phase 1.

---

### 2. What Was Removed (Retirements)

#### Backend Modules (`apps/api/src/modules/`)
The following 14 retired legacy modules were completely deleted:
1. `audit/` — Legacy audit log collection and endpoints.
2. `comments/` — Request-level comment thread endpoints.
3. `content/` — Legacy content deliverables/posts.
4. `deliverables/` — Legacy deliverable files, versions, and upload tracking.
5. `leave/` — Legacy leave and absence tracking.
6. `masterData/` — Legacy custom field definitions, request forms, and master data.
7. `pipelines/` — Legacy pipeline stages, steps, and transitions.
8. `requests/` — Legacy request tickets, counters, and duplicate checking.
9. `shoots/` — Legacy shoot planning and call sheets.
10. `statusHistory/` — Legacy request state transition audit trails.
11. `tasks/` — Legacy task assignments and subtasks.
12. `teamAssignments/` — Legacy assignment join collection.
13. `teams/` — Legacy teams model and controller.
14. `time/` — Legacy timesheet entries and tracking.
15. `apps/api/src/lib/teamAccess.js` — Legacy team-scoping helper.
16. `scripts/migrate-roles-v2.js` — Outdated migration script.

#### Backend Test Suites (`apps/api/test/`)
Deleted 12 retired test suites asserting legacy ticketing behavior:
- `phase2.test.js` through `phase10_e2e.test.js`
- `roles_v2_scoping.test.js`
- `teamAssignments.test.js`
- `migration.test.js`

*Retained active test suites:* `apps/api/test/permissions.test.js` (8 tests) and `apps/api/test/status.test.js` (1 test).

#### Frontend Pages & Components (`apps/web/src/`)
Deleted all retired legacy views and components:
- `pages/admin/` — Deleted `AdminDashboard.tsx`, `AuditLogPage.tsx`, `MasterDataPage.tsx`, `SettingsPage.tsx`, `TeamsDepartmentsPage.tsx`.
- `pages/calendar/` — Deleted legacy calendar views and clash modals (`BulkImportModal.tsx`, `CalendarEntryDrawer.tsx`, `CalendarPage.tsx`, `CapacityWidget.tsx`, `PublishModal.tsx`, `SmDashboard.tsx`).
- `pages/lead/` — Deleted `ContentHubPage.tsx`, `LeadDashboard.tsx`, `LeadReviewQueuePage.tsx`.
- `pages/worker/` — Deleted `WorkerDashboard.tsx`.
- `pages/requester/` — Deleted `RequesterDashboard.tsx`.
- `pages/shoots/` — Deleted `ShootPlannerPage.tsx`.
- `pages/time/` — Deleted `TimesheetsPage.tsx`.
- `pages/performance/` — Deleted `PerformanceDashboard.tsx`.
- `pages/library/` — Deleted `FileLibraryPage.tsx`.
- `pages/team/` — Deleted `TeamManagementPage.tsx`.
- `pages/reports/` — Deleted `ReportsPage.tsx`.
- `components/` — Deleted `CasesOverview.tsx`, `DynamicFormRenderer.tsx`, `NewCaseModal.tsx`, `deliverables/WorkerUploadModal.tsx`.

---

### 3. What Was Preserved & Cleaned

#### Backend Infrastructure (Kept & Operational)
- **Authentication & Sessions (`apps/api/src/modules/auth/`):** Full JWT authentication, refresh tokens, password resets, set-password tokens.
- **Access Requests (`apps/api/src/modules/access/`):** Preserved public `/api/v1/access/request` endpoint, invite generation, and admin review (`/api/v1/access/requests`, approve, reject). Removed `AuditLog` side-effects.
- **Users Baseline (`apps/api/src/modules/users/`):** Preserved user listing, creation, and profile retrieval for admin/auth. Removed `AuditLog` and `TeamAssignment` deactivation side-effects.
- **Departments (`apps/api/src/modules/departments/`):** Preserved department listing, creation, and lookups.
- **Notifications (`apps/api/src/modules/notifications/`):** Preserved in-app notifications and Socket.io broadcasts. Removed retired domain event subscribers.
- **Background Jobs (`apps/api/src/modules/jobs/`):** Preserved BullMQ queue infrastructure and Redis connections ready for Phase 7 integrations. Cleaned out retired FORGE worker jobs.
- **Calendar Infrastructure (`apps/api/src/modules/calendar/`):** Kept baseline model, controller, and routes; stripped legacy clash detection and bulk CSV imports.
- **Reporting Infrastructure (`apps/api/src/modules/reports/`):** Kept baseline report service and health routes; stripped retired collection lookups.
- **Common Utilities (`apps/api/src/lib/`, `common/`):** Sockets (`lib/socket.js`), Mailer (`lib/mailer.js`), Storage/Uploads (`lib/storage.js`), Pino logging, API error handling.
- **Server Entry (`apps/api/src/server.js`):** Unmounted all 14 retired route handlers and cleaned Socket.io listener registrations.
- **Database Seeders (`apps/api/scripts/seed.js`):** Cleaned seeder to bootstrap baseline system admin and 7 departments cleanly.

#### Frontend Application (Kept & Modernized)
- **Authentication Flow:** `LoginPage.tsx`, `SetPasswordPage.tsx`, `UnauthorizedPage.tsx`.
- **Notifications View:** `NotificationsPage.tsx`.
- **Admin Users & Access Control:**
  - `AccessRequestsPage.tsx` — Maintained for reviewing, approving, and rejecting inbound access requests.
  - `UsersPage.tsx` — Maintained with resilient team-fetch fallback, ready to adapt into the Phase 1 People Directory & Person Manager.
- **Placeholder Shell (`apps/web/src/pages/PlaceholderPage.tsx`):**
  - Rich glassmorphic card design adhering to modern web design standards.
  - Displays screen title, subtitle, phase badge, target route, and detailed planned capabilities.
  - Quick action buttons to return to `/dashboard`, `/work`, or `/people`.
- **Navigation & Routing (`apps/web/src/App.tsx`, `apps/web/src/components/Layout.tsx`):**
  - `RootRedirect`: All authenticated roles now redirect to `/dashboard`.
  - Mounted all 14 HACA Team-Space screens:
    1. `/dashboard` — Dashboard (Phase 8)
    2. `/work/campaigns` — Campaigns Hub (Phase 4)
    3. `/work/shoots` — Shoots Planner (Phase 5)
    4. `/work/creative` — Creative Production Board (Phase 3)
    5. `/work/calendar` — Content Calendar (Phase 3)
    6. `/work/approvals` — Reviews & Approvals (Phase 6)
    7. `/work/requests` — Creative Requests (Phase 6)
    8. `/work/brand-library` — Brand Library (Phase 7)
    9. `/reports/pipeline` — Production Pipeline (Phase 8)
    10. `/reports/team-bandwidth` — Team Bandwidth (Phase 8)
    11. `/reports/turnaround` — Turnaround Times (Phase 8)
    12. `/reports/executive` — Executive Summary (Phase 8)
    13. `/people` — People & Capacity (Phase 1)
    14. `/settings` — Settings & Reference Data (Phase 1)
  - Admin access routes maintained: `/admin/users` and `/admin/access-requests`.
  - Top navigation bar, category dropdowns ("Production & Work", "Intelligence & Reports", "Organization"), left quick-launch rail, and mobile drawer updated.

---

### 4. Build & Test Verification

| Component | Target Command | Result | Details |
| :--- | :--- | :--- | :--- |
| `@mmp/shared` | `npm run build` | **PASSED** | Clean tsup build (ESM, CJS, DTS) |
| `@mmp/api` | `vitest run` | **PASSED** | 9/9 tests pass (status + permissions) in ~26s |
| `@mmp/web` | `tsc && vite build` | **PASSED** | Clean build (0 TypeScript errors) in ~24s |
| `@mmp/web` | `vitest run` | **PASSED** | Smoke tests pass in ~50s |
| Monorepo Root | `npm test` | **PASSED** | All workspace tests exit with code 0 |

---

### 5. Manual Verification Checklist
1. **Server Boot:**
   - Run `npm run dev` or launch `apps/api` and `apps/web`.
   - Ensure `apps/api` starts without missing module errors.
2. **Authentication & Root Redirect:**
   - Log in at `/login` with an existing user.
   - Verify redirection routes to `/dashboard`.
   - Verify `PlaceholderPage` renders for `/dashboard` with glassmorphic styling and Phase 8 milestone tag.
3. **Navigation Testing:**
   - Click "Creative Production", "Content Calendar", "Campaigns Hub", "Shoots Planner", "Brand Library", and "Reviews & Approvals" from the top navigation dropdowns.
   - Confirm each opens its designated placeholder screen with planned capabilities.
   - Click "People & Capacity" and "Settings" to verify Phase 1 placeholders.
   - Click "Intelligence & Reports" links to verify Phase 8 placeholders.
4. **Access Requests & User Management:**
   - Navigate to `/admin/access-requests` to ensure inbound requests table renders.
   - Navigate to `/admin/users` to verify user listing loads without crashing.

---

### 6. Phase 1 Readiness
Phase 0 successfully closed and verified.

---

## Phase 1: Profiles, People & Access Scoping (Status: COMPLETE)

### 1. Executive Summary
Phase 1 established the foundation for the HACA Team-Space 4-role model (`admin`, `marketing_head`, `team_lead`, `team_member`), query-level scoping through `resolveScope(user, filters)`, 7 fixed brand profiles, 7 operational departments, and 13 fixed creative job roles. The `Person` schema now replaces the legacy User abstraction, supporting operational assignments (`jobRole`, `profileAccess[]`, `reportsToIds[]`, `weeklyCapacityHours`) and auditing actions through `ActivityEvent`. The frontend `/people` view has been completely overhauled into a frosted glassmorphic People & Capacity setup interface supporting role-restricted operational editing.

---

### 2. What Was Built & Changed

#### Shared Package (`@mmp/shared`)
- **4 Canonical Roles**: `ROLE_KEYS = ['admin', 'marketing_head', 'team_lead', 'team_member']`.
- **20 Permission Keys**: Defined exact matrix from Spec Section 13.1. `admin` holds all permissions dynamically derived from `PERMISSION_KEYS`.
- **Fixed Reference Taxonomies**:
  - 7 Profiles: `HACA`, `HACA Mideast`, `HACA Marketing School`, `HACA Marketing School EN`, `HACA Design School`, `HACA Design School EN`, `HACA Tech School`.
  - 7 Departments: `Design`, `Video Production`, `Social Media`, `SEO & Content`, `WhatsApp`, `Performance Marketing`, `Tech`.
  - 13 Job Roles: `SEO Specialist`, `Social Specialist`, `UI Designer`, `Writer`, `Developer`, `Social Media Manager`, `Designer`, `Video Editor`, `Creative Manager (TL)`, `Design Lead (TL)`, `YouTube Strategist`, `WhatsApp Marketer`, `Performance Marketer`.
  - 14 Work Types, 5 Design School Programs, 9 Blocker Reasons, 7 Revision Root Causes, 19 Lead Sources, 12 Funnel Stages.
  - Workload band definitions: Healthy (<65%), High (65-85%), Overloaded (>85%).
- **Zod Schemas**: Schemas for Person creation, operational updates, admin updates, and reference data.

#### Backend Modules & Infrastructure (`apps/api/`)
- **`Person` Model (`modules/people/model.js`)**:
  - Implements `name`, `email`, `role`, `jobRole`, `departmentId`, `profileAccess[]`, `reportsToIds[]`, `weeklyCapacityHours`, `lastProfileId`, `status`.
  - Bound to existing MongoDB collection `users` to transform data in-place without dropping or breaking existing references.
- **`Profile` Model (`modules/referenceData/profile.model.js`)**:
  - Mongoose schema for the 7 brand profiles (`name`, `code`, `active`).
- **`Department` Model (`modules/departments/model.js`)**:
  - Updated to enforce unique `code`, `name`, and reference to `Person` for department lead.
- **`ActivityEvent` Model & Service (`modules/activity/`)**:
  - Records domain activity across people, assignments, and work items. Automatically tags admin work actions with `actingAs: 'admin'`.
- **Row-Level Scoping Engine (`src/lib/scope.js`)**:
  - `resolveScope(user, filters)` implements query-level security:
    - `admin`: All profiles, everyone in scope (full access). Excluded from candidate assignment pools and workload metrics.
    - `marketing_head`: Assigned profiles (all by default), all people in scope.
    - `team_lead`: Assigned profiles, own team only (direct reports + same department + self).
    - `team_member`: Assigned profiles, self only.
    - Out-of-scope profile or member requests return empty/unauthorized query filters.
- **People Service & Routes (`modules/people/`)**:
  - `GET /api/people`: Scoped list of team members.
  - `GET /api/people/assignment-candidates`: Filtered candidates for assignment (excluding admin).
  - `POST /api/people`: Admin-only user creation (`user.manage`).
  - `PATCH /api/people/:id`: Accessible by Admin (`user.manage`) and Marketing Head (`people.assign`). Marketing Head is restricted to operational fields (`departmentId`, `jobRole`, `profileAccess`, `reportsToIds`, `weeklyCapacityHours`) of `team_lead` and `team_member` only, and cannot touch admin or head accounts.
  - `POST /api/people/:id/suspend` & `reactivate`: Admin-only account suspension.
- **Reference Data Routes (`modules/referenceData/`)**:
  - `GET /api/reference-data`: Returns profiles, departments, job roles, programs, work types, and taxonomies.

#### Database Migrations & Seeders
- **`scripts/seed.js` & `seed-reference.js`**:
  - Idempotently bootstraps the 7 Profiles and 7 Departments, and verifies initial Administrator.
- **`scripts/migrate-user-to-person.js`**:
  - 10-key User to Person transformation:
    - `admin` $\rightarrow$ `admin`
    - `head`, `lead` $\rightarrow$ `marketing_head`
    - `team_lead` $\rightarrow$ `team_lead`
    - `worker`, `sm_manager` $\rightarrow$ `team_member`
    - `management`, `dept_lead`, `dept_staff`, `viewer` $\rightarrow$ `suspended` (logged in report)
  - Reads active `TeamAssignment` records from MongoDB and converts into `Person.reportsToIds[]` while preserving the collection.
  - Supports `scripts/migration-overrides.json` for manual email-level role overrides.

#### Frontend Application (`apps/web/`)
- **People & Capacity Setup (`pages/admin/UsersPage.tsx` mounted at `/people`)**:
  - Frosted glass cards displaying person avatar, role badges, job roles, departments, capacity hours, and profile tags.
  - Role-specific UI permissions: Admin sees full management (Add User, role change, suspend, password reset). Marketing Head sees operational field editor for leads and members only; admin/head cards are marked as Protected.
  - Filter bar supporting text search, role filter, department filter, and status filter.
- **RootRedirect (`App.tsx`)**:
  - `admin`, `marketing_head`, and `team_lead` redirect to `/dashboard`.
  - `team_member` redirects to `/my-work`.
- **Access Requests (`AccessRequestsPage.tsx`)**:
  - Updated to 4-role selection on approval.
- **Login (`LoginPage.tsx`)**:
  - Updated to 4-role selection and role-based redirect.

---

### 3. Build & Test Verification

| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| `@mmp/shared` | `npm run build` | **PASSED** | Clean tsup build (ESM, CJS, DTS) |
| `@mmp/api` | `vitest run` | **PASSED** | **23/23 tests pass** across 3 test suites (`phase1_scoping`, `permissions`, `status`) in ~8s |
| `@mmp/web` | `tsc && vite build` | **PASSED** | Clean production bundle (0 TypeScript errors) in ~7s |
| `@mmp/web` | `vitest run` | **PASSED** | Smoke tests pass |
| Monorepo Root | `npm test` | **PASSED** | All workspace tests exit with code 0 |
| Monorepo Root | `npm run build` | **PASSED** | All workspace builds exit with code 0 |

---

### 4. Phase 1b: Request Access Fix & Database Reset (Status: COMPLETE)

#### Part A: Request Access Flow & Permissions
- **Public Form (`apps/web/src/pages/LoginPage.tsx`)**:
  - Rebuilt the Request Access modal with HACA Team-Space glassmorphism.
  - Subtitle: *"Submit your details for Administrator review."*
  - Required fields validated with shared Zod schema (`requestAccessSchema`):
    - Full name, Work email, Phone.
    - Department: dropdown of 7 fixed departments (`DEPARTMENTS`).
    - Job role: dropdown of 13 job roles (`JOB_ROLES`).
    - Requested role: strictly `Team Member` and `Team Lead` with helper text: *"Your administrator confirms your final role."*
    - Brands you work on: multi-select pills for all 7 brand profiles (`PROFILES`).
    - Reason for access (min 10 characters).
  - Completely removed legacy `skills` field and all references to `requester` / `department staff`.
  - Responsive at 360px viewport.
  - Clear field error indicators, submitting spinner/disabled state, duplicate pending error handling, and success feedback.
- **Access Request Model & Backend Service (`apps/api/src/modules/access/`)**:
  - Replaced legacy skills with `jobRole`, `departmentId`, `requestedProfileCodes`, and `requestedProfileIds`.
  - Server-side guard: strictly blocks requests for `admin` or `marketing_head` with HTTP 400.
  - Duplicate email guards: returns HTTP 409 for existing active accounts or already pending requests.
  - Dispatches email notification to all active administrators.
  - Records domain `ActivityEvent`.
- **Admin Review (`apps/web/src/pages/admin/AccessRequestsPage.tsx`)**:
  - Restricted to `user.approve` (Admin only; non-admins / Marketing Head receive HTTP 403).
  - Filter bar supporting Status, Department, Brand, and search.
  - Card view displays all candidate-submitted fields including requested brands.
  - Approval dialog: selects final role (Admin only can grant Admin/Marketing Head), job role, department, brand profile access (pre-filled), supervisor reports-to selector (Team Leads only), and weekly capacity (default 40h).
  - Generates 32-byte crypto token hashed with SHA-256 with 48h expiration.
  - Sends set-password invite link via `lib/mailer.js`.
  - Support for rejection with reason and clarification requests with question.
  - Records domain `ActivityEvent` for every admin action.
- **Mailer Templates (`apps/api/src/lib/mailer.js`)**:
  - Updated `invite`, `accessRequestSubmitted`, `requestRejected`, and `infoNeeded` templates with the product branding and wording.

#### Part B: Database Reset Plan & Script (`docs/DB_RESET_PLAN.md` & `scripts/reset-data-marketing-os.js`)
- **Inventory & Plan (`docs/DB_RESET_PLAN.md`)**:
  - Discovered 28 collections in MongoDB via `listCollections()` with exact document counts.
  - Formulated lifecycle actions: `profiles`, `departments`, and `activityevents` are **KEEP**; `users` is **RESET-USERS**; retired legacy collections are **EMPTY**.
- **Automated Reset Script (`scripts/reset-data-marketing-os.js`)**:
  - Dry run by default (changes nothing).
  - Refuses when `NODE_ENV === 'production'`.
  - Destructive path requires `--confirm`, `--db-name=<connected_db>`, `--keep-emails=<list>`, and `DEMO_SEED_PASSWORD`.
  - Pre-deletion safety export: exports every affected collection to `./backup-db-reset-<timestamp>/<collection>.json` and verifies non-empty files before any deletion begins.
  - Empties retired collections, resets counters, keeps only specified admin/head accounts, calls Phase 1 reference seed and demo seed.
  - Includes `--rollback-info` with `mongoimport` recovery commands.
  - **The automated agent ran ONLY dry-run mode and tests; destructive execution is left for the user.**

#### Part C: Demo Users Seed (`scripts/seed-demo-users.js`)
- Seeds 9 demo accounts with domain `@demo.haca.local` with passwords sourced from `DEMO_SEED_PASSWORD`:
  - `Demo Marketing Head` (`marketing_head`, all 7 brands, no dept, no reports-to)
  - `Demo Design Lead` (`team_lead`, Design Lead (TL), Design dept, Design School & Design School EN)
  - `Demo Creative Manager` (`team_lead`, Creative Manager (TL), Video Production dept, HACA & HACA Design School)
  - `Demo UI Designer` (`team_member`, UI Designer, Design dept, reports to BOTH Design Lead AND Creative Manager)
  - `Demo Designer` (`team_member`, Designer, Design dept, reports to Design Lead)
  - `Demo Video Editor` (`team_member`, Video Editor, Video Production dept, reports to Creative Manager)
  - `Demo Writer` (`team_member`, Writer, SEO & Content dept, reports to Creative Manager)
  - `Demo WhatsApp Marketer` (`team_member`, WhatsApp Marketer, WhatsApp dept, reports to Creative Manager)
  - `Demo Performance Marketer` (`team_member`, Performance Marketer, Performance Marketing dept, reports to Creative Manager)
- Adds 2 sample pending AccessRequests (one team_member, one team_lead).
- Supports `--remove-demo` to clean up demo accounts. Idempotent across repeated executions.

---

### 5. Build & Test Verification

| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| `@mmp/shared` | `npm run build` | **PASSED** | Clean tsup build (ESM, CJS, DTS) |
| `@mmp/api` | `vitest run` | **PASSED** | **48/48 tests pass** across 6 test suites (`request_access_schema`, `access_service_and_api`, `reset_and_demo_seed`, `phase1_scoping`, `permissions`, `status`) in ~10s |
| `@mmp/web` | `tsc && vite build` | **PASSED** | Clean production bundle (0 TypeScript errors) in ~10s |
| Dry Run | `node scripts/reset-data-marketing-os.js` | **PASSED** | Correct 28-collection inventory & user analysis with zero changes |

---

---

## Phase 2: Monthly Targets & Campaigns (Completed & Verified)

### 1. Goals & Invariants Delivered
- **Enforced Traceability Chain:** Top of the traceability hierarchy (`MonthlyTarget` $\rightarrow$ `Campaign` $\rightarrow$ `WorkItem`). Zero orphan marketing initiatives permitted.
- **Strict Validation:** A `Campaign` strictly requires both `targetId` (valid FK to `MonthlyTarget`) and `relatedOKR` (non-empty string). Rejection with HTTP 400 (`TARGET_REQUIRED` / `OKR_REQUIRED`) if either is omitted or invalid.
- **Profile Scoping (`resolveScope`):** Team Leads can only create, update, or view campaigns within their permitted brand profiles. Head and Admin possess global access.
- **Target Aggregations & Protection:** `listMonthlyTargets` dynamically rolls up `spendActual`, `leadsActual`, and `budgetAllocated` from linked campaigns. Deletion of a target is protected if campaigns are linked to it.
- **Audit Logging:** Every campaign creation, status transition, budget update, and deletion is recorded as an immutable `ActivityEvent`.

### 2. Frontend Screens Delivered
- **Screen 5: Projects / Campaigns (`/campaigns` - `CampaignsListPage.tsx`)**:
  - Live KPI summary strips (Active Campaigns, Budget Allocated, Spend, Leads Delivered, Over-Budget alerts).
  - Multi-dimensional filters (Profile pill bar, Status dropdown, Goal Type filter, search bar).
  - Campaign card grid with burn pace bar, goal progress bar, status pill, and linked target month tag.
  - "New Campaign" modal enforcing MonthlyTarget linkage and Related OKR.
  - "Monthly Targets" modal for Head/Admin to view and configure monthly targets.
- **Screen 6: Project Detail (`/campaigns/:id` - `CampaignDetailPage.tsx`)**:
  - Strategic Alignment banner showcasing the Related OKR and timeline cadence.
  - Linked Target Anchor card showing month goal, revenue target, and budget.
  - Financial Health card with budget vs spend, burn pace progress, and remaining balance.
  - Outcome Metrics card showing goal type, actuals delivered, qualified leads, and cost per lead.
  - 4 Deep-dive Tabs:
    1. *Overview & Strategy*: Brief, cadence, owner details, and 3-Node Traceability Flow diagram.
    2. *Work Items*: Department deliverables preview and Phase 3 Work Item engine bridge.
    3. *Lead Funnel*: Attribution metrics and channel breakdown (Meta Ads, WhatsApp, Organic).
    4. *Audit Trail*: Real-time ActivityEvent stream for the campaign.
  - Full Edit Campaign modal for updating parameters, metrics, and progress.

### 3. Backend & Shared Schema Delivered
- **`@mmp/shared`**:
  - Added schemas: `monthlyTargetSchema`, `monthlyTargetUpdateSchema`, `campaignSchema`, `campaignUpdateSchema`.
  - Added taxonomies: `CAMPAIGN_STATUSES`, `GOAL_TYPES`, `EXPECTED_OUTCOMES`.
- **`apps/api` Modules**:
  - `src/modules/targets/`: `model.js`, `service.js`, `controller.js`, `routes.js`, `seed.js`. Mounted at `/api/targets`.
  - `src/modules/campaigns/`: `model.js`, `service.js`, `controller.js`, `routes.js`. Mounted at `/api/campaigns`. Includes `GET /api/campaigns/:id/activity`.

### 4. Build & Test Verification
| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| `@mmp/shared` | `npm run build` | **PASSED** | Clean tsup build (ESM, CJS, DTS) |
| `@mmp/api` | `npx vitest run test/targets_and_campaigns.test.js` | **PASSED** | **17/17 tests pass** verifying strict traceability, invariants, profile scoping, and aggregations |
| `@mmp/api` | `npm test` | **PASSED** | **65/65 tests pass** across all 7 test suites |
| `@mmp/web` | `tsc && vite build` | **PASSED** | Clean production bundle with code split chunks for Screen 5 & Screen 6 |

---

## Phase 3: Work Items, My Work, Calendar & Todo (Completed & Verified)

### 1. Goals & Invariants Delivered
- **Enforced Execution Traceability Hierarchy:**
  - `WorkItem` is the central execution unit in HACA Team-Space.
  - **Strict Campaign Linkage:** A `WorkItem` strictly requires `campaignId` pointing to an existing, valid `Campaign`. Orphan deliverables are rejected at API/schema boundaries with HTTP 400 (`CAMPAIGN_REQUIRED`).
  - **Automatic Inheritance:** Inherits `profileId`, `relatedOKR`, and `relatedTarget` directly from the parent campaign's metadata and target anchor.
- **7-Status Central State Machine (`transition.service.js`):**
  - Canonical states: `Not Started` $\rightarrow$ `In Progress` $\rightarrow$ `Feedback` $\rightarrow$ `Pending` $\rightarrow$ `Blocked` $\rightarrow$ `Approved` $\rightarrow$ `Published`.
  - Transitions are restricted exclusively to `ALLOWED_TRANSITIONS` graph.
  - **Blocker Guard:** Transition to `Blocked` strictly requires a valid canonical `blockerReason` (from the 9 canonical reasons: *Waiting for feedback, Waiting for content, Waiting for data, Technical issue, Dependency, Client/business approval, Third-party tool outage, Asset missing, Creative direction change*).
  - **Approval Authorization Guard:** `team_member` cannot self-approve without lead or admin authorization.
  - **Ownership Guard:** `team_member` can only transition their own assigned work items.
  - **Revision Tracking:** Returning to `Feedback` or `In Progress` increments the work item's `revisions` count.
  - **Domain Events & Auditing:** Emits `work_item.status_changed`, `work_item.blocked`, `work_item.approved` and writes immutable `ActivityEvent` records.
- **Computed Overdue State:**
  - `Overdue` is **never** a stored state in MongoDB. Dynamically evaluated at query time: `deadline < now` and status $\notin$ `['Approved', 'Published']`.
  - Mongoose virtual `isOverdue` provides live boolean flag on documents.

### 2. Frontend Screens Delivered
- **Screen 3: My Work (`/my-work` - `MyWorkPage.tsx`)**:
  - Personal priority queue partitioned into **Overdue**, **Today**, **This Week**, **Upcoming**, and **Completed**.
  - One-click state transitions (`Start`, `Submit for Review`, `Block`, `Clear Blocker`).
  - Rolling average revisions metric, active count, and mental clarity empty states with zero surveillance pressure.
- **Screen 4: Monthly Marketing Calendar (`/calendar` - `CalendarPage.tsx`)**:
  - Multi-perspective calendar: **Month**, **Week**, and **List Agenda** views.
  - Visual color coding by brand profile (all 7 brands) and department.
  - Filter bar: Brand Profile pills, Assigned Owner, Department, and Status.
  - Day cells with quick-add deliverable button, click-through modal preview, and deep link to workplace.
- **Screen 7: Single Work Detail (`/work/:id` - `WorkDetailPage.tsx`)**:
  - Unified execution workplace for individual deliverables.
  - Workflow stepper with status badge, blocker alerts, and overdue indicators.
  - 4 tabs: *Overview & Brief*, *Files & Deliverables*, *Feedback Rounds*, *Audit Activity*.
  - Strict inline status actions (Start, Submit, Block, Clear Blocker, Approve, Publish).
- **Screen 10: Todo & Priorities (`/todo` - `TodoPrioritiesPage.tsx`)**:
  - Role-scoped focus queue: Member (self), Team Lead (team), Head/Admin (org-wide).
  - Partitioned into **Overdue Deliverables**, **Due Today**, and **Upcoming Deliverables**.
  - Inline transition triggers and modal forms for submit links and blocker reasons.
- **Universal Work Items Directory (`/work` - `WorkListPage.tsx`)**:
  - Table and Grid layout switcher for cross-brand deliverables.
  - Filter by Profile, Status, Work Type, Overdue-only, and search text.
  - "New Deliverable" modal enforcing campaign linkage and validation.

### 3. Backend & Shared Schema Delivered
- **`@mmp/shared`**:
  - Added schemas: `workItemCreateSchema`, `workItemUpdateSchema`, `workItemTransitionSchema`.
  - Exported types: `WorkItemCreateInput`, `WorkItemUpdateInput`, `WorkItemTransitionInput`.
- **`apps/api` Modules**:
  - `src/modules/workItems/model.js`: `WorkItem` schema, compound indexes, virtual `isOverdue`.
  - `src/modules/workItems/transition.service.js`: Central state machine validator, permission checker, and activity logger.
  - `src/modules/workItems/service.js`: CRUD, `getMyWork`, `getCalendarWorkItems`, `getTodoItems`, `getWorkItemActivities`.
  - `src/modules/workItems/controller.js` & `routes.js`: Mounted at `/api/work`, `/api/my-work`, and `/api/todo`.

### 4. Build & Test Verification
| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| `@mmp/shared` | `npm run build` | **PASSED** | Clean tsup build (ESM, CJS, DTS) |
| `@mmp/api` | `npx vitest run test/work_items_and_transitions.test.js` | **PASSED** | **19/19 tests pass** (traceability, state machine, self-approval guards, blocker reasons, scoping) |
| `@mmp/api` | `npm test` | **PASSED** | **84/84 tests pass** across all 8 test suites |
| `@mmp/web` | `tsc && vite build` | **PASSED** | Clean production bundle with code split chunks for all 5 Phase 3 screens |

---

### 5. Phase 4 Readiness
With Phase 3 complete and verified:
- Ready to proceed to **Phase 4: Auto-Assignment Engine & Team Workload (Screen 9)** upon user approval.

---

## Phase 4: Auto-Assignment Engine & Team Workload (Screen 9) (Completed & Verified)

### 1. Goals & Invariants Delivered
- **Workload Formula & Three Capacity Bands:**
  - $\text{workloadPct} = \text{round}((\sum \text{estimatedEffortHrs of open work items} / \text{weeklyCapacityHours}) \times 100)$
  - Standardized Capacity Bands:
    - **Healthy**: $< 65\%$ (Emerald/Green)
    - **High**: $65\% - 85\%$ (Amber)
    - **Overloaded**: $> 85\%$ (Rose/Red)
  - Workload metrics evaluate rolling 90-day `avgRevisions` per person across closed deliverables to assess quality and rework rates.
- **Explainable Auto-Assignment Engine (`assignment/service.js`):**
  - Triggered during deliverable creation or scheduling. **Never assigns silently**.
  - Candidate Pool: Candidates matched from the department responsible for `WORK_TYPE_DEPARTMENT_MAP[workType]`, active non-admin personnel.
  - Multi-factor deterministic ranking:
    1. Filter out candidate pool members who exceed capacity where possible; non-overloaded ($<85\%$) ranked ahead of overloaded members.
    2. Creative `team_member` preferred over managerial `team_lead`.
    3. Lowest current `workloadPct`.
    4. Lowest rolling 90-day `avgRevisions`.
    5. Highest available bandwidth (remaining capacity hours).
  - Generates clear, human-readable rationale: e.g. `"Recommended Owner: Jane Doe. Reason: lowest current workload (45%) + suitable skill in SEO & Content + 22h available bandwidth."`
  - Explicit `isOverloadWarning: true` emitted if all candidates in the department exceed 85% capacity.
- **Mandatory Assignment Override Audit Logging:**
  - When a Team Lead, Marketing Head, or Admin departs from the recommendation or overrides an existing assignee, a mandatory non-empty `overrideReason` is captured.
  - Stored in dedicated `AssignmentOverride` Mongoose collection with original recommendation, chosen owner, and audit trail.
  - Automatically emits `work_item.assignment_overridden` domain event and creates an immutable `ActivityEvent`.
- **Leading Indicator Early Warning Cockpit:**
  - Live capacity radar at `/workload` flags overloaded team members before deadlines slip and bottlenecks propagate to subsequent campaigns.

### 2. Frontend Screens Delivered
- **Screen 9: Team Workload (`/workload` - `TeamWorkloadPage.tsx`)**:
  - **Early Warning Cockpit Banner**: Dynamically highlights overloaded team members requiring immediate rebalancing.
  - **KPI Metric Strip**: Total Team Members, Total Bandwidth Hours, Allocated Hours, Available Capacity, Overall Avg Workload %, Overloaded Count, Total Open Deliverables.
  - **Department Accordions & Workload Cards**:
    - Grouped by department with average workload percentage and band distribution indicators.
    - Member cards featuring capacity badges (`Healthy`, `High`, `Overloaded`), animated progress bars, weekly allocated vs capacity hours, and rolling 90-day avg revisions.
    - Expandable deliverable drawer showing each member's active items, effort hours, overdue status, and deep links to `/work/:id`.
  - **Filter & Search Bar**: Quick filtering by department, capacity band (`Healthy`, `High`, `Overloaded`), and text search (name, email, job role).
  - **Interactive Auto-Assignment Modal**:
    - Test recommendations on demand by selecting Work Type, Estimated Effort Hours, and optional Deadline.
    - Displays recommended candidate with explainable rationale string, post-assignment simulated workload %, and bandwidth impact.
    - Depart from recommendation form requiring mandatory override reason with live validation.

### 3. Backend & Shared Schema Delivered
- **`@mmp/shared`**:
  - `CAPACITY_BANDS`: `['Healthy', 'High', 'Overloaded']` constant.
  - `assignmentRecommendSchema`: Validates `workType`, `estimatedEffortHrs`, `deadline`.
  - `assignmentOverrideSchema`: Validates `workItemId`, `recommendedPersonId`, `chosenPersonId`, `overrideReason`.
  - Exported TypeScript types: `CapacityBand`, `AssignmentRecommendInput`, `AssignmentOverrideInput`.
- **`apps/api` Modules**:
  - `src/modules/assignment/model.js`: `AssignmentOverride` Mongoose schema with indexes on `workItemId`, `chosenPersonId`, `createdAt`.
  - `src/modules/assignment/service.js`:
    - `calculateMemberWorkloadMetrics(personId)`
    - `recommendAssignee(criteria, user)`
    - `recordAssignmentOverride(data, user)`
    - `getTeamWorkload(filters, user)`
    - `listAssignmentOverrides(filters, user)`
  - `src/modules/assignment/controller.js` & `routes.js`: Mounted at `/api/assignment` (`/recommend`, `/override`, `/overrides`) and `/api/workload`.
  - Mounted in `apps/api/src/server.js`.

### 4. Build & Test Verification
| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| `@mmp/shared` | `npm run build` | **PASSED** | Clean tsup build (ESM, CJS, DTS) with capacity bands and assignment schemas |
| `@mmp/api` | `npx vitest run test/assignment_and_workload.test.js` | **PASSED** | **13/13 tests pass** (workload calculation, 3 capacity bands, ranking heuristics, explainable rationale, overload warnings, override logging) |
| `@mmp/api` | `npm test` | **PASSED** | **97/97 tests pass** across all 9 test suites |
| `@mmp/web` | `tsc && vite build` | **PASSED** | Clean production bundle (Screen 9 `TeamWorkloadPage-*.js` chunk generated, 0 TypeScript errors) |

---

### 5. Phase 5 Readiness
With Phase 4 complete and verified:
- Ready to proceed to **Phase 5: Feedback Loops, Revision Flags & Blockers (Screens 8 & 11)** upon user approval.

---

## Phase 5: Feedback Loops, Revision Flags & Blockers (Screens 8 & 11) (Completed & Verified)

### 1. Goals & Invariants Delivered
- **Structured 2-Entry Review Threads:**
  - Round-based review structure:
    - Entry 1: Reviewer feedback (`roundStatus = 'Revision Required' | 'Approved'`, `isResponse = false`). Only Team Lead, Marketing Head, or Admin can approve deliverables.
    - Entry 2: Assigned Owner response (`isResponse = true`).
  - Reviewer submitting `Revision Required` sets work item `status = 'Feedback'`, increments `revisions` count, and triggers automated revision flag check.
  - Reviewer submitting `Approved` sets work item `status = 'Approved'` and writes immutable `ActivityEvent`.
- **Automated Revision Flagging Engine:**
  - Invariant: Automatically creates `RevisionFlag` when a deliverable reaches $\ge 4$ revision rounds OR exceeds the owner's rolling 90-day baseline average by $> 1.0$.
  - Generates `revision.flagged` `ActivityEvent` and dispatches immediate notification to departmental Team Leads and Marketing Heads.
  - 48-Hour Unclassified Escalation Window: Flags unclassified after 48 hours are automatically flagged as `isEscalated = true` with critical escalation badges directed to the Marketing Head.
  - 7 Canonical Root Causes:
    1. `Brief unclear`
    2. `Creative direction unclear`
    3. `Skill gap`
    4. `Feedback inconsistency`
    5. `Excessive scope change`
    6. `TL approval delay`
    7. `Client/business requirement changed`
  - Classification is strictly restricted to Team Leads, Marketing Heads, or Admins.
- **Blocker Engine & Dependency Owner Alerting:**
  - Canonical 9 Blocker Reasons: *Waiting for feedback, Waiting for content, Waiting for data, Technical issue, Dependency, Client/business approval, Resource issue, Unclear requirement, Other*.
  - **Dependency Invariant Guard:** When reason is in `BLOCKER_DEPENDENCY_REASONS` (`Waiting for feedback`, `Waiting for content`, `Waiting for data`), a non-empty `dependencyOwnerId` is strictly required at schema and API levels.
  - Immediate multi-channel alerting: In-app notification + email notification dispatched immediately to the dependency owner.
  - Resolving blocker marks `status = 'Resolved'`, captures `resolutionNotes`, restores deliverable status to `In Progress`, and notifies deliverable owner.
  - Interactive "Ping Dependency Owner" reminder trigger via `/api/blockers/:id/notify`.

### 2. Frontend Screens Delivered
- **Screen 8: Feedback & Revision History (`/feedback` - `FeedbackPage.tsx`)**:
  - Live metric strip: In Feedback, Revision Flags, Escalated Flags (>48h SLA), Approved Deliverables.
  - Master-detail split layout:
    - Left column: Filterable list of deliverables with search, brand profile badges, revision counts, and flag indicators.
    - Right column: Full interactive review thread displaying chronological rounds with reviewer decision cards and owner response cards.
    - Reviewer action form for submitting round decisions (`Revision Required` vs `Approved`).
    - Owner response form for replying to comments and submitting revised links.
    - Flagged revision banner with "Classify Root Cause" modal.
- **Screen 11: Issues & Blockers (`/issues` - `IssuesBlockersPage.tsx`)**:
  - Operational console with tabs for **Active Blockers** and **Revision Flags**.
  - KPI banner: Active Blockers, Long-Blocked (>48h SLA), Revision Flags, 48h Escalations to Marketing Head.
  - Active Blocker Cards:
    - Displays blocker reason, blocked duration (hours & days), context notes, and highlighted dependency owner card.
    - Quick actions: "Ping Owner" reminder button, "Resolve & Unblock" modal.
    - "+ Report Deliverable Blocker" modal enforcing mandatory dependency owner selection when reason requires it.
  - Revision Flag Cards:
    - Displays revision counts vs owner baseline, root-cause status badge, and >48h escalation badges.
    - Inline "Classify Root Cause" modal with dropdown of the 7 fixed causes and notes.

### 3. Backend & Shared Schema Delivered
- **`@mmp/shared`**:
  - `FEEDBACK_ROUND_STATUSES`: `['Revision Required', 'Approved']`.
  - `feedbackEntryCreateSchema`: Validates `workItemId`, `round`, `roundStatus`, `text`, `isResponse`, `attachments`.
  - `revisionClassifySchema`: Validates `rootCause` against the 7 fixed taxonomies.
  - `blockerCreateSchema`: Validates `workItemId`, `reason`, `notes`, with `.refine()` enforcing mandatory `dependencyOwnerId` when reason is in `BLOCKER_DEPENDENCY_REASONS`.
  - `blockerResolveSchema`: Validates `resolutionNotes` and `resumeStatus`.
- **`apps/api` Modules**:
  - `src/modules/feedback/`:
    - `model.js`: `FeedbackEntry` and `RevisionFlag` models with indexes and `isOver48HoursUnclassified` virtual.
    - `service.js`: `getFeedbackForWorkItem`, `createFeedbackEntry`, `checkAndCreateRevisionFlag`, `classifyRevisionFlag`, `listRevisionFlags`, `listFeedbackThreads`.
    - `controller.js` & `routes.js`: Mounted at `/api/feedback` and `/api/revisions`.
  - `src/modules/blockers/`:
    - `model.js`: `Blocker` model with indexes on `workItemId` and `dependencyOwnerId`.
    - `service.js`: `createBlocker`, `resolveBlocker`, `notifyDependencyOwner`, `listBlockers`.
    - `controller.js` & `routes.js`: Mounted at `/api/blockers`.
  - Mounted in `apps/api/src/server.js`.

### 4. Build & Test Verification
| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| `@mmp/shared` | `npm run build` | **PASSED** | Clean tsup build with feedback, revision flag, and blocker schemas |
| `@mmp/api` | `npx vitest run test/feedback_and_blockers.test.js` | **PASSED** | **15/15 tests pass** (two-entry rounds, owner ownership guards, auto-flagging on 4th round, 7 root causes classification, escalation window, dependency owner mandatory validation, resolution, reminder notify) |
| `@mmp/api` | `npm test` | **PASSED** | **112/112 tests pass** across all 10 test suites |
| `@mmp/web` | `tsc && vite build` | **PASSED** | Clean production bundle (Screen 8 `FeedbackPage-*.js` and Screen 11 `IssuesBlockersPage-*.js` chunks generated, 0 TypeScript errors) |

---

### 5. Phase 6 Readiness
With Phase 5 complete and verified:
- Proceeded to **Phase 6: Global Filter Bar & Team Dashboard (Screen 2)**.

---

## Phase 6: Global Filter Bar & Team Dashboard (Status: COMPLETE)

### 1. Executive Summary
Phase 6 delivered the central executive cockpit and the universal cross-cutting filtering infrastructure for HACA Team-Space. A universal, URL-synced `GlobalFilterContext` and glassmorphic `GlobalFilterBar` enable instant filtering across Brand Profiles, Departments, Months, and Deliverable Statuses. The complete 9-section `TeamDashboardPage` (`/dashboard` - Screen 2) provides the Marketing Head, Team Leads, and Team Members with real-time operational visibility into monthly targets, execution KPIs, today's immediate priorities, creative production output, campaign sprints, team workload distribution, lead funnel pacing, issues/blockers, and recent platform activity.

All data aggregations are strictly scoped via `resolveScope(user, filters)`, preventing unauthorized data leakage across brand profiles and department boundaries, backed by an optimized compound index on `WorkItem`.

---

### 2. Frontend Screens & Components Delivered
- **`GlobalFilterContext.tsx` (`apps/web/src/context/GlobalFilterContext.tsx`)**:
  - URL `useSearchParams` two-way synchronization for `profileId`, `departmentId`, `ownerId`, `campaignId`, `month`, and `status`.
  - Exposes `filters`, `setFilter`, `resetFilters`, `activeFilterCount`, and computed `queryParams` dictionary for seamless API query string generation.
- **`GlobalFilterBar.tsx` (`apps/web/src/components/GlobalFilterBar.tsx`)**:
  - Sticky glassmorphic bar (`glass-panel rounded-2xl border border-white/80 backdrop-blur-md`).
  - Brand Profile selector pills with active visual highlights.
  - Department dropdown populated from active organization departments.
  - Month picker defaulting to current active month.
  - Status filter dropdown matching `WORK_ITEM_STATUSES`.
  - Active filter badge counter and quick "Reset" action.
- **Screen 2: Team Dashboard (`/dashboard` - `TeamDashboardPage.tsx`)**:
  - **Section 1: Monthly Targets Strip**:
    - Revenue, Leads, Qualified Leads, and Budget progress cards with progress bars and percentage achieved calculations.
    - Quick link to Target Setup modal / Campaigns list.
  - **Section 2: KPI Strip**:
    - Execution pulse cards: Total Deliverables, In Progress, In Feedback, Blocked, Approved, Published, and Overdue.
    - Interactive click-through deep links directly navigating to `/work?status=...`.
  - **Section 3: Today's Priorities**:
    - Focused operational queue of deliverables due today or overdue.
    - Priority indicators, brand badges, owner avatars, status pills, and direct jump to deliverable detail.
  - **Section 4: Creative Production Stats**:
    - Production output breakdown by work type (Reels, Static Posts, Carousels, Stories, Ad Copies, Blogs).
    - Departmental throughput comparison bars.
  - **Section 5: Campaign Progress**:
    - Active campaign sprints with progress bars, due date indicators, and budget pacing.
  - **Section 6: Team Workload**:
    - Team member capacity distribution cards with utilization bands (Balanced, High, Overloaded).
    - Visual alerts for overloaded team members (>100% capacity).
  - **Section 7: Lead Funnel Snapshot**:
    - Qualified lead target vs actual, conversion rate estimates, and deep-link to Lead Funnel analytics.
  - **Section 8: Issues & Blockers**:
    - Active blocker cards with dependency owner callouts and SLA duration badges.
    - Excessive revision flags with root cause badges and links to `/issues`.
  - **Section 9: Recent Activity Feed**:
    - Chronological platform audit timeline of recent `ActivityEvent` records with actor names and entity links.

---

### 3. Backend & API Delivered
- **Optimized Compound Index**:
  - Added `{ profileId: 1, departmentId: 1, status: 1, deadline: 1 }` to `WorkItem` model (`apps/api/src/modules/workItems/model.js`) for lightning-fast multi-dimensional dashboard aggregations.
- **`dashboard.service.js` (`apps/api/src/modules/reports/dashboard.service.js`)**:
  - Implemented `getDashboardOverview(filters, user)`:
    - Resolves authorization scope via `await resolveScope(user, filters)`.
    - Simultaneously aggregates Targets, WorkItem KPIs, Today's Priorities, Creative Stats, Campaign Sprints, Team Workloads, Funnel Metrics, Blockers, and Recent Activities.
    - Implemented `getDashboardSummary(filters, user)` for high-level widget consumption.
- **Controller & Routes (`apps/api/src/modules/reports/`)**:
  - `controller.js`: Mounted `getDashboardOverviewHandler` and `getDashboardSummaryHandler`.
  - `dashboard.routes.js`: Configured `/overview`, `/summary`, `/` and `/:role` routes with authentication and validation.
- **Automated Vitest Test Suite (`apps/api/test/dashboard_and_filters.test.js`)**:
  - 3 comprehensive integration tests asserting:
    1. Full 9-section dashboard response structure and metric calculations.
    2. Global filter synchronization (filtering by profile restricts KPIs and deliverables to that profile).
    3. Role-based scoping (team members only see deliverables and targets within their authorized profile scope).

---

### 4. Build & Test Verification
| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| `@mmp/api` | `npx vitest run test/dashboard_and_filters.test.js` | **PASSED** | **3/3 tests pass** (9 sections aggregation, profile filter synchronization, role-based scoping) |
| `@mmp/api` | `npm test` | **PASSED** | **115/115 tests pass** across all 11 test suites |
| `@mmp/web` | `tsc && vite build` | **PASSED** | Clean production bundle (`TeamDashboardPage-*.js` chunk generated, 0 TypeScript errors) |

---

### 5. Phase 7 Readiness
With Phase 6 complete and verified:
- Proceeded to **Phase 7: Automation Rules, Reports & Notifications (Screen 14)**.

---

## Phase 7: Automation Rules, Reports & Notifications (Status: COMPLETE)

### 1. Executive Summary
Phase 7 delivered the centralized automation and intelligence core of HACA Team-Space. The platform now features the **7 standard Automation Rules** (managing month-end scorecard runs, overdue deliverable escalations, stagnant task warnings, cross-functional blocker alerts, revision pattern detection, LeadSquared live sync, and weekly marketing digests) with built-in execution idempotency, and the **6 HACA Team-Space Report Definitions** with on-demand HTML email generation and live interactive reporting.

Frontend Screen 14 (`/reports` - `ReportsPage.tsx`) provides an executive console with tabs for Report Definitions, Automation Rules, and a Live Interactive Viewer with responsive glass aesthetics.

---

### 2. Frontend Screens & Components Delivered
- **Screen 14: Reports and Automation (`/reports` - `ReportsPage.tsx`)**:
  - **Tab 1: Report Definitions (6 Reports)**:
    - Rich cards for Weekly Marketing, Monthly Performance Scorecard, Creative Production, Lead Funnel & CPL, Team Performance Digest, and Campaign Deep-Dive.
    - Cadence badges (`Weekly`, `Monthly`, `On Demand`), schedule details, and recipient tags.
    - Interactive "Generate Now" button triggering instant execution with live spinner and embedded HTML preview modal.
    - Quick "Copy HTML" and "View Live" buttons.
  - **Tab 2: Automation Rules (7 Rules)**:
    - Interactive rule management console for the 7 standard rules.
    - Active/Paused animated toggle switch (persisting state to backend).
    - Trigger pills (`cron`, `scheduled`, `event`) and schedule descriptions.
    - Last-run status indicators (`SUCCESS`, `RUNNING`, `FAILED`, `IDLE`) with execution summaries and timestamps.
    - "Run Now" on-demand trigger button with immediate toast feedback.
    - "View Config & Logs" modal showing complete execution payloads and JSON configurations.
  - **Tab 3: Live Interactive Viewer**:
    - Report selector dropdown with dynamic scoped data rendering.
    - Summary KPI metric card strip.
    - Dynamic data tables with styled headers, zebra striping, and cell formatting.
    - "Copy HTML" and "Reload" controls.

---

### 3. Backend, Shared Schemas & Jobs Delivered
- **`@mmp/shared`**:
  - `AUTOMATION_RULE_KEYS`: `['month_end_report', 'overdue_escalation', 'todo_escalation', 'blocker_dependency_alert', 'revision_pattern_flag', 'lsq_live_sync', 'weekly_report']`.
  - `REPORT_KEYS`: `['weekly_marketing', 'monthly_scorecard', 'creative_production', 'lead_funnel_cpl', 'team_performance', 'campaign_deepdive']`.
  - `REPORT_CADENCES`: `['Weekly', 'Monthly', 'On Demand']`.
  - `automationRuleToggleSchema`, `automationRuleRunSchema`, `reportGenerateSchema`.
- **`apps/api/src/modules/automation/`**:
  - `model.js`: `AutomationRule` Mongoose model.
  - `runner.js`: Execution runner implementing logic for all 7 rules with notification deduplication and SLA escalation (immediate owner ping, 4h department lead escalation).
  - `service.js`: Rule querying, toggle management, and on-demand trigger dispatcher.
  - `controller.js` & `routes.js`: Mounted at `/api/automation/rules` and `/api/automation`.
- **`apps/api/src/modules/reports/`**:
  - `model.js`: `ReportDefinition` Mongoose model.
  - `service.js`: Report generation engines for all 6 reports under `resolveScope(user, filters)` and branded HTML email generator.
  - `controller.js` & `routes.js`: Mounted at `/api/reports/definitions`, `/api/reports/definitions/:key/generate`, `/api/reports/view/:key`, `/api/reports/export`.
- **`apps/api/src/modules/jobs/processors.js`**:
  - Wired BullMQ queue job handlers (`runOverdueEscalationJob`, `runTodoEscalationJob`, `runBlockerAlertsJob`, `runWeeklyReportJob`, `runMonthEndReportJob`, `runLsqSyncJob`) to the automation engine.
- **`apps/api/test/automation_and_reports.test.js`**:
  - 13 comprehensive integration tests asserting:
    1. Retrieval and validation of the 7 standard automation rules.
    2. Active/paused toggling.
    3. Overdue deliverable notification dispatch (owner ping + 4h lead escalation).
    4. Stale task identification and alerting.
    5. Blocker dependency cross-team alerts.
    6. Retrieval and validation of the 6 standard report definitions.
    7. On-demand generation of all 6 reports with HTML rendering and data accuracy.
    8. Idempotency guarantees preventing duplicate notification spam on reruns.

---

### 4. Build & Test Verification
| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| `@mmp/shared` | `npm run build` | **PASSED** | Clean tsup build with Phase 7 automation and report schemas |
| `@mmp/api` | `npx vitest run test/automation_and_reports.test.js` | **PASSED** | **13/13 tests pass** (7 automation rules, 6 report definitions, idempotency) |
| `@mmp/api` | `npm test` | **PASSED** | **128/128 tests pass** across all 12 test suites |
| `@mmp/web` | `tsc && vite build` | **PASSED** | Clean production bundle (Screen 14 `ReportsPage-*.js` chunk generated, 0 TypeScript errors) |

---

### 5. Phase 8 (LeadSquared & Data Center) Status: COMPLETE
Phase 7 transitioned seamlessly into Phase 8.

---

## Phase 8: LeadSquared (LSQ) Integration & Data Center (Status: COMPLETE)

### 1. Executive Summary
Phase 8 delivered complete bi-directional LeadSquared (LSQ) CRM synchronization, data integrity guards, lead funnel analytics, and data hygiene remediation:
- **Read-Authoritative Architectural Guarantee**: LSQ is established as the authoritative source of truth. Direct mutations (POST, PUT, PATCH, DELETE) to lead records and funnel stages via the HACA Team-Space API are strictly blocked with `HTTP 405 READ_AUTHORITATIVE_CONSTRAINT`.
- **Inbound Lead Auto-Task Creation**: Inbound WhatsApp leads (`WhatsApp Inbound`) automatically spawn a prioritized `WorkItem` assigned to the WhatsApp Marketer (or WhatsApp department) with an SLA turnaround deadline and activity audit event.
- **Idempotent Sync Engine**: Idempotent synchronization keyed on `lsqLeadId` with live LSQ REST API integration and an offline deterministic fixture engine generating 12 funnel stages, 19 lead acquisition sources, and 7 brand profiles.
- **Screen 12: Lead Funnel (`/leads`)**: Visual 12-stage pipeline conversion and drop-off analysis, executive metric strip ($CPL = \frac{\text{Spend}}{\text{Ad Leads}}$, $CPQL = \frac{\text{Spend}}{\text{Qualified Leads}}$, $\text{Qualified \%} = \frac{\text{Qualified}}{\text{Total}} \times 100$), and 19-channel source acquisition breakdown.
- **Screen 13: Data Center (`/data-center`)**: LSQ sync health gauge (96%+ health score), orphan and unmapped source tracking, manual sync trigger modal, and discrepancy remediation console allowing the Marketing Head to assign missing brand profiles and map canonical channels.

---

### 2. Frontend Screens Delivered

#### Screen 12: Lead Funnel (`/leads`)
- **Executive KPI Metric Strip**:
  - **Total Pipeline**: Total inbound leads and paid ad-generated volume.
  - **Qualified Leads**: Actual qualified leads vs target with percentage achieved.
  - **Cost Per Lead (CPL)**: $\frac{\text{Spend}}{\text{Ad Leads}}$ based on active MonthlyTarget budget.
  - **Cost Per Qualified Lead (CPQL)**: $\frac{\text{Spend}}{\text{Qualified Leads}}$ efficiency index.
  - **Pipeline Qualification Rate**: $\frac{\text{Qualified}}{\text{Total}} \times 100$ conversion rate.
- **12-Stage Visual Funnel**:
  - Waterfall progression for: Total Leads, Not Contacted, Not Answered, Interested, Qualified Leads, Call Back, Payment Received, Not Interested, Not a Potential, Not Answered (Multiple), Reconnected, Not Eligible.
  - Real-time conversion drop-off indicators, stage volume counts, and milestone highlights.
- **19-Channel Acquisition Mix**:
  - Filterable tabs (All 19, Paid Ads 4, WhatsApp Inbound, Organic/Referral).
  - Searchable data table with channel classification, lead volume, pipeline share %, qualified count, and qualification rate %.
- **Recent Synced Leads**:
  - Direct feed of synced leads showing LSQ ID, contact details, brand profile, stage, score, and sync timestamp.

#### Screen 13: Data Center & LSQ Sync Hygiene (`/data-center`)
- **Sync Health Score Gauge**: Dynamic health index measuring clean vs discrepancy ratio.
- **Read-Authoritative Guard Banner**: Explicit documentation of the CRM single source of truth and HTTP 405 constraint enforcement.
- **Sync Trigger Console**: On-demand sync modal with customizable batch sizes and test discrepancy simulation.
- **Discrepancy Remediation Console**:
  - Filter tabs for Missing Brand Profile, Unmapped Lead Source, and All Discrepancies.
  - Actionable resolution modal allowing Marketing Head/Admin to map unrouted leads to one of 7 brand profiles and one of 19 canonical lead sources (`PATCH /api/datacenter/discrepancies/:id/resolve`).

---

### 3. Backend, Shared Schemas & Tests Delivered
- **`@mmp/shared`**:
  - `PAID_AD_LEAD_SOURCES`: `['Facebook Lead Ads', 'Google Ads', 'Online Campaigns (SMM)', 'Meta Re-Engaged Leads']`.
  - `leadDiscrepancyResolveSchema` and `lsqSyncTriggerSchema`.
- **`apps/api/src/modules/leads/`**:
  - `model.js`: `Lead` Mongoose schema with `lsqLeadId`, `profileId`, `leadSource`, `stage`, `score`, `ownerEmail`, `syncStatus`, `discrepancyReason`, compound indexes.
  - `lsqAdapter.js`: LSQ REST API adapter with deterministic fixture engine for offline testing.
  - `service.js`: `syncLsqLeads`, `createWhatsAppInboundTask`, `getLeadFunnelMetrics`, `getDataCenterStatus`, `resolveDiscrepancy`.
  - `controller.js` & `rejectLeadModificationHandler`: 405 handlers enforcing read-authoritative rules.
  - `routes.js` & `datacenter.routes.js`: Mounted at `/api/leads` and `/api/datacenter`.
- **`apps/api/test/leads_and_datacenter.test.js`**:
  - 9 comprehensive integration tests verifying:
    1. LSQ idempotent sync and auto-task generation for WhatsApp Inbound leads.
    2. Read-authoritative constraint returning HTTP 405 `READ_AUTHORITATIVE_CONSTRAINT` on POST, PUT, PATCH, DELETE.
    3. Lead funnel analytics with 12 stages, 19-source mix, and CPL/CPQL math.
    4. Data Center sync health score calculation, discrepancy listing, and remediation.
    5. On-demand manual sync trigger.

---

### 4. Build & Test Verification
| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| `@mmp/shared` | `npm run build` | **PASSED** | Clean tsup build with Phase 8 lead schemas |
| `@mmp/api` | `npx vitest run test/leads_and_datacenter.test.js` | **PASSED** | **9/9 tests pass** (idempotency, WhatsApp task, 405 guards, funnel, discrepancy resolution) |
| `@mmp/api` | `npm test` | **PASSED** | **137/137 tests pass** across all 13 test suites |
| `@mmp/web` | `tsc && vite build` | **PASSED** | Clean production bundle (`LeadFunnelPage-*.js`, `DataCenterPage-*.js` chunks, 0 TS errors) |

---

### 5. Phase 9 (Performance Dimensions, Hardening & QA) Status: COMPLETE
Phase 8 transitioned cleanly into Phase 9.

---

## Phase 9: Performance Dimensions, Hardening & QA (Status: COMPLETE)

### 1. Executive Summary
Phase 9 successfully concluded the Master Build Plan for the HACA Team-Space:
- **5 Performance Dimensions Calculation Service (`modules/people/metrics.js`)**:
  - Implemented the canonical multi-dimensional evaluation model specified in Spec Section 8.7:
    1. **Output**: Completed deliverables count, in-progress items, creative volume, and executed campaigns count.
    2. **Efficiency**: Average completion time ($T_{\text{finish}} - T_{\text{start}}$ in hours), deadline adherence %, revision rate %.
    3. **Quality**: First-time approval rate %, rejection rate %, multi-revision re-edit rate %, and 1–10 quality score index.
    4. **Collaboration**: Average feedback response turnaround, blocker resolution duration, dependency delay incidents caused, and 0–100 collaboration score.
    5. **Business Impact**: Attributable inbound leads and qualified leads mapped to executed brand campaigns, qualification rate %, and overall composite performance index.
- **API Performance Endpoints**:
  - `GET /api/people/:id/performance`: Scoped individual performance dimension evaluation.
  - `GET /api/people/performance/team`: Team-wide performance aggregation.
- **Production Indexing & Query Optimizations**:
  - Added optimized compound indexes on `WorkItem` (`{ 'blocker.dependencyOwnerId': 1 }`, `{ isBlocked: 1 }`, `{ workType: 1, status: 1 }`), `Campaign` (`{ profileId: 1, status: 1 }`, `{ departmentId: 1, status: 1 }`, `{ ownerId: 1, status: 1 }`, `{ startDate: 1, endDate: 1 }`), and `ActivityEvent` (`{ actorId: 1, timestamp: -1 }`).
- **Security & Hardening Verification**:
  - Helmet CSP headers, rate-limiting (`express-rate-limit`), cookie protection, parameter pollution protection (`hpp`), input sanitization, and sensitive data redaction in Pino logs.
- **Comprehensive End-to-End Test Suite (`phase9_mos_e2e.test.js`)**:
  - 11 comprehensive tests asserting the complete lifecycle workflow from Target $\rightarrow$ Campaign $\rightarrow$ WorkItem $\rightarrow$ Feedback Loop $\rightarrow$ Blocker $\rightarrow$ LSQ Sync $\rightarrow$ Authoritative Guard $\rightarrow$ Monthly Scorecard Report $\rightarrow$ Performance Dimensions.

---

### 2. Final Verification Summary
| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| **Full API Suite** | `npm test` | **PASSED** | **148/148 tests pass** across all 14 test suites |
| **Phase 9 E2E Suite** | `npx vitest run test/phase9_mos_e2e.test.js` | **PASSED** | **11/11 tests pass** (Target $\rightarrow$ Campaign $\rightarrow$ Work $\rightarrow$ Feedback $\rightarrow$ Blocker $\rightarrow$ Report $\rightarrow$ 5 Dimensions) |
| **Web Production Build** | `tsc && vite build` | **PASSED** | **100% production build clean** with zero TypeScript errors across all 14 screens |

---

## Phase 10: Executive Role Addition (Status: COMPLETE)

### 1. Executive Summary
Phase 10 introduced the fifth canonical role, `'executive'`, designed for company leadership (CEO, Business Head, Board Directors). The executive role provides complete read-only visibility into all marketing operations, campaigns, deliverables, feedback threads, lead funnels, and reports across all 7 brand profiles (`personScope: 'all'`, all 7 profiles assigned by default), while strictly prohibiting any data creation, modification, approval, or deletion (HTTP 403 Forbidden across all write routes).

---

### 2. Architecture & Backend Implementation
1. **Canonical Roles & Permissions (`@mmp/shared`)**:
   - `ROLE_KEYS = ['admin', 'marketing_head', 'executive', 'team_lead', 'team_member']`.
   - New permission keys:
     - `portal.view`: Universal read-only permission covering all portal read endpoints (dashboard, campaigns, work items, calendar, feedback, blockers, leads, datacenter, reports).
     - `people.view`: Read-only directory access with contact information (email and phone) omitted.
   - `ROLE_PERMISSIONS.executive = ['portal.view', 'people.view', 'target.view', 'lead.view', 'datacenter.view', 'analytics.team', 'report.view']`.
   - `ROLE_PERMISSIONS.admin` derives all permission keys dynamically.
   - `ROLE_PERMISSIONS.marketing_head` explicitly includes `portal.view` and `people.view`.
2. **Permission Middleware (`apps/api/src/middleware/requirePermission.js`)**:
   - Implemented and exported `requireAnyPermission(...perms)` to support routes accessible by either role-specific permissions or universal `portal.view`.
3. **Row-Level Scoping (`apps/api/src/lib/scope.js`)**:
   - For `role === 'executive'`: returns all profiles in `user.profileAccess` (all 7 profiles by default) and `personScope: 'all'` (`allowedPersonIds = null`, `canAccessPerson: true`).
4. **Data Redaction & Isolation (`modules/people/`)**:
   - In `people/service.js` and `people/routes.js`: when caller has `executive` role or lacks `user.manage`/`people.assign`, `email` and `phone` are sanitized (omitted) from all person listings and profile detail queries.
   - Excluded `executive` from candidate selection pools (`assignment/service.js`), operational workload calculations (`modules/people/`), and team performance digest queries (`metrics.js`).
5. **Access Control & Security Guards (`modules/access/`, `modules/users/`)**:
   - Public `POST /api/v1/access/request` rejects requests for `executive` or `admin`.
   - Only `admin` can grant `executive` role or approve access requests for `executive`.
   - `marketing_head` is barred from granting `executive` role, editing `executive` accounts, or suspending `executive` users (returns HTTP 403 `CANNOT_MODIFY_PROTECTED_ROLE`).
6. **Route Protection Verification**:
   - GET endpoints across all modules accept `portal.view` (or specific view permission).
   - Mutation endpoints (POST, PATCH, PUT, DELETE) require write permissions (`work.create`, `work.request`, `campaign.manage`, `target.manage`, `feedback.give`, `automation.manage`, `report.configure`), returning HTTP 403 for executive callers.
   - Report generation endpoints (`POST /api/reports/definitions/:key/generate` and `POST /api/reports/:key/generate`) require `requireAnyPermission('report.configure', 'campaign.manage')`, blocking executive generation while allowing reading reports.

---

### 3. Data Migration & Demo Seeding
1. **Migration Scripts (`apps/api/scripts/migrate-user-to-person.js`, `scripts/migrate-legacy-roles.js`)**:
   - Updated `DEFAULT_ROLE_MAP`:
     - `management` $\rightarrow$ `executive` (Active, all 7 profiles, empty `reportsToIds`)
     - `viewer` $\rightarrow$ `executive` (Active, all 7 profiles, empty `reportsToIds`)
     - `dept_lead` $\rightarrow$ `suspended`
     - `dept_staff` $\rightarrow$ `suspended`
2. **Demo Cohort Seeding (`scripts/demo-users.json`, `scripts/seed-demo-users.js`)**:
   - Added `Demo Executive` (`executive@demo.haca.local`, password `demoPassword123!`) with all 7 brand profiles assigned and status active, expanding the demo roster to 10 users.

---

### 4. Frontend UI Implementation (`apps/web`)
1. **Navigation & Routing (`Layout.tsx`, `App.tsx`)**:
   - `RootRedirect`: `executive` lands on `/dashboard`.
   - Hides `/my-work` from category navigation and sidebar when current user has `executive` role.
2. **Read-Only UI Protections**:
   - `TeamDashboardPage.tsx`: Hides "New Deliverable" button for non-creators; maps `executive` to "Executive" display badge.
   - `CalendarPage.tsx`: Hides "New Deliverable" button.
   - `WorkListPage.tsx`: Hides "New Work Item" button.
   - `ReportsPage.tsx`: Hides "Generate Now" action button.
   - `TeamWorkloadPage.tsx`: Hides "Auto-Assign Deliverable" action.
   - `TodoPrioritiesPage.tsx`: Hides quick status transition buttons for `executive`.
   - `UsersPage.tsx`: Hides "Add New User", omits contact fields, disables edit/suspend/reset actions, and renders a "Protected" badge on executive accounts.

---

### 5. Build & Test Verification
| Suite | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| **Executive Role Suite** | `npx vitest run test/executive_role.test.js` | **PASSED** | **53/53 tests pass** (contract snapshot, scoping, route walker with 200 on reads and 403 on writes, email/phone masking, candidate/workload exclusion, security guards) |
| **Reset & Seed Suite** | `npx vitest run test/reset_and_demo_seed.test.js` | **PASSED** | **14/14 tests pass** (10 demo users verified including Demo Executive) |
| **Full API Test Suite** | `npx vitest run` | **PASSED** | **202/202 tests pass** across all 15 test suites with 0 failures |
| **Shared Package Build** | `npm run build` in `packages/shared` | **PASSED** | Clean tsup build with 5 roles and `portal.view`/`people.view` emitted |
| **Web Production Build** | `npm run build` in `apps/web` | **PASSED** | Clean production build with **0 TypeScript errors** |

---

## Role Fix Pass 1: Session and Security (Status: COMPLETE)

### 1. Executive Summary
Pass 1 resolves all high-priority session stability, authentication, and core security constraints defined in Section 5 of `docs/ROLE_FIX_PLAN.md` and verified in `docs/ROLE_FIX_VERIFICATION.md` (A1–A7, A9, A10, B10, D8). All changes adhere strictly to the engineering defaults in Section 7. Every item includes full test coverage asserting both allowed and denied paths across all 5 canonical roles (`admin`, `marketing_head`, `executive`, `team_lead`, `team_member`).

### 2. Changes Implemented by Item

| ID | Item | Target File(s) | Implementation Details |
| :--- | :--- | :--- | :--- |
| **A1** | Silent Token Refresh | `apps/web/src/lib/api.ts` | Implemented an in-flight token refresh mutex (`refreshPromise`) and retry queue in `apiFetch`. On HTTP 401, invokes `POST /api/auth/refresh` once, replaying queued requests on success or safely redirecting to `/login` with `from` parameter on failure. Excludes auth endpoints to prevent loops. |
| **A2** | Reject Unauthenticated Sockets | `apps/api/src/server.js` | Replaced unauthenticated `next()` fallback in Socket.io handshake middleware with `return next(new Error('Authentication failed: Valid accessToken required'))`. Catches invalid/expired tokens and rejects with explicit auth error. |
| **A3** | Single-Domain Cookies | `apps/api/src/modules/auth/controller.js` | Updated `getCookieOptions` and `logout` clear options from `sameSite: isProd ? 'none' : 'lax'` to `sameSite: 'lax'` for single-domain deployment, respecting `COOKIE_DOMAIN`. |
| **A4** | Credentials Repository Hygiene | `.gitignore`, `scripts/seed-demo-users.js`, `apps/api/src/config/env.js` | Untracked `docs/USERS_AND_PASSWORDS.md` from git index; added credentials patterns to `.gitignore`. Enforced `min(8)` on `DEMO_SEED_PASSWORD`. Added runtime abort guard in `seed-demo-users.js` if `NODE_ENV === 'production'`. |
| **A5** | Restrict Report 'Generate Now' | `apps/api/src/modules/reports/routes.js` | Replaced `requireAnyPermission('report.configure', 'campaign.manage')` on `POST /definitions/:key/generate` and `POST /:key/generate` with `requirePermission('report.configure')`. Only `admin` and `marketing_head` can trigger on-demand reports; `team_lead`, `executive`, and `team_member` receive 403 Forbidden. |
| **A6** | Read-Authoritative LSQ Leads | `apps/api/src/modules/leads/model.js`, `apps/api/src/modules/leads/service.js`, `apps/api/src/modules/leads/lsqAdapter.js` | Preserved LSQ lead data integrity in `resolveDiscrepancy`. Operator resolution updates `syncStatus = 'synced'`, `resolvedAt`, `resolvedById`, and `resolutionNotes` without mutating/overwriting LSQ-owned `profileId` or `leadSource`. Direct mutations via POST/PUT/PATCH/DELETE on `/api/leads` remain strictly blocked with 405 Method Not Allowed. Added `mockLeads` support to `lsqAdapter`. |
| **A7** | Block Deleting Campaigns with Work Items | `apps/api/src/modules/campaigns/service.js` | Added pre-deletion count check `WorkItem.countDocuments({ campaignId: id })`. If child work items exist, throws HTTP 400 with `CAMPAIGN_HAS_WORK_ITEMS` instructing the operator to archive the campaign instead of deleting it. |
| **A8** | Head Cannot Edit Other Heads | `apps/api/src/modules/people/service.js` | *Skipped per plan:* Verified as NOT AN ISSUE in Pass 0 (`apps/api/src/modules/people/service.js:185` already enforces 403). |
| **A9** | Change Password & Rate Limits | `packages/shared/src/index.ts`, `apps/api/src/modules/auth/routes.js`, `controller.js`, `service.js` | Added `changePasswordSchema` to `@mmp/shared` (min 8 chars, 1 uppercase, 1 number). Registered `POST /api/auth/change-password` with bcrypt verification and hashing. Added strict rate limiting (5 req / 15m) to `POST /api/auth/forgot-password`. |
| **A10** | Protect Docs Outside Development | `apps/api/src/modules/docs/routes.js` | Updated Swagger/OpenAPI guard from `env.NODE_ENV === 'production'` to `env.NODE_ENV !== 'development'`, requiring authentication and `settings.manage` (Admin only) in staging and test environments. |
| **A11** | Access Request Alert Dispatch | `apps/api/src/modules/access/service.js` | *Skipped per plan:* Verified as NOT AN ISSUE in Pass 0 (already notifies all active admins via deduplicated Set). |
| **B10** | WhatsApp Fallback Campaign Target | `apps/api/src/modules/leads/service.js` | In `createWhatsAppInboundTask`, dynamically queries active `MonthlyTarget` for the lead's profile (or current month) and attaches `targetId: target._id` during fallback campaign creation, ensuring Mongoose validation succeeds. |
| **D8** | LSQ Environment Configuration | `apps/api/src/config/env.js`, `apps/api/.env.example` | Added `LSQ_ACCESS_KEY`, `LSQ_SECRET_KEY`, `LSQ_HOST_URL`, and `LSQ_MOCK_MODE` to `envSchema` and documented in `.env.example`. |

---

### 3. Verification & Acceptance Results

- **Acceptance Criterion ("Done when"):**
  1. *The app refreshes silently after the token expires:* Verified via `apps/web/src/lib/api.ts` refresh mutex and retry queue on 401.
  2. *Unauthenticated sockets are rejected:* Verified via `apps/api/test/pass1_session_security.test.js` (unauthenticated and bad tokens receive Error in middleware).
  3. *A team lead gets 403 on Generate Now:* Verified on `POST /api/reports/definitions/:key/generate` (Admin/Head: 200; Team Lead/Executive/Member: 403).
  4. *No route can edit a lead:* Verified on `/api/leads` (405 on POST/PUT/PATCH/DELETE) and `/api/leads/datacenter/:id/resolve` (LSQ `leadSource` and `profileId` are strictly immutable).
  5. *Deleting a campaign with work items is refused:* Verified via HTTP 400 `CAMPAIGN_HAS_WORK_ITEMS` on `/api/campaigns/:id`.
  6. *The credentials file is out of git:* Verified via `git rm --cached docs/USERS_AND_PASSWORDS.md` and `.gitignore` update.
  7. *The WhatsApp task never creates a campaign without a target:* Verified via Mongoose schema validation with dynamically attached `MonthlyTarget` `targetId`.

- **Test Suite Results:**
  - Dedicated Pass 1 Suite: `npx vitest run test/pass1_session_security.test.js` $\rightarrow$ **19/19 tests passed** covering all 5 roles.
  - Complete API Test Suite: `npm test` $\rightarrow$ **16 test files passed, 231 tests passed** (0 failures).
  - Web App Tests: `npm test` in `apps/web` $\rightarrow$ **1 test passed**.
  - Typecheck: `npm run typecheck` across all workspaces $\rightarrow$ **0 errors**.
  - Code Style: Formatted with Prettier across all modified modules.

---

### 4. Manual Verification Script for Pass 1 (from Section 6)

| Role | Manual Checks to Perform | Expected Outcome |
| :--- | :--- | :--- |
| **Admin** | 1. Stay signed in past 15 minutes; trigger background data fetch.<br>2. Try connecting socket with invalid token.<br>3. Open Reports $\rightarrow$ click "Generate Now".<br>4. Attempt to delete a campaign that has deliverables.<br>5. Delete an empty campaign.<br>6. Change password via account settings. | 1. Session silently refreshes without prompting for login.<br>2. Socket connection is refused.<br>3. Report generates and preview displays successfully.<br>4. Action refused with notice to archive the campaign.<br>5. Campaign successfully deleted.<br>6. Password updated and login works with new password. |
| **Marketing Head** | 1. Open Reports $\rightarrow$ click "Generate Now".<br>2. In Data Center, click Resolve on a discrepancy item.<br>3. Verify lead record in database after resolution.<br>4. Attempt to delete a campaign with linked work items.<br>5. Change password. | 1. Report generates (200).<br>2. Discrepancy resolves to synced.<br>3. Lead's original LSQ leadSource and profileId remain intact.<br>4. Blocked with 400 error.<br>5. Password changed successfully. |
| **Executive** | 1. Open Reports view.<br>2. Attempt direct POST to `/api/reports/definitions/:key/generate`.<br>3. Attempt direct DELETE to `/api/campaigns/:id`.<br>4. Stay signed in past 15 minutes. | 1. "Generate Now" button is hidden.<br>2. API returns 403 Forbidden.<br>3. API returns 403 Forbidden.<br>4. Session maintained silently. |
| **Team Lead** | 1. Open Reports view.<br>2. Attempt direct POST to `/api/reports/definitions/:key/generate`.<br>3. Attempt deleting a campaign with linked work items.<br>4. Change password with weak password (missing number/uppercase).<br>5. Change password with valid password. | 1. "Generate Now" button is hidden.<br>2. API returns 403 Forbidden.<br>3. Action blocked with 400.<br>4. Refused with validation error.<br>5. Successfully changed. |
| **Team Member** | 1. Attempt direct POST/PUT/PATCH on `/api/leads`.<br>2. Attempt direct POST on report generate endpoints.<br>3. Change password with wrong current password.<br>4. Change password with correct credentials.<br>5. Stay signed in past 15 minutes on My Work. | 1. API returns 405 Method Not Allowed.<br>2. API returns 403 Forbidden.<br>3. Refused: "Current password is incorrect".<br>4. Successfully changed.<br>5. Session refreshed silently in background. |
| **Everyone** | 1. Reset password request on `/login` ("Forgot password?").<br>2. Send 6 forgot password requests within 15 minutes. | 1. Reset link dispatched.<br>2. Rate limit exceeded (429/RATE_LIMIT_EXCEEDED). |

---

## Scope Reset R1: Complete Removal of Leads, Campaigns, and Monthly Targets (Status: COMPLETE)

### 1. Executive Summary
Scope Reset R1 decisively cleans the HACA Team-Space codebase of all commercial lead management, CRM synchronization (LSQ), campaign budgeting/spend, and monthly revenue/lead targets, refocusing the system strictly on **Work and Team management for HACA only**.

All associated backend modules, database models, API routes, scheduled jobs, report definitions, permissions, frontend pages, navigation links, filters, and environment variables were deleted or refactored. Work items are decoupled from campaigns and now function autonomously under the single-brand HACA profile (`profileId: 'haca'`).

---

### 2. Precondition & Post-Reset Quality Baseline

| Verification Dimension | Precondition Baseline | Post-Reset R1 Result | Status |
| :--- | :--- | :--- | :--- |
| **API Test Suites** | 16 test files (231 tests passing) | **14 test files (193 tests passing)** | **PASSED (100%)** |
| **Frontend Web Tests** | 1 test file (1 test passing) | **1 test file (1 test passing)** | **PASSED (100%)** |
| **Typecheck** (`npm run typecheck`) | 0 errors across all workspaces | **0 errors across all workspaces** | **PASSED** |
| **Web Production Build** | Clean build via Vite | **Clean build in 10.73s (0 errors)** | **PASSED** |
| **Shared Package Build** | Clean build via tsup | **Clean build via tsup** | **PASSED** |

---

### 3. Detailed Task Implementation & Changes

#### Task 1: Complete Deletion of Retired Domains
1. **Backend Modules Deleted:**
   - [apps/api/src/modules/campaigns/](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/campaigns/): Entire module deleted (`model.js`, `controller.js`, `routes.js`, `service.js`).
   - [apps/api/src/modules/targets/](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/targets/): Entire module deleted (`model.js`, `controller.js`, `routes.js`, `service.js`, `seed.js`).
   - [apps/api/src/modules/leads/](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/leads/): Entire module deleted (`model.js`, `controller.js`, `routes.js`, `service.js`, `lsqAdapter.js`, `dataIssue.model.js`, `syncRun.model.js`).
2. **Server Route Mounts Unregistered:**
   - In [apps/api/src/server.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/server.js), removed route handlers for `/api/campaigns`, `/api/targets`, `/api/leads`, and `/api/datacenter`.
3. **Jobs & Automation Pruned:**
   - In [apps/api/src/modules/jobs/processors.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/jobs/processors.js), deleted `runLsqSyncJob` BullMQ processor.
   - In [apps/api/src/modules/automation/runner.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/automation/runner.js), deleted the `lsq_live_sync` rule. Six core rules remain active.
4. **Reports Pruned:**
   - In [apps/api/src/modules/reports/service.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/reports/service.js), deleted definitions for `lead_funnel_cpl` and `campaign_deepdive`. Four canonical reports remain: `weekly_marketing`, `monthly_scorecard`, `creative_production`, `team_performance`.
   - In `monthly_scorecard`, replaced campaign comparison metrics with Content Piece throughput and turnaround metrics.
   - In [apps/api/src/modules/reports/dashboard.service.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/reports/dashboard.service.js), removed target KPI calculations, campaign progress, and lead funnel queries.
5. **Shared Package (`packages/shared`):**
   - In [packages/shared/src/index.ts](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/packages/shared/src/index.ts), removed 5 permission keys: `target.manage`, `target.view`, `campaign.manage`, `lead.view`, `datacenter.view`.
   - Removed enums: `CAMPAIGN_STATUSES`, `GOAL_TYPES`, `EXPECTED_OUTCOMES`, `LEAD_SOURCES`, `FUNNEL_STAGES`, `PAID_AD_LEAD_SOURCES`.
   - Removed Zod schemas: `campaignSchema`, `campaignCreateSchema`, `campaignUpdateSchema`, `monthlyTargetSchema`, `leadQuerySchema`.
6. **Frontend Views Deleted (`apps/web`):**
   - Deleted [apps/web/src/pages/campaigns/](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/web/src/pages/campaigns/) (`CampaignsPage.tsx`, `CampaignDetailPage.tsx`).
   - Deleted [apps/web/src/pages/leads/](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/web/src/pages/leads/) (`LeadFunnelPage.tsx`).
   - Deleted [apps/web/src/pages/datacenter/](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/web/src/pages/datacenter/) (`DataCenterPage.tsx`).
   - In [apps/web/src/App.tsx](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/web/src/App.tsx), removed route declarations for `/campaigns`, `/campaigns/:id`, `/leads`, and `/data-center`.
   - In [apps/web/src/components/Layout.tsx](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/web/src/components/Layout.tsx), removed sidebar and navigation menu items for Campaigns, Leads, and Data Center.
   - In [apps/web/src/pages/dashboard/TeamDashboardPage.tsx](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/web/src/pages/dashboard/TeamDashboardPage.tsx), removed the Monthly Targets strip, Campaign progress bar, and Lead Funnel conversion cards.
7. **Environment Configuration:**
   - Removed `LSQ_*` variables (`LSQ_ACCESS_KEY`, `LSQ_SECRET_KEY`, `LSQ_HOST_URL`, `LSQ_MOCK_MODE`) from [apps/api/src/config/env.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/config/env.js), [apps/api/.env.example](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/.env.example), and [/.env.example](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/.env.example).

#### Task 2: WorkItem Decoupling & ContentPiece Alignment
- Removed fields `campaignId`, `relatedOKR`, `relatedTarget`, `leadsGenerated`, `qualifiedLeads` from:
  - [apps/api/src/modules/workItems/model.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/workItems/model.js) (schema & indexes)
  - [apps/api/src/modules/workItems/service.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/workItems/service.js)
  - [apps/api/src/modules/workItems/transition.service.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/workItems/transition.service.js) (removed populate calls)
  - [apps/api/src/modules/feedback/service.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/feedback/service.js) (removed populate calls)
  - [apps/api/src/modules/blockers/service.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/blockers/service.js) (removed select & populate calls)
  - [apps/api/src/modules/reports/controller.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/reports/controller.js) (removed filter parsing)
  - [apps/web/src/pages/work/WorkDetailPage.tsx](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/web/src/pages/work/WorkDetailPage.tsx) (replaced Campaign banner with Brand & Production Scope banner)
  - [apps/web/src/pages/work/WorkListPage.tsx](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/web/src/pages/work/WorkListPage.tsx) (removed from table columns, grid, filters, and creation modal)
- **Grouping Replacements:**
  - Where work was previously grouped or organized by campaign, items are grouped by Content Piece or production month.
  - No unreplaced groupings remain.
- **Single-Brand Mode:**
  - Preserved internal `profileId` pointing to HACA organization. Hidden brand switcher from [apps/web/src/components/GlobalFilterBar.tsx](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/web/src/components/GlobalFilterBar.tsx).

#### Task 3: Permission Gating Realignment
- Replaced permission check on Report "Generate Now" (`POST /api/reports/definitions/:key/generate` and `POST /api/reports/:key/generate`) with `requirePermission('report.configure')` (Admin and Marketing Head only). Team Lead and Executive receive 403 Forbidden.

#### Task 4: Performance Dimension Rebalancing
- In [apps/api/src/modules/people/metrics.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/apps/api/src/modules/people/metrics.js), removed Dimension 5 (Business Impact).
- Rebalanced the performance evaluation model across 4 operational dimensions (25% weight each):
  1. **Output (25%):** Completion rate, volume, and velocity.
  2. **Efficiency (25%):** Turnaround time vs allocated estimate.
  3. **Quality (25%):** First-time approval rate and low revision loops.
  4. **Collaboration (25%):** Prompt blocker resolution and peer dependency support.

---

## Scope Reset R2: Role Model Change (Status: COMPLETE)

### 1. Executive Summary
Scope Reset R2 transitioned HACA Team-Space from the legacy multi-tier structure to a lean 5-role model tailored specifically for HACA:
- **`admin`**: Full platform authority with dynamically derived permissions.
- **`creative_head`**: Direct review approvals, creative governance, and team assignment.
- **`executive`**: Read-only stakeholder view across the entire operating footprint.
- **`sm_manager`**: Social media calendar planning, work item generation, and workload tracking.
- **`team_member`**: Individual contributor with self-scoped view of assignments and deliverables.

All legacy role keys (`marketing_head`, `team_lead`) have been retired across the entire stack (`packages/shared`, Mongoose schemas, Zod validation, CASL policies, route handlers, socket rooms, notifications, email templates, seeds, scripts, tests, and frontend UI). Legacy aliases and job-role based approval overrides were eliminated.

---

### 2. Architecture & Implementation Breakdown

#### A. Canonical Roles & Permissions (`packages/shared`)
- **Canonical Roles (`ROLE_KEYS`):**
  ```ts
  export const ROLE_KEYS = [
    'admin',
    'creative_head',
    'executive',
    'sm_manager',
    'team_member',
  ] as const;
  ```
- **Labels (`ROLE_LABELS`):**
  - `'creative_head'`: `'Creative Head'`
  - `'sm_manager'`: `'SM Manager'`
  - `'admin'`: `'Administrator'`
  - `'executive'`: `'Executive'`
  - `'team_member'`: `'Team Member'`
- **Permission Matrix (`ROLE_PERMISSIONS`):**
  - Added `calendar.plan` (held by `sm_manager` and `admin`).
  - Added `calendar.approve` (held by `creative_head` and `admin`).
  - Removed obsolete `reference.manage`.
  - `admin` permissions are dynamically derived from all canonical keys (`[...PERMISSION_KEYS]`).
  - `creative_head`: `portal.view`, `people.view`, `people.assign`, `calendar.approve`, `feedback.give`, `feedback.respond`, `revision.classify`, `assignment.override`, `work.update.own`, `analytics.team`, `report.view`, `report.configure`, `automation.manage`.
  - `sm_manager`: `calendar.plan`, `work.create`, `assignment.override`, `work.update.own`, `feedback.respond`, `analytics.team`, `report.view`, `people.view`.
  - `executive`: `portal.view`, `people.view`, `analytics.team`, `report.view` (read-only).
  - `team_member`: `work.update.own`, `work.request`, `feedback.respond`.
  - Read routes universally permit access if caller holds `portal.view`.
- **Requestable Roles (`REQUESTABLE_ROLES`):**
  - Public access request form permits only `['team_member', 'sm_manager']`.

#### B. Scope Resolution (`apps/api/src/lib/scope.js`)
- `admin`, `creative_head`, `executive`, `sm_manager`:
  - `scopeType: 'all'`, `allowedPersonIds: null`, brand scoped strictly to HACA single brand (`brand_haca`).
- `team_member`:
  - `scopeType: 'self'`, `allowedPersonIds: [userId]`, brand scoped strictly to HACA single brand (`brand_haca`).
- Decoupled `reportsToIds` from scope resolution (stored in database for organizational hierarchy, but ignored during scope filtering).

#### C. Core Business Rules & Guardrails
1. **Review Stage Approvals:**
   - Restricted strictly to `creative_head` and `admin` (`apps/api/src/modules/workItems/transition.service.js` and `apps/web/src/pages/work/WorkDetailPage.tsx`).
   - `sm_manager` and deliverable owners are blocked from approving review stages.
   - Removed legacy `APPROVER_JOB_ROLES` ("Creative Manager (TL)") fallback rule.
2. **Account Protection & People Ops Editing:**
   - Elevated roles (`admin`, `creative_head`, `executive`) can only be granted by `admin` (`apps/api/src/modules/access/service.js`).
   - `creative_head` can only edit operational fields (`departmentId`, `jobRole`, `workPreferences`, `weeklyCapacityHours`) of `sm_manager` and `team_member` (`apps/api/src/modules/people/service.js`).
   - Attempts by `creative_head` to edit `admin`, `executive`, or other `creative_head` accounts return HTTP 403 Forbidden.
   - `executive` accounts have email masked (`••••••••••••`) and edit buttons hidden in UI (`apps/web/src/pages/admin/UsersPage.tsx`).
   - `reportsToIds` field hidden from user creation/edit modals and access request review modal.
3. **Calendar Planning vs Approval:**
   - `POST /api/calendar` protected by `requirePermission('calendar.plan')`.
   - `POST /api/calendar/approve` protected by `requirePermission('calendar.approve')`.
4. **Work Creation Guard:**
   - `POST /api/work` protected strictly by `requirePermission('work.create')` (`admin` and `sm_manager`). Team members cannot create unapproved work items directly.

#### D. Frontend Navigation & Landing (`apps/web`)
- **Dynamic Landing Route:**
  - `team_member` lands directly on `/my-work`.
  - `admin`, `creative_head`, `executive`, `sm_manager` land on `/dashboard`.
- **Strict Role Menus (`apps/web/src/components/Layout.tsx`):**
  - **`admin`:** Dashboard, Calendar, Work, Feedback and Revisions, Team Workload, Issues and Blockers, Reports and Automation, People, Access Requests (with live count badge), My Account.
  - **`creative_head`:** Same without Access Requests; People view restricted to operational fields.
  - **`executive`:** Same as creative_head, read-only mode, People emails masked.
  - **`sm_manager`:** Dashboard, Calendar, Work, Team Workload, Issues and Blockers, Reports (view), My Account.
  - **`team_member`:** My Work, Todo, Calendar (own items), Notifications, My Account.
- **Access Requests Badge:**
  - Live React Query fetches pending count for `admin` only (`GET /api/admin/access-requests?status=pending`).

#### E. Migration Script (`scripts/migrate-roles-r2.js`)
- **Safety First:** Runs in dry-run mode by default; zero database writes without explicit confirmation flags.
- **Production Guard:** Requires `--confirm` AND matching `--db-name=<exact name>`.
- **Pre-Migration Backup:** Automatically creates a timestamped MongoDB collection snapshot `users_backup_r2_<timestamp>` before mutating records.
- **Rollback Engine:** Supports full data restoration from any backup collection with `--rollback --backup-col=<backupColName>`.
- **Idempotent:** Safe to run repeatedly; unmigrated records are skipped on subsequent runs.
- **Token Invalidation:** Invalidates all active refresh tokens (`$unset: { refreshTokenHash: 1 }`) upon migration to force users to re-authenticate with updated permission sets.
- **Overrides Support:** Evaluates `scripts/migration-overrides.json` to allow manual role assignments to take precedence.

#### F. Seeds & Demo Data
- Updated [scripts/demo-users.json](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/scripts/demo-users.json):
  - 1 System Admin (`admin`)
  - 1 Creative Head (`creative_head`)
  - 1 SM Manager (`sm_manager`)
  - 1 Executive (`executive`)
  - 6 Team Members (`team_member`) across Graphic Design, Video Production, and Content.
- Updated [scripts/seed-demo-users.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/scripts/seed-demo-users.js) and [scripts/reset-data-marketing-os.js](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/scripts/reset-data-marketing-os.js).

---

### 3. Verification & Test Accounting

#### Full Test Suite Status: 15 / 15 Files Passed, 242 / 242 Tests Passed (0 Failures)

| Test Suite | Tests | Verification Area |
| :--- | :--- | :--- |
| **`test/scope_reset_r2.test.js` (NEW)** | **49** | **Complete R2 specification verification suite (canonical keys, labels, permissions matrix, route walk per role, approver guards, people ops edits, access requests, migration dry-run, mutation, rollback).** |
| `test/permissions.test.js` | 9 | Shared permission keys, role labels, and role mapping. |
| `test/request_access_schema.test.js` | 7 | Zod validation for requestable roles (`team_member`, `sm_manager`). |
| `test/reset_and_demo_seed.test.js` | 9 | Seeding and cleanup of 5 canonical demo user roles. |
| `test/pass1_session_security.test.js` | 12 | Password changes and auth guards across the 5 canonical roles. |
| `test/automation_and_reports.test.js` | 12 | Escalations and reports directed to `creative_head` and `sm_manager`. |
| `test/executive_role.test.js` | 46 | Universal read-only visibility, masked contacts, and write blocking. |
| `test/feedback_and_blockers.test.js` | 14 | Creative Head feedback approvals, team blocker reporting. |
| `test/assignment_and_workload.test.js` | 16 | Workload distribution and capacity calculations. |
| `test/dashboard_and_filters.test.js` | 3 | Dashboard widgets and access controls per role. |
| `test/work_items_and_transitions.test.js` | 24 | Deliverable lifecycles, approval guards, and transition policies. |
| `test/phase1_scoping.test.js` | 14 | Scoping boundaries for all 5 canonical roles. |
| `test/access_service_and_api.test.js` | 9 | Access request workflows for team member and SM manager candidates. |
| `test/scope_reset_r1.test.js` | 17 | Scope Reset R1 boundary and dry-run verification. |
| `test/status.test.js` | 1 | Health check probe. |

#### Frontend Verification
- `npm run typecheck --workspaces`: **0 errors**.
- `npm run build --workspaces`: Built `@mmp/shared` (tsup) and `@mmp/web` (Vite) successfully in 11.41s.
- `apps/web` smoke tests: **Passed**.

---

### 4. Migration Dry-Run Audit & Commands

#### Dry-Run Execution Log (`node scripts/migrate-roles-r2.js`)
```
================================================================
🛡️  ROLE MIGRATION R2: DRY RUN (Zero changes made)
================================================================
Connected Database: marketing_portal
Total Users Found:  5
Users to Migrate:   2
Users Unchanged:    3
Overrides Applied:  0

--- USER ROLE MIGRATION PLAN ---
┌─────────┬────────────────────────┬──────────────────────────┬────────────────────────┬──────────────────┬─────────────────┬──────────────┬──────────┐
│ (index) │ Name                   │ Email                    │ Job Role               │ Old Role         │ New Role        │ Status       │ Override │
├─────────┼────────────────────────┼──────────────────────────┼────────────────────────┼──────────────────┼─────────────────┼──────────────┼──────────┤
│ 0       │ 'System Administrator' │ 'admin@hacaforge.com'    │ 'None'                 │ 'admin'          │ 'admin'         │ '✓ KEEP'     │ 'NO'     │
│ 1       │ 'Marketing Head'       │ 'head1212@gmail.com'     │ 'Developer'            │ 'marketing_head' │ 'creative_head' │ '🔄 MIGRATE' │ 'NO'     │
│ 2       │ 'MUBASHIR'             │ 'techlead1212@gmail.com' │ 'Developer'            │ 'team_lead'      │ 'sm_manager'    │ '🔄 MIGRATE' │ 'NO'     │
│ 3       │ 'MUBASHIR'             │ 'worker1212@gmail.com'   │ 'Social Media Manager' │ 'team_member'    │ 'team_member'   │ '✓ KEEP'     │ 'NO'     │
│ 4       │ 'sm manager'           │ 'sm1212@gmail.com'       │ 'Social Media Manager' │ 'team_member'    │ 'team_member'   │ '✓ KEEP'     │ 'NO'     │
└─────────┴────────────────────────┴──────────────────────────┴────────────────────────┴──────────────────┴─────────────────┴──────────────┴──────────┘

ℹ️  To execute the live migration, run with --confirm and --db-name:
   node scripts/migrate-roles-r2.js --confirm --db-name=marketing_portal
================================================================
```

#### Exact Command for Live Execution
To execute the live migration against the local database:
```bash
node scripts/migrate-roles-r2.js --confirm --db-name=marketing_portal
```

To rollback at any time:
```bash
node scripts/migrate-roles-r2.js --rollback --backup-col=<backup_collection_name>
```

---

## Scope Reset R3: Calendar Plans, Creative Head Approval & Intelligent Assignment (Status: COMPLETE)

### 1. Executive Summary
Scope Reset R3 delivers the complete end-to-end content marketing lifecycle for HACA Team-Space:
- **Campaign Planning & Grid Creation:** Monthly and project-based `CalendarPlan` generation, Excel/CSV spreadsheet template generation and validation preview, grid-based row authoring, and state machine transitions.
- **Creative Head Approval & Revision Cycle:** Selective row-by-row approvals, change request feedback with comments per row, and re-submission workflows without mutating already-approved deliverables.
- **Automated Stage Generation:** Stages (`Content`, `Script`, `Shoot`, `Design`, `Edit`, `Post`) generated **only upon row approval**, computing backward due-date offsets from the final posting date ($F$). Stage 1 unlocks immediately while subsequent stages remain securely locked.
- **Intelligent Assignment Engine:** Multi-factor assignment matching `Person.workPreferences[]`, strictly excluding overloaded members ($\ge 85\%$ capacity), prioritizing lowest workload $\rightarrow$ fewest revisions $\rightarrow$ earliest bandwidth, with cross-department assignment, override audit trails, and "Needs owner" support.
- **Stage Hand-offs & Publishing:** Self-approval guards (only Creative Head and Admin can approve review stages), "Done and forward" for non-review stages (`Shoot`), next stage auto-unlocking with real-time notifications, and Live Publishing calculating turnaround days.
- **Cross-Role Frontend Experience:**
  - `/calendar` with 3 tabs: **Month** (deadlines), **Plans** (grid authoring, Excel upload/preview, review mode), **Tracker** (sheet-like pipeline tracker, status chips, assignment modal).
  - `/feedback` with 2 tabs: **Plans waiting for approval** and **Stages waiting for approval** (sorted oldest first).
  - `/my-work`: Personal worker portal with stage cards, previous stage outputs, deliverable link inputs, Submit / Done buttons, and greyed-out upcoming locked stages.
  - Role scoping: Executive read-only mode with zero mutation controls; Team Member receives 403 on management endpoints and accesses personal work items via My Work.

---

### 2. Models & Architecture

#### Core Mongoose Models
1. **`CalendarPlan` (`apps/api/src/modules/calendar/plan.model.js`):**
   - Fields: `code`, `title`, `kind` (`monthly` | `project`), `periodStart`, `periodEnd`, `createdById`, `submittedAt`, `approvedById`, `approvedAt`, `comment`.
   - Dynamic Status Derivation: `Draft`, `Submitted`, `Changes requested`, `Approved`, `Approved with pending rows`.
2. **`ContentPiece` (`apps/api/src/modules/calendar/contentPiece.model.js`):**
   - Fields: `planId`, `postingDate` ($F$), `topic`, `contentType`, `needsScript`, `needsShoot`, `contentLink`, `remarks`, `rowStatus` (`draft`, `submitted`, `changes_requested`, `approved`), `reviewComment`, `pipeline`, `hasPostStage`, `stagesGenerated`, `publishedAt`, `liveUrl`, `turnaroundDays`.
3. **`WorkItem` Updates (`apps/api/src/modules/workItems/model.js`):**
   - Fields: `calendarPlanId`, `isLocked`, `dueDate`.

#### Shared Configuration (`packages/shared/src/index.ts`)
- **Pipelines:** `design` (Design $\rightarrow$ Post), `reel_a` (Content $\rightarrow$ Shoot $\rightarrow$ Edit $\rightarrow$ Post), `reel_b` (Shoot $\rightarrow$ Edit $\rightarrow$ Post), `reel_c` (Edit $\rightarrow$ Post).
- **Stage Definitions:** Review (`Content`, `Script`, `Design`, `Edit`), Non-Review (`Shoot`), Post (`Post`).
- **Due-Date Offsets:** $F-10, F-7, F-6, F-5, F-4, F-3, F-2, F$.
- **Display Words:** `Done`, `Approved`, `Revision requested`.

---

### 3. API Endpoints & Workflows

| Method | Endpoint | Permissions / Role | Workflow / Capability |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/calendar-plans` | `admin`, `creative_head`, `sm_manager`, `executive` | List calendar plans with derived statuses and row counts. (Team Member: HTTP 403). |
| `POST` | `/api/calendar-plans` | `calendar.plan` (`sm_manager`, `admin`) | Create new monthly/project plan with unique code (`PLAN-YYYY-MM-001`). |
| `GET` | `/api/calendar-plans/template` | All authenticated | Downloads canonical Excel import template with data validation and column formatting. |
| `POST` | `/api/calendar-plans/preview` | `calendar.plan` (`sm_manager`, `admin`) | Validates uploaded Excel/CSV file without persisting: checks bad dates, past dates, unknown types, duplicates, and non-reel flags. |
| `POST` | `/api/calendar-plans/commit` | `calendar.plan` (`sm_manager`, `admin`) | Commits validated rows as `Draft` into target calendar plan. |
| `POST` | `/api/calendar-plans/:id/submit` | `calendar.plan` (`sm_manager`, `admin`) | Transitions all Draft / Changes requested rows to `Submitted` and notifies all Creative Heads. |
| `POST` | `/api/calendar-plans/:id/review` | `calendar.approve` (`creative_head`, `admin`) | Creative Head review: `approve_all`, `approve_selected`, or `request_changes` with per-row comments. Row approval triggers stage generation. |
| `POST` | `/api/calendar-plans/:id/rows` | `calendar.plan` (`sm_manager`, `admin`) | Adds new rows in a grid. New rows start as `Draft`. |
| `PATCH` | `/api/calendar-plans/:id/rows/:rowId` | `calendar.plan` (`sm_manager`, `admin`) | Edits row only while `Draft` or `Changes requested`. Approved rows cannot be directly modified. |
| `GET` | `/api/content-pieces` | `admin`, `creative_head`, `sm_manager`, `executive` | Content tracker sheet view with multi-stage status, dates, owners, approval, and turnaround. |
| `POST` | `/api/content-pieces/recommend-owners` | `assignment.override` (`sm_manager`, `creative_head`, `admin`) | Algorithmic owner recommendations: matches `workPreferences`, strictly excludes overloaded members ($\ge 85\%$), lowest workload $\rightarrow$ fewest revisions $\rightarrow$ earliest free bandwidth. |
| `POST` | `/api/content-pieces/assign` | `assignment.override` (`sm_manager`, `creative_head`, `admin`) | Assigns stage owners across departments, logging override reasons when deviating from recommendations. |
| `POST` | `/api/work/:id/transition` | Transition Service | Hand-offs: Review stages submitted to `Feedback` (Creative Head/Admin approval only, self-approval blocked); `Shoot` marked `Approved` via "Done and forward"; `Post` published with live URL; next stage auto-unlocks with real-time notifications. |
| `PATCH` | `/api/content-pieces/:id/reschedule` | `assignment.override` (`sm_manager`, `creative_head`, `admin`) | Reschedules final date with option to shift unstarted stage deadlines backward from new date. |
| `PATCH` | `/api/content-pieces/:id/stages/:stageId/skip` | `assignment.override` (`sm_manager`, `creative_head`, `admin`) | Skips or restores stage before it starts. |

---

### 4. Verification & Test Accounting

#### Full Backend Test Suite: 16 / 16 Files Passed, 265 / 265 Tests Passed (0 Failures)

| Test Suite | Tests | Verification Area |
| :--- | :--- | :--- |
| **`test/scope_reset_r3.test.js` (NEW)** | **23** | **Complete R3 specification verification suite: Excel template generation, validation preview (bad dates, past dates, duplicates, unknown types, non-reel flags), plan status derivation, row editing guards, submission, Creative Head review (approve all, approve selected, request changes), automated stage generation on row approval, backward due-date offsets, stage locking/unlocking, transition hand-offs, self-approval guards, owner recommendations, overload exclusion (&ge;85%), override logging, cross-department assignment, final date rescheduling, stage skipping, and per-role scoping (executive read-only, team_member 403).** |
| `test/scope_reset_r2.test.js` | 49 | Canonical 5-role model verification suite. |
| `test/work_items_and_transitions.test.js` | 24 | Transition policies, deliverable approvals, and blocker tracking. |
| `test/scope_reset_r1.test.js` | 17 | Scope Reset R1 boundary and non-destructive data invariants. |
| `test/assignment_and_workload.test.js` | 16 | Workload distribution and capacity calculations. |
| `test/executive_role.test.js` | 46 | Executive read-only permissions and masked contact guards. |
| `test/feedback_and_blockers.test.js` | 14 | Creative Head feedback approvals, team blocker reporting. |
| `test/pass1_session_security.test.js` | 12 | Password changes and auth guards across canonical roles. |
| `test/automation_and_reports.test.js` | 12 | Escalations and reports directed to `creative_head` and `sm_manager`. |
| `test/access_service_and_api.test.js` | 9 | Access request workflows for candidates. |
| `test/permissions.test.js` | 9 | Shared permission keys, role labels, and role mapping. |
| `test/reset_and_demo_seed.test.js` | 9 | Demo user seeding and reset guards. |
| `test/request_access_schema.test.js` | 7 | Zod validation for requestable roles. |
| `test/phase1_scoping.test.js` | 14 | Scoping boundaries for all roles. |
| `test/dashboard_and_filters.test.js` | 3 | Dashboard widgets and access controls per role. |
| `test/status.test.js` | 1 | Health check probe. |

#### Full Frontend Verification:
- **`src/pages/calendar/CalendarTabs.test.tsx` (NEW):** **4 / 4 tests passed** (renders 3 tabs, SM Manager controls, Executive read-only mode, and Team Member notice).
- **TypeScript Typecheck (`npm run typecheck`):** **0 errors** across monorepo.
- **Production Build (`npm run build`):** Built `@mmp/shared` (tsup) and `@mmp/web` (Vite) successfully in 10.26s.
- **Web App smoke tests (`src/App.test.tsx`):** **Passed**.

---

## Scope Reset R4: Dashboard, Reports, Automation, Journey Tests & Final Cleanup (Status: COMPLETE)

### 1. Executive Summary
Scope Reset R4 delivers the final operational polish, executive governance, scheduled automations, reporting digests, session security, and end-to-end multi-role test verifications for HACA Team-Space:
- **Operational Dashboard:** 8 distinct operational sections tailored for `admin`, `creative_head`, `sm_manager`, and `executive` (with `team_member` redirected immediately to `/my-work`): Month plan status, KPI strip (7 filtered metrics), Today's priorities, Production stats & trend, Team workload (real uncapped percentage), Issues and blockers, Waiting for approval (primary review block for Creative Head), and Recent activity. Strictly zero commercial targets, funnels, or campaigns.
- **Four Canonical Reports:** Four saved report definitions (`weekly_marketing`, `monthly_scorecard`, `creative_production`, `team_performance`). "Generate Now" is restricted to `creative_head` and `admin`, while `executive` and `sm_manager` have read-only visibility. Report recipients support both user ObjectIds and external email addresses.
- **Six Scheduled Automation Rules:** Six active worker rules (`month_end_report`, `overdue_escalation`, `todo_escalation`, `blocker_dependency_alert`, `revision_pattern_flag`, `weekly_report`) scheduled via BullMQ and in-memory intervals. Each rule tracks `lastRunAt` and `lastRunStatus` with manual trigger support.
- **Team Workload Capacity:** Real uncapped percentages (e.g. `125% Workload`) displayed with visually capped progress bars and 3 capacity bands ($<65\%$ healthy, $65-85\%$ high, $>85\%$ overloaded).
- **Session & Socket Security:** Shared refresh-and-retry mutex in `apps/web/src/lib/api.ts` so users stay signed in silently across token expiries. Socket.io handshake authentication guard rejecting unauthenticated or corrupted JWT tokens.
- **Final Cleanup & Zero Credentials:** Legacy calendar, legacy admin user routes, one-off scripts, stale env variables, and unused dependencies permanently removed. Zero credentials in repository or docs; demo passwords loaded exclusively from environment variables (`ADMIN_SEED_PASSWORD`, `DEMO_SEED_PASSWORD`).
- **End-to-End Role Journeys & Route-Table Walk:** Verified in `test/scope_reset_r4.test.js` covering the full lifecycle (Admin approves user $\rightarrow$ SM Manager uploads and submits plan $\rightarrow$ Creative Head approves plan $\rightarrow$ SM Manager confirms assignments $\rightarrow$ Worker submits stage deliverable $\rightarrow$ Creative Head approves deliverable $\rightarrow$ Posting owner publishes live URL $\rightarrow$ Executive views read-only), and a complete route-table walk across all 5 canonical roles.

---

### 2. Detailed Task Implementation & Verification

#### Task 1: Dashboard Sections & Role Redirection
- **Route Access:** `admin`, `creative_head`, `sm_manager`, `executive` access `/dashboard`. `team_member` is immediately redirected to `/my-work` (`replace: true`).
- **8 Operational Sections:**
  1. *Month Plan Status:* Derived plan status, planned pieces vs published pieces for the current month.
  2. *KPI Strip:* 7 operational metrics (`planned`, `completed`, `inProgress`, `atRisk`, `blocked`, `pendingApproval`, `overdue`), each hyperlinking to filtered lists.
  3. *Today's Priorities:* High-priority deliverables due today or past due.
  4. *Production Stats & Trend:* 30-day stage throughput velocity and 4-week completion trendline.
  5. *Team Workload:* Department and member workload with capacity band badges.
  6. *Issues & Blockers:* Real-time summary of dependencies and unresolved blockers.
  7. *Waiting for Approval:* Operational review queue for Creative Head showing submitted calendar plans and deliverables pending sign-off.
  8. *Recent Activity:* Real-time audit log of transitions, approvals, submissions, and publications.
- **DOM Verification:** Verified that zero Target, Funnel, Campaign, or Lead elements exist in the DOM.

#### Task 2: Four Canonical Reports & Recipients Management
- **Definitions:**
  - `weekly_marketing`: Weekly Work Report.
  - `monthly_scorecard`: Monthly Performance Scorecard (no targets: planned vs published, on-time rate, revision rate, approval turnaround).
  - `creative_production`: Creative Production Report by department and stage.
  - `team_performance`: Team Performance Digest across 4 dimensions: Output (25%), Efficiency (25%), Quality (25%), Collaboration (25%).
- **Generate Now Guard:** Restricted strictly to callers holding `report.configure` (`admin` and `creative_head`). `executive` and `sm_manager` receive HTTP 403 Forbidden.
- **Recipients Update:** `PATCH /api/reports/definitions/:key` allows updating `recipients` with a blend of user ObjectIds and email addresses (`custom.executive@demo.haca.local`).

#### Task 3: Six Scheduled Automation Rules & Worker Dispatcher
- **Rules Managed:**
  1. `month_end_report`: Compiles monthly scorecard on last day of month.
  2. `overdue_escalation`: Escalates overdue items to owner immediately and to SM Manager after 4 hours.
  3. `todo_escalation`: Daily audit of unstarted high-priority tasks.
  4. `blocker_dependency_alert`: Bi-hourly reminder to blocker dependency owners.
  5. `revision_pattern_flag`: Flags $\ge 4$ revisions to Creative Head; escalates if unclassified $>48\text{ hours}$.
  6. `weekly_report`: Aggregates weekly production velocity.
- **Scheduler:** Automated in `apps/api/src/worker.js` with active/paused toggle via `PATCH /api/automation/rules/:id/toggle` and last run status tracking (`lastRunAt`, `lastRunStatus`).

#### Task 4: Team Workload Real Percentage
- Displays real uncapped percentage (e.g., `125% Workload`), with progress bars visually capped at 100%.
- Capacity bands: $<65\%$ (Healthy), $65-85\%$ (High), $>85\%$ (Overloaded). Overloaded members are strictly excluded from auto-assignment recommendations.

#### Task 5: Final Cleanup & Removal of Unused Code
- Cleaned up legacy calendar module, legacy admin user routes, one-off scripts, stale env variables (`LSQ_*`), and unused dependencies.
- Confirmed zero occurrences of old role names (`marketing_head`, `team_lead`) in active code.
- Removed credentials from docs and git index (`USERS_AND_PASSWORDS.md`); verified passwords ingest only from env (`ADMIN_SEED_PASSWORD`, `DEMO_SEED_PASSWORD`).
- Regenerated `docs/PROJECT_DOCUMENTATION.md` and `PROJECT_DOCUMENTATION.md` directly from the codebase.

#### Task 6: Session & Socket Authentication Security
- **Refresh Mutex:** Centralized `apiFetch` in `apps/web/src/lib/api.ts` transparently catches 401s, executes token refresh, and replays queued requests so users remain logged in.
- **Socket Authentication:** `apps/api/src/server.js` verifies JWT token in Socket.io handshake middleware, rejecting missing or invalid tokens with HTTP 401 error.

#### Task 7: Comprehensive End-to-End Role Journeys & Route-Table Walk
- Verified in `apps/api/test/scope_reset_r4.test.js`:
  - *Step 1:* Admin approves access request for new user and sends activation link.
  - *Step 2:* SM Manager creates and submits monthly calendar plan.
  - *Step 3:* Creative Head reviews and approves plan rows, automatically generating stage work items with backward offsets.
  - *Step 4:* SM Manager confirms stage assignment to worker.
  - *Step 5:* Worker views item on My Work, starts work, and submits deliverable URL for review.
  - *Step 6:* Creative Head reviews and approves deliverable, unlocking next stage.
  - *Step 7:* Posting owner publishes final stage with live URL and calculates turnaround days.
  - *Step 8:* Executive verifies read-only access; all mutation attempts return 403 Forbidden.
- **Route-Table Walk:** Validated against all 5 canonical roles (`admin`, `creative_head`, `sm_manager`, `team_member`, `executive`).
- **UI Tests:** Role views verified in `apps/web/src/pages/dashboard/DashboardRoleViews.test.tsx` and `CalendarTabs.test.tsx`.

---

### 3. Verification & Acceptance Results

#### Full Monorepo Test Summary: 20 Test Suites Passed, 302 Tests Passed (0 Failures)

| Test Suite File | Tests | Status | Verification Scope |
| :--- | :--- | :--- | :--- |
| **`test/scope_reset_r4.test.js` (NEW)** | **26** | **PASSED** | **Full 8-Step Lifecycle Journey across 5 roles, 8 Dashboard Sections, Uncapped Workload Bands, 4 Saved Reports & Recipients, 6 Automation Rules & Dispatcher, Session/Socket Security, Route-Table Walk.** |
| `test/scope_reset_r3.test.js` | 23 | **PASSED** | Calendar plan authoring, Excel template & preview, row approvals, stage generation, backward offsets, stage locking/unlocking, owner recommendations. |
| `test/scope_reset_r2.test.js` | 49 | **PASSED** | Canonical 5-role permissions matrix, role migration dry-run and rollback, access requests. |
| `test/scope_reset_r1.test.js` | 17 | **PASSED** | Clean deletion of leads, campaigns, and monthly targets. |
| `test/executive_role.test.js` | 45 | **PASSED** | Executive read-only permissions and masked contact guards. |
| `test/work_items_and_transitions.test.js` | 23 | **PASSED** | Central state machine, deliverable approvals, and blocker tracking. |
| `test/assignment_and_workload.test.js` | 17 | **PASSED** | Workload distribution and capacity calculations. |
| `test/feedback_and_blockers.test.js` | 15 | **PASSED** | Creative Head feedback approvals, team blocker reporting. |
| `test/pass1_session_security.test.js` | 12 | **PASSED** | Password changes and auth guards across canonical roles. |
| `test/automation_and_reports.test.js` | 12 | **PASSED** | Escalations and reports directed to `creative_head` and `sm_manager`. |
| `test/phase1_scoping.test.js` | 14 | **PASSED** | Scoping boundaries for all roles. |
| `test/access_service_and_api.test.js` | 9 | **PASSED** | Access request workflows for candidates. |
| `test/reset_and_demo_seed.test.js` | 9 | **PASSED** | Demo user seeding and reset guards. |
| `test/permissions.test.js` | 9 | **PASSED** | Shared permission keys, role labels, and role mapping. |
| `test/request_access_schema.test.js` | 7 | **PASSED** | Zod validation for requestable roles. |
| `test/dashboard_and_filters.test.js` | 3 | **PASSED** | Dashboard widgets and access controls per role. |
| `test/status.test.js` | 1 | **PASSED** | Health check probe. |
| **`DashboardRoleViews.test.tsx` (NEW)** | **5** | **PASSED** | **Frontend role dashboard rendering, 8 sections, uncapped workload, zero target widgets, executive view.** |
| `CalendarTabs.test.tsx` | 5 | **PASSED** | 3-tab navigation, SM Manager plan authoring, Creative Head review, worker My Work notices. |
| `App.test.tsx` | 1 | **PASSED** | Application smoke test. |

#### Build & Typecheck Metrics
- `npm run typecheck --workspaces`: **0 errors** across `@mmp/shared`, `@mmp/api`, and `@mmp/web`.
- `npm run build --workspaces`: Built `@mmp/shared` (tsup) and `@mmp/web` (Vite) successfully in 11.87s.
- `npm test --workspaces`: **20 test files, 302 tests passed, 0 failures**.

---

### 4. Inventory: What Remains vs What Was Removed

#### What Remains
- **5 Canonical Roles:** `admin`, `creative_head`, `sm_manager`, `team_member`, `executive`.
- **Single-Brand HACA Focus:** Organization and profile scoped strictly to HACA (`profileId: 'haca'`).
- **Content Flow & Calendar Plans:** `CalendarPlan`, `ContentPiece`, 4 pipelines, backward stage offsets, sequential stage locking.
- **Stage Execution:** `WorkItem`, central state machine, My Work execution portal.
- **Review & Quality:** Structured feedback model, blocker tracking, revision flags.
- **Operational Cockpit:** 8-section dashboard, 4 saved reports, 6 worker-scheduled automation rules, real workload capacity engine.

#### What Was Removed
- ❌ **Commercial Leads & CRM:** `leads` module, LeadSquared (LSQ) sync adapters, datacenter discrepancies, sync runs, and `LSQ_*` env variables.
- ❌ **Sales Targets & Campaigns:** `targets` module, `campaigns` module, OKR alignments, funnel conversion charts.
- ❌ **Legacy Calendar Module:** Old flat calendar endpoints replaced by `CalendarPlan` and `ContentPiece`.
- ❌ **Legacy Roles & Aliases:** Retired `marketing_head` and `team_lead`; removed legacy approver job-role fallbacks ("Creative Manager (TL)").
- ❌ **Legacy User Routes:** Legacy `/api/users` endpoints replaced by `/api/people` and `/api/admin/access-requests`.
- ❌ **Credentials in Git:** `USERS_AND_PASSWORDS.md` untracked from git index; hardcoded passwords replaced with environment variables.

---

### 5. Final Launch Checklist

- [x] **Database Clean & Reset:** Run `npm run seed:demo` to seed canonical HACA staff and demo accounts.
- [x] **Environment Variables Verified:** Ensure `JWT_SECRET`, `ADMIN_SEED_PASSWORD`, `DEMO_SEED_PASSWORD`, and `MONGODB_URI` are configured.
- [x] **Worker Process:** Start background worker daemon via `npm run worker -w apps/api`.
- [x] **API & Web Build:** Compile production bundles via `npm run build`.
- [x] **Security Audit:** Confirm no credentials or debug tokens exist in repository or documentation.
- [x] **Test Verification:** Confirm all 302 tests pass across monorepo (`npm test`).

---

## Workflow V2 Build Precondition Baseline

### Verification Results (2026-10-25)
- **Authoritative Spec:** [docs/WORKFLOW.md](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/docs/WORKFLOW.md) verified present (422 lines).
- **`npm install`:** PASSED (687 packages audited, up to date).
- **`npm run typecheck`:** PASSED (0 errors across `@mmp/shared`, `@mmp/api`, `@mmp/web`).
- **`npm run build`:** PASSED (`@mmp/shared` built in 2.8s, `@mmp/web` built in 24.04s).
- **`npm test`:** PASSED (20 test files, 296 tests passed, 0 failures: 17 files / 285 tests in `apps/api`, 3 files / 11 tests in `apps/web`).
- **`npm run lint`:** FAILED (`'eslint' is not recognized as an internal or external command`; `eslint` is not listed in root or workspace dependencies).

---

## Workflow V2: Verification, Role Journeys, and Sample Data (Status: COMPLETE)

### 1. Executive Summary
Workflow V2 implementation, UI build, verification test suites, role-journey verification, and sample data generation are **100% COMPLETE**.

All architectural principles from [docs/WORKFLOW.md](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/docs/WORKFLOW.md), [docs/UX_SPEC.md](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/docs/UX_SPEC.md), and [docs/SCOPE_RESET.md](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/docs/SCOPE_RESET.md) have been systematically realized and validated across the monorepo:
1. **Simplified Information Architecture:** Exactly two plan kinds (`monthly` and `individual` with a strict 1-row invariant). `project` plan kind and department-lead references have been completely retired.
2. **Canonical 15 Deliverable Types & 4 Pipelines:** `reel_a` (Script $\rightarrow$ Shoot $\rightarrow$ Edit $\rightarrow$ Post), `reel_b` (Shoot $\rightarrow$ Edit $\rightarrow$ Post), `reel_c` (Edit $\rightarrow$ Post), `design_postable` (Content $\rightarrow$ Design $\rightarrow$ Post), and `design_non_postable` (Content $\rightarrow$ Design).
3. **Calendar-Day Offsets:** Counted back from posting date $F$ (`Script: F-8`, `Shoot: F-5`, `Edit: F-2`, `Content: F-5`, `Design: F-2`, `Post: F-0`). Internal default stage hours are maintained in the engine but permanently removed from all user-facing forms.
4. **Authoritative Validation Engine:** Full pre-submission validation on every row mutation, returning standardized `VALIDATION_ERROR_CODES` (`MISSING_REQUIRED_FIELDS`, `UNKNOWN_TYPE`, `PAST_DATE`, `DEADLINE_AFTER_POSTING`, `OUT_OF_ORDER_DEADLINES`, `MISSING_SOURCE_VIDEO`, `MISSING_POSTING_OWNER`, `INVALID_STAGE_OWNER`, `DUPLICATE_ROW`, `INDIVIDUAL_PLAN_ROW_LIMIT`) and warnings (`MONTH_MISMATCH`, `TIGHT_CREATION_BUFFER`, `WORKLOAD_SATURATION`).
5. **State Machine Integrity:** Shoot stage is non-review ("Done and forward", auto-unlocking Edit upon footage delivery). Review stages require workers to transition from `Not Started` $\rightarrow$ `In Progress` before submitting to `Feedback`. Approvals auto-unlock downstream stages; revisions require selecting from the exact 7 canonical root causes.
6. **Social Publishing & Dynamic Holder Derivation:** Post stages transition from `Not Started` $\rightarrow$ `In Progress` $\rightarrow$ `Published`. When all stages are finished, content piece holder derives cleanly as `'Done'` with on-time audit.
7. **Canonical Taxonomies:** Exactly 9 blocker reasons and 7 revision root causes (with "Approval delay" replacing legacy "TL approval delay").

---

### 2. Monorepo Build & Test Verification

| Component | Target Command | Result | Details |
| :--- | :--- | :---: | :--- |
| **Monorepo Typecheck** | `npm run typecheck` | **PASSED** | **0 errors** across `@mmp/shared`, `@mmp/api`, `@mmp/web`. |
| **Production Build** | `npm run build` | **PASSED** | Clean build (`@mmp/shared` tsup in 7.08s, `@mmp/web` Vite bundle in 16.35s). |
| **Unit & Integration Tests** | `npm test` | **PASSED** | **21 test files, 313 tests passed, 0 failures (100% green)**. |
| `@mmp/api` | `vitest run` | **PASSED** | 18 test files, 302 tests passed. |
| `@mmp/web` | `vitest run` | **PASSED** | 3 test files, 11 tests passed. |

#### Baseline Comparison
- **Pre-Workflow-V2 Baseline:** 20 test files, 296 tests passed (17 API / 285 tests; 3 Web / 11 tests).
- **Post-Workflow-V2 Verification:** **21 test files, 313 tests passed (+17 new comprehensive role-journey integration tests in `apps/api/test/workflow_v2_journeys.test.js`)**.

---

### 3. Role Journeys Verification Matrix

| Journey | Role Path | Test Specification | Status | Key Validations |
| :--- | :--- | :--- | :---: | :--- |
| **Journey A** | Admin $\rightarrow$ SM Manager | `apps/api/test/workflow_v2_journeys.test.js`<br>`test/e2e/workflow_v2_journeys.spec.js` | **PASSED** | Inbound access request approval; SM Manager calendar plan creation with Reel A, Reel C (source video), postable poster, and non-postable poster; auto-fill populates 4 stages for Reel A and 2 stages for non-postable poster; manual date override succeeds. |
| **Journey B** | Creative Head $\rightarrow$ SM Manager $\rightarrow$ Creative Head | `apps/api/test/workflow_v2_journeys.test.js`<br>`test/e2e/workflow_v2_journeys.spec.js` | **PASSED** | Creative Head requests changes on row 1 with feedback; rows 2-4 approved; SM Manager amends row 1 brief and resubmits; Creative Head approves; all `ContentPiece` records and `WorkItem` stages materialize with exact computed dates and owners. |
| **Journey C** | Writer $\rightarrow$ Videographer $\rightarrow$ Editor $\rightarrow$ Creative Head $\rightarrow$ SM Manager | `apps/api/test/workflow_v2_journeys.test.js`<br>`test/e2e/workflow_v2_journeys.spec.js` | **PASSED** | Script review & approval; Shoot stage "Done and forward" auto-unlocks Edit without Creative Head gate; Editor submits cut; Creative Head requests revision with canonical root cause (`Creative direction unclear`); Editor resubmits and gets approval; SM Manager publishes; Tracker holder transitions to `'Done'` on time. |
| **Journey D** | SM Manager $\rightarrow$ Creative Head $\rightarrow$ SM Manager | `apps/api/test/workflow_v2_journeys.test.js`<br>`test/e2e/workflow_v2_journeys.spec.js` | **PASSED** | Creative Head rejects whole plan with mandatory concern text; SM Manager views rejection banner with concern and resubmits with resolved topics. |
| **Journey E** | SM Manager | `apps/api/test/workflow_v2_journeys.test.js`<br>`test/e2e/workflow_v2_journeys.spec.js` | **PASSED** | Individual Work plan created with 1 row; attempting a 2nd row triggers validation error `INDIVIDUAL_PLAN_ROW_LIMIT`; single-row submission succeeds. |
| **Journey F** | Team Member $\rightarrow$ Creative Head / SM Manager | `apps/api/test/workflow_v2_journeys.test.js`<br>`test/e2e/workflow_v2_journeys.spec.js` | **PASSED** | Worker flags blocker with canonical reason (`Asset / footage missing`); notification sent to manager with "blocked since" timestamp; unblocking clears issue; overdue alert escalation verified. |
| **Journey G** | Executive | `apps/api/test/workflow_v2_journeys.test.js`<br>`test/e2e/workflow_v2_journeys.spec.js` | **PASSED** | Executive navigates read-only dashboard, plans, tracker, and reports; mutation attempts return 403 Forbidden; menu strictly $\le 8$ items. |

---

### 4. Codebase Audit & Leftover Purge
- **Hour-based wording:** Stripped from all frontend forms, table columns, and modals. Stage effort hours remain strictly encapsulated in backend capacity calculations (`DEFAULT_STAGE_HOURS`).
- **Plan Kinds:** `CALENDAR_PLAN_KINDS` restricted to `['monthly', 'individual']`. `project` kind completely excised from all models, validation rules, and UI dropdowns.
- **Department Lead References:** Completely removed; all creative reviews route exclusively to `creative_head`.
- **Pre-Approval Stage Generation:** Replaced obsolete "recommend after approval" logic. Stages and owners are populated during autofill and finalized upon plan approval.
- **Canonical Enums:** Replaced all legacy internal slugs (`assets_missing`, `waiting_approval`, `scope_change`) with the exact 9 blocker reasons and 7 revision root causes.
- **Documentation Overhaul:** Regenerated [docs/PROJECT_DOCUMENTATION.md](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/docs/PROJECT_DOCUMENTATION.md) and [docs/FLOW.md](file:///c:/Users/ADMIN/OneDrive/Desktop/HACA/TECH/haca-forge/docs/FLOW.md) to match current Workflow V2 implementation.

---

### 5. Sample & Test Data (`../haca-test-data/`)
The required sample datasets have been created outside the git repository in `c:\Users\ADMIN\OneDrive\Desktop\HACA\TECH\haca-test-data\`:

1. **`minimal-import-template.csv` (848 bytes, 5 columns):**  
   `Posting Date`, `Topic`, `Type`, `For Team`, `Brief`. Designed for 1-click batch import where the auto-fill engine derives all stage owners, pipelines, and dates.
2. **`full-import-template.csv` (2,029 bytes, 24 columns):**  
   Comprehensive specification covering all deliverable properties, stage owners, stage deadlines, reel toggles (`Needs Script`, `Needs Shoot`), source video URL, and remarks.
3. **`november-2026-plan.csv` (3,801 bytes, 10 rows):**  
   Realistic November 2026 HACA marketing schedule containing:
   - 3 Reel variants: Reel A (Script + Shoot + Edit + Post), Reel B (Shoot + Edit + Post), Reel C (Edit + Post with source footage).
   - 3 Postable designs: Static Post, Carousel Post, Story.
   - 4 Non-postable designs: Poster, Brochure, Standee, Certificate.
4. **`validation-errors.csv` (3,819 bytes, 12 rows):**  
   Specifically crafted test rows triggering every system validation error code (`MISSING_REQUIRED_FIELDS`, `UNKNOWN_TYPE`, `PAST_DATE`, `DEADLINE_AFTER_POSTING`, `OUT_OF_ORDER_DEADLINES`, `MISSING_SOURCE_VIDEO`, `MISSING_POSTING_OWNER`, `INVALID_STAGE_OWNER`, `DUPLICATE_ROW`, `INDIVIDUAL_PLAN_ROW_LIMIT`).
5. **`manual-test-script.md` (17,623 bytes):**  
   Step-by-step manual QA test manual with pipeline and offset reference formulas, credential directory, test procedures for Journeys A through G, and sign-off criteria.

---

### 6. Final Launch Checklist

- [x] **Database & Migrations:** MongoDB running; collections aligned to Workflow V2 schemas without data loss.
- [x] **Type Safety & Build:** `npm run typecheck` passes with 0 errors; `npm run build` succeeds cleanly.
- [x] **Test Verification:** All 313 tests passing across monorepo (`npm test` exits with code 0).
- [x] **E2E & Role Journeys:** Journeys A through G validated with dedicated test suites.
- [x] **External Test Data:** 5 CSV and QA guide artifacts generated in `../haca-test-data/`.
- [x] **Documentation Alignment:** `docs/WORKFLOW.md`, `docs/PROJECT_DOCUMENTATION.md`, `docs/FLOW.md`, and `docs/PROGRESS.md` synchronized.

---

## Database Wipe: Keep Users Only (Status: READY FOR CONFIRMED RUN)

### 1. Executive Summary
Implemented and validated the safe, idempotent database wipe script (`scripts/wipe-keep-users.js`) and test suite (`apps/api/test/wipe_keep_users.test.js`):
- **User Accounts Preserved:** All 13 local user accounts (including Admin, Creative Head, SM Manager, Team Members, pending set-password invites, and Executive Director) remain completely intact with all roles, preferences, capacities, department assignments, and passwords preserved.
- **Session Security:** Session tokens are invalidated (`refreshTokens: []`) across all accounts so users sign in afresh.
- **Reference & Config Standardization:** Standardized `departments` to canonical 7, `priorities` to canonical 3 (pruning 'Urgent'), `profiles` to single-brand mode (HACA active, 6 inactive), `automationrules` to canonical 6 rules with runtime state cleared, and `reportdefinitions` to canonical 4 reports with runtime state and orphan recipients cleared.
- **Transactional Clean Slate:** Empties all transactional collections (`activityevents`, `contentpieces`, `workitems`, `calendarplans`, `assignment_overrides`, `notifications`, `accessrequests`, `counters`, `blockers`, `feedbackentries`, `revisionflags`, `scheduledreports`) while preserving collections and indexes.
- **Retired Collections Purge (`--drop-empty`):** Drops collections without an active Mongoose model (e.g. `teams`).
- **External Pre-Wipe Backup:** Automatically exports every non-empty collection as formatted JSON to a backup directory outside the repository (`../haca-backups/<timestamp>`). Refuses paths inside the repository. Aborts if any file fails or is empty.
- **Stored File Audit:** Scans all deleted documents and lists the stored files they reference in `stored-files.txt` in the backup directory.
- **BullMQ Queue Clearing (`--clear-queues`):** Obliterates all BullMQ Redis keys (`bull:*`) and repeatable jobs. Verified that `worker.js` re-registers all 6 repeatable jobs automatically on startup.
- **Legacy Cleanup:** Deleted old `scripts/wipe-keep-admin.js` and obsolete `wipe_keep_admin.test.js`.

### 2. Verification & Test Results
- **Isolated Test Suite:** `apps/api/test/wipe_keep_users.test.js` passed **22 / 22 tests** asserting all guards (production refusal, non-local host refusal, db-name mismatch, inside-repo backup refusal), dry-run immutability, complete user preservation, reference data resets, stored-file extraction, and strict idempotency on second runs.
- **Dry-run on Local Database:** Verified via `node scripts/wipe-keep-users.js` against `marketing_portal`.

---

## Pipeline Visibility and Status UI (Status: COMPLETE)

### 1. Preconditions Verification
- **Install & Workspace Alignment:** Confirmed intact (`@mmp/shared`, `@mmp/api`, `@mmp/web`).
- **Typecheck:** `npm run typecheck` passed cleanly with 0 errors across all workspaces.
- **Build:** `npm run build` completed cleanly (shared CJS/ESM/DTS, web Vite production build in 7.77s).
- **Tests:** `npm test` passed **328 / 328 tests across 21 test files** (18 API test files / 317 tests, 3 Web test files / 11 tests).
- **Lint:** `npm run lint` invokes `eslint .` which is not present in root devDependencies (per zero-new-dependencies constraint, noted).

---

## Plan List Fixes (Status: COMPLETE)

### 1. Executive Summary
Resolved all reported issues on the **Calendar > Plans** page for the SM Manager role, eliminating legacy terminology, fixing row count metrics, forbidding invalid zero-row plan submissions, warning on overlapping plan date ranges, blocking exact duplicate monthly periods, supporting plan deletion and renaming, and repairing orphaned zero-row records in the local database.

### 2. Step 1 Investigation Findings
1. **Origin of `PLAN-2026-10-001`:**
   - **Created In:** `apps/api/test/scope_reset_r4.test.js:191-200` at `2026-10-25T18:13:07.731Z` by SM Manager ID `6ade46b3442f9f39fb6810e0`.
   - **Why it had 0 rows:** The test added 1 row and submitted it. In `afterAll` (lines 142-143), the test cleaned up plans matching `code: /R4-/` and rows matching `topic: /R4/`. Because plan codes are generated dynamically as `PLAN-YYYY-MM-NNN`, the regex `/R4-/` failed to match, leaving the plan orphaned in MongoDB while its rows were wiped.
   - **Why it showed "Submitted for Review":** The legacy implementation of `derivePlanStatus` in `@mmp/shared` contained fallback logic: `if (!rows || rows.length === 0) return submittedAt ? 'Submitted' : 'Draft';`. Because `submittedAt` was still stamped on the document, it falsely reported "Submitted" despite having 0 rows.
2. **Missing Row Numbers on Plan Cards:**
   - In `plan.service.js:87-93`, the API returned `{ totalRows, approvedRows, pendingRows }`, while `PlansTab.tsx` accessed `p.rowCount`, `p.approvedRowCount`, `p.submittedRowCount`, `p.changesRequestedRowCount`, evaluating to `undefined` and rendering `"Total: rows · approved · submitted"`.
3. **Non-Derived Status Inconsistencies:**
   - `derivePlanStatus` trusted `submittedAt` on empty arrays.
   - `submitPlan` allowed plans with 0 rows to transition into review.

### 3. Step 2 Fixes Implemented

#### A. Shared Package (`@mmp/shared`)
- **`derivePlanStatus`:** Strictly returns `"Draft"` whenever `rows.length === 0` or `rows` is empty, completely removing reliance on `submittedAt`.
- **`formatPlanRowCounts`:** Returns `"No rows yet"` when total rows is 0. For non-zero rows, produces concise breakdown omitting zero counts (e.g. `'10 rows: 6 approved, 2 submitted, 2 changes requested'`).
- **`calendarPlanCreateSchema`:** Made `title` optional so backend can derive `<Month> <Year>` from `periodStart`.
- **Rebuilt cleanly:** ESM, CJS, and DTS bundles built via `tsup`.

#### B. Backend API (`apps/api/src/modules/calendar/`)
- **Zero-Row Submission Guard:** `submitPlan` throws 400 with exact message `'Add at least one row'` and code `'PLAN_EMPTY_ROWS'` when attempting to submit a plan with 0 rows. `validation.js` also records error `PLAN_EMPTY_ROWS`.
- **Row Metrics Computation (`computePlanRowStats`):** Unifies canonical row counts and breakdowns (`rowCount`, `totalRows`, `draftRowCount`, `submittedRowCount`, `changesRequestedRowCount`, `approvedRowCount`, `pendingRows`, and `rowCounts` dictionary).
- **Default Plan Title (`getDefaultPlanTitle`):** Defaults title to `<Month> <Year>` (e.g. `'November 2026'`) when title is omitted.
- **Period Constraints (`checkPlanPeriodConstraints`):**
  - Blocks exact duplicate monthly periods with 400 (`EXACT_DUPLICATE_PERIOD`).
  - Emits interactive warnings for overlapping periods (`OVERLAPPING_PERIOD`) containing the conflicting plan ID and code.
  - Ignores cancelled plans.
- **Plan Deletion (`deletePlan`):** Allows SM Manager or Admin to delete Draft plans with zero approved rows. Deletes all associated rows, removes the plan, and logs `ActivityEvent` with action `calendar_plan.deleted`.
- **Plan Renaming (`updatePlan`):** Allows updating title via `PATCH /api/calendar-plans/:id`.
- **Robust Code Generation (`generatePlanCode`):** Queries the maximum existing numeric sequence in the monthly prefix to prevent sequence collision upon document deletions.
- **On-Read Self-Healing:** `listPlans` and `getPlanById` automatically clear legacy `submittedAt`, `approvedAt`, `approvedById`, and `rejectionConcern` if a plan has zero rows.
- **Database Repair Utility (`repairInconsistentPlanStatuses`):** Idempotently repairs plans with zero rows and non-Draft stored fields in the local database.

#### C. Frontend UI (`apps/web/src/pages/calendar/PlansTab.tsx`)
- **Plan Card Rendering:** Displays human-readable row metrics via `formatPlanRowCounts` (or `"No rows yet"`). Displays amber pill badge when `submissionWarnings` includes an overlapping period.
- **Header Actions:** Added Rename Plan button (`Edit2`) and Delete Plan button (`Trash2`).
- **Overlapping Period Banner:** Renders amber warning banner in the plan detail header linking directly to conflicting plans.
- **Submit Button Guard:** Disabled with tooltip and amber alert message `'Add at least one row'` when row count is 0.
- **Create Plan Modal:**
  - Label changed to **"Plan Name"** with placeholder `e.g. November 2026`.
  - Date change auto-populates `<Month> <Year>` if title is blank or unmodified.
  - Plan Kind options: `"Monthly Content Plan"` (`monthly`) and `"Individual Work Plan"` (`individual`) (removed `project`).
  - Notes placeholder updated to `"Content goals, theme or remarks..."`.
- **Rename Plan Modal:** Added dialog with autofocus input and validation to rename plans without page reload.
- **Page Header Text:** Updated to: `"Build the monthly content calendar, check your spreadsheet before upload, and follow the Creative Head's approval row by row."`.

#### D. Comprehensive Wording Sweep
- Replaced the old product name with the then-current one in `<title>`, `<meta>`, `LoginPage.tsx`, `SetPasswordPage.tsx`, `Layout.tsx`, `service.js`, `mailer.js`, and `README.md`.
- Search placeholder updated from `'Search cases & requests'` to `'Search tasks and content'`.
- Eradicated ticketing terminology (`case`, `ticket`, `campaign` outside proper contexts) across user-facing views.

#### E. Local Database Repair
- Executed `repairInconsistentPlanStatuses()` against local MongoDB `marketing_portal`:
  - Repaired `PLAN-2026-10-001`: cleared `submittedAt`, `approvedAt`, `approvedById`.
  - Repaired `PLAN-2026-10-003`: cleared `submittedAt`, `approvedAt`, `approvedById`.
  - Confirmed subsequent execution is 100% idempotent (`repairedCount: 0`).
  - Cleaned leftover orphaned test plans from previous test trajectories.

#### F. Automated Testing (`apps/api/test/plan_fixes.test.js`)
Created dedicated 18-test test suite asserting:
1. `formatPlanRowCounts`: zero rows returns `'No rows yet'`, formats counts cleanly omitting 0s.
2. `computePlanRowStats`: provides canonical and breakdown fields.
3. `derivePlanStatus`: strictly returns `'Draft'` for empty rows regardless of timestamps; correct status derivation across approved, mixed, changes requested, submitted, and draft.
4. Empty plan submission blocked with exact message `'Add at least one row'` (`PLAN_EMPTY_ROWS`).
5. Exact duplicate monthly period blocked with 400 (`EXACT_DUPLICATE_PERIOD`).
6. Overlapping monthly period returns warning linking to conflicting plan; cancelled plans ignored.
7. Default plan title derived as `<Month> <Year>` when omitted; title editing via PATCH.
8. Delete allowed only for Draft plans without approved rows; blocked for approved rows; logs `calendar_plan.deleted` in `ActivityEvent`.
9. Database repair utility repairs inconsistent plans and logs changes.
10. UI Text Scan verifies zero forbidden strings (the old product name, `Search cases & requests`, old subheader text) in web pages.

### 4. Final Quality Gates
- **`npm run typecheck`:** **PASSED** (0 errors across `@mmp/shared`, `@mmp/api`, `@mmp/web`).
- **`npm run build`:** **PASSED** (shared ESM/CJS/DTS and web production bundle compiled cleanly in 12.26s).
- **`npm test`:** **PASSED** (**346 / 346 tests passed across 22 test files** — 19 API test files with 335 tests, 3 Web test files with 11 tests).

---

## WORKSPACES WS3: Review Studio & Media Workspaces (Status: COMPLETE)

### 1. Executive Summary
Completed Phase WS3 according to `docs/WORKSPACES.md` (Sections 3 and 4), `docs/UI_STANDARDS.md`, and strict system constraints.
Zero new dependencies were added: built exclusively using native HTML5 `<video>`, browser DOM APIs, and existing upload signing endpoints.
The system delivers a unified, high-throughput Review Studio cockpit at `/feedback` for Creative Head and Admin, plus dedicated role workspaces for Videographer (`Shoot`), Video Editor (`Edit`), Graphic Designer (`Design`), and Publisher (`Post`), with an upstream outputs viewer (`EarlierOutputsViewer`) and role-based workspace router (`MediaWorkspacePage`).

---

### 2. Capabilities Delivered

#### A. Review Studio Cockpit (`/feedback` - `ReviewStudioPage.tsx`)
1. **Waiting for Approval Queue:**
   - FIFO sorting (oldest submissions first), elapsed waiting days display (`Waiting for X days in queue`), step and owner information.
   - Breadcrumb navigation: `< Prev [X of Y] Next >` with auto-advance to next pending item upon approval or revision request.
2. **Four Specialized Media Viewers:**
   - **Document Viewer (`DocumentViewer.tsx`):**
     - Formatted script/copy reader with version badge.
     - Inline text diff compare mode (`diffUtils.ts`) highlighting additions in green and deletions in line-through red.
     - Text selection floating comment popover anchoring text to review threads.
   - **Video Player Viewer (`VideoPlayerViewer.tsx`):**
     - Native HTML5 video player with speed toggles ($0.5\times$, $1.0\times$, $1.25\times$, $1.5\times$, $2.0\times$), seekbar, and fullscreen.
     - Timecode-pinned comments with interactive pins directly on the timeline seekbar jumping playback to that exact second.
   - **Image & Carousel Viewer (`ImageViewer.tsx`):**
     - Pan & Zoom controls ($50\%$ to $300\%$) with reset.
     - Coordinate-pinned comments (`x%, y%`) with clickable numbered pins.
     - Thumbnail carousel gallery with keyboard navigation and slide indicator (`Slide X of Y`).
   - **Link Opener Viewer (`LinkOpenerViewer.tsx`):**
     - Safe fallback card displaying destination URL, deliverable notes, and secure "Open in New Tab" target link.
3. **Right Context Sidebar (`ReviewStudioSidebar.tsx`):**
   - Accessible tab navigation (`Comments`, `Brief`, `Outputs`, `Versions`).
   - Upstream deliverable outputs viewer with script / footage / graphic downloads.
   - Version history switcher with diff comparison toggle.
4. **Persistent Decision Bar (`DecisionBar.tsx`):**
   - **Mandatory 1 to 5 Star Rating:** Approve button is strictly disabled until a 1–5 score is selected.
   - Optional qualitative feedback note and quality tags (`Sharp Hook`, `Clean Audio`, `On Brand`, etc.).
   - **Request Revision Guard:** Blocked unless at least one anchored comment exists or a revision note is provided. Dropdown for 7 canonical revision root causes.
   - **Keyboard Shortcuts:** `1-5` (rating), `A` (approve), `R` (request revision), `[` (previous item), `]` (next item).

---

#### B. Media Role Workspaces (`apps/web/src/pages/work/workspaces/`)
1. **Videographer Workspace (`ShootWorkspace.tsx`):**
   - Creative brief and target shoot date docked alongside read-only approved script and auto-generated shot list tabs.
   - Chunked resilient video upload engine supporting 1–10 clips up to 500 MB each with progress tracking, pause, and retry.
   - Camera roll and mobile file support; shoot notes capture; submit for approval and link fallback.
2. **Video Editor Workspace (`EditWorkspace.tsx`):**
   - Docked tabs for approved script and raw shoot footage clips.
   - Video cut upload with client-side pre-flight checks: warning if aspect ratio $\ne 9:16$ (vertical reel) or duration $> 90$s.
   - Interactive revision feedback checklist with live counter (`X of Y resolved`) and `role="checkbox"`.
3. **Graphic Designer Workspace (`DesignWorkspace.tsx`):**
   - Docked approved copy panel with quick "Copy Headline" and "Copy Body" buttons.
   - Platform size guide reference cards (Instagram 1080x1350 / 1080x1080, LinkedIn 1200x628, YouTube 1280x720) with dimension mismatch warnings.
   - Image (up to 20 MB) and PDF (up to 50 MB) upload, multi-slide thumbnail gallery with reordering controls.
4. **Publisher Workspace (`PostWorkspace.tsx`):**
   - Download approved deliverable master button.
   - Copy caption and copy hashtags buttons directly from approved script metadata.
   - 4-item pre-publish platform checklist (Aspect ratio verified, Audio synced, Caption/tags pasted, Thumbnail set).
   - Live published URL input and publication datetime picker; "Mark as Posted" action.
5. **Upstream Outputs & Workspace Router:**
   - `EarlierOutputsViewer.tsx`: Read-only viewer for cross-stage collaboration and deliverable file downloads.
   - `MediaWorkspacePage.tsx`: Dynamic role and stage router mounted at `/work/:id/workspace` routing automatically to Shoot, Edit, Design, Post, or Writing Studio based on deliverable stage.

---

---

### 3. Verification & Test Results
- **API Tests:** `apps/api/test/review_studio_and_workspaces.test.js` (**6/6 tests pass**).
- **Web Component Tests:**
  - `apps/web/src/pages/work/workspaces/__tests__/Workspaces.test.tsx` (**5/5 tests pass**).
  - `apps/web/src/pages/feedback/review-studio/__tests__/ReviewStudio.test.tsx` (**10/10 tests pass**).

---

## Workspaces Phase WS4: Ratings in Profiles, Polish, Guardrails and End-to-End Journeys (Status: COMPLETE & VERIFIED)

### 1. Architectural Summary & Delivered Features

#### A. Ratings & Feedback Component & Scoped Profile Views
1. **`RatingsFeedbackSection.tsx` Component:**
   - **Metrics Bar:** 4 cards displaying Rolling 30-Day Average, Rolling 90-Day Average, All-Time Average, and Total Ratings Count.
   - **Monthly Trend Chart:** Mini 6-month historical sparkline chart showing monthly averages and rating counts with tooltips.
   - **Score Distribution Bars:** 5-tier distribution bar breakdown displaying counts and percentages of 5★, 4★, 3★, 2★, and 1★ ratings.
   - **Breakdown by Step Type:** Card displaying average score across each pipeline stage (`Script`, `Shoot`, `Edit`, `Design`, `Post`).
   - **Recent Creative Feedback:** Chronological list of qualitative reviews with deliverable content title, date, rating score, tags, and rater name.
   - **3-Rating Minimum Threshold:** Shows exact card with `"Not enough ratings yet"` and coaching baseline explanation until $\ge 3$ ratings exist.
   - **Mark as Seen:** Optimistic action allowing creative workers to acknowledge new review feedback.
   - **Edit Rating Modal:** Creative Head or Admin can correct a previously submitted rating with mandatory reason field; every correction updates `editedLog` and dispatches `ActivityEvent`.
2. **Page Integrations:**
   - **My Account (`MyAccountPage.tsx`):** Creative workers inspect their own ratings, feedback, and trends.
   - **People Directory (`UsersPage.tsx`):** Leaders (`creative_head`, `sm_manager`, `admin`, `executive`) can click "Ratings" on user cards to inspect performance.
   - **Step Detail (`WorkDetailPage.tsx`):** Completed work items display the quality score, qualitative feedback note, quality tags, and seen marker.

#### B. Institutional Guardrails & Privacy Protections
1. **Zero Leaderboards:** No leaderboards exist anywhere in the platform UI or API.
2. **Zero Rankings or Percentiles:** No ranking endpoints, no cross-person comparisons, no "top performers" lists.
3. **No Ratings Export by Person:** Exports exclude individual worker ratings.
4. **Strict Role-Scoping:**
   - Workers (`team_member`) can **only** access and view their own ratings. Attempting to query another worker's ratings returns `HTTP 403 FORBIDDEN_RATINGS_ACCESS`.
   - Authorized Leaders (`creative_head`, `sm_manager`, `admin`) can view team member ratings for growth and coaching.
   - Executive (`executive`) has read-only access to view ratings across all profiles; mutation attempts return `HTTP 403`.
5. **Decoupled from Compensation:** Prominent notice on profile section: *"Ratings evaluate the craftsmanship and creative quality of approved work for coaching and growth. They are strictly decoupled from compensation, pay, or financial incentives."*

#### C. Aggregated Report Baselines
- **Creative Production Report (`/api/reports/view/creative_production`):** Added `teamAverageRating`, `averageRatingPerStepType`, and a strictly aggregated *"Quality Ratings by Step Type (Aggregated Baseline)"* table (never per-person).
- **Team Performance Digest (`/api/reports/view/team_performance`):** Added `teamAverageQualityRating`, `averageRatingPerStepType`, and a strictly aggregated *"Stage Quality Ratings (Aggregated Baseline)"* section.

#### D. Regression Sweep & Polish
- **Link-Only Placeholders:** Purged old link-only submission placeholders in favor of typed payloads.
- **Role & Label Modernization:** Cleaned obsolete `Lead` labels (renamed to `isReviewerOrAdmin`), verified 0 hits for the old product name.
- **Responsive Layouts & Keyboard Order:** Verified mobile stacked viewports, touch targets ($\ge 44$px), and tab orders across Writing Studio, Review Studio, and Media Workspaces.

---

### 2. Verified Test Suites & Monorepo Statistics

| Workspace | Test Suite File | Tests | Status |
|---|---|---|---|
| **`@mmp/api`** | `apps/api/test/workspaces_ws4_ratings.test.js` | 20 | **PASSED (100%)** |
| **`@mmp/api`** | `apps/api/test/workspaces_ws4_journeys.test.js` | 16 | **PASSED (100%)** |
| **`@mmp/api`** | `apps/api/test/workspaces_ws1_submissions.test.js` | 17 | **PASSED (100%)** |
| **`@mmp/api`** | `apps/api/test/workspaces_ws2_review.test.js` | 16 | **PASSED (100%)** |
| **`@mmp/api`** | `apps/api/test/workspaces_ws3_media.test.js` | 15 | **PASSED (100%)** |
| **`@mmp/api`** | 20 additional backend suites | 339 | **PASSED (100%)** |
| **`@mmp/web`** | `apps/web/src/components/__tests__/RatingsFeedbackSection.test.tsx` | 7 | **PASSED (100%)** |
| **`@mmp/web`** | `apps/web/src/pages/feedback/review-studio/__tests__/ReviewStudio.test.tsx` | 10 | **PASSED (100%)** |
| **`@mmp/web`** | `apps/web/src/pages/work/workspaces/__tests__/Workspaces.test.tsx` | 5 | **PASSED (100%)** |
| **`@mmp/web`** | 5 additional frontend suites | 29 | **PASSED (100%)** |
| **E2E** | `test/e2e/workspaces_ws4_journeys.spec.js` | Specs A–G | **VERIFIED** |
| **Total** | **33 Test Files** | **474 Tests** | **100% PASSED** |

### 3. Playwright & Vitest Journeys (A through G) Verified
- **Journey A (Writer Studio & Revision):** Writer authors draft, submits v1, Creative Head requests revision with anchored text comment, Writer resolves comment and submits v2, Creative Head approves with 5★ rating and `Great hook` tag.
- **Journey B (Shooter & Editor Loop):** Shooter uploads footage package and is approved with 5★ rating; Editor submits cut v1, Creative Head pins timecode comment at second 4 and requests revision; Editor resubmits cut v2 and is approved with 4★ rating.
- **Journey C (Designer Workspace):** Designer submits multi-slide carousel and Creative Head approves with 5★ rating.
- **Journey D (Posting Owner):** Posting owner validates checklist, enters live published URL, and marks deliverable as `Published`.
- **Journey E (Profile Ratings Visibility):** Each worker inspects their own ratings in My Account; Creative Head can inspect all worker profiles.
- **Journey F (Anti-Comparison & Privacy Guardrail):** Cross-worker rating inspection requests strictly return `HTTP 403 FORBIDDEN_RATINGS_ACCESS`.
- **Journey G (Executive Read-Only Walk):** Executive inspects all ratings and deliverables in read-only mode; approval or edit mutations return `HTTP 403`.

---

### 4. Final Launch Checklist
- [x] **Zero New Dependencies:** Implemented strictly using existing workspace dependencies.
- [x] **Monorepo Build:** `npm run build` succeeds cleanly across all packages.
- [x] **Type Safety:** `npm run typecheck` exits with code 0 (zero TypeScript errors).
- [x] **Automated Tests:** 474/474 tests pass across 33 test suites.
- [x] **Strict Privacy Enforced:** Zero leaderboards, zero worker rankings, zero per-person ratings export.
- [x] **Documentation Synchronized:** `docs/WORKSPACES.md`, `docs/PROJECT_DOCUMENTATION.md`, and `docs/PROGRESS.md` fully up to date.

---

## Deliverable Type Normalization & Submission Healing Fix

### 1. Root Cause
1. In `apps/web/src/pages/calendar/PlansTab.tsx`, the Individual Plan creation modal's dropdown contained legacy deliverable type options (`<option value="Reel / Video">`, `<option value="Carousel">`, `<option value="Motion Graphic">`, `<option value="Article / Blog">`) rather than the 15 canonical deliverable types from `DELIVERABLE_TYPES_CONFIG`.
2. When creating an individual deliverable with `"Reel / Video"`, the deliverable was stored with `type: "Reel / Video"`.
3. In `packages/shared/src/index.ts`, `normalizeWorkType` did not map `"Reel / Video"` to canonical `"Reel"`.
4. When calling `/api/calendar-plans/:id/submit`, `validation.js` rejected the row with `HTTP 400 PLAN_SUBMISSION_BLOCKED` (`UNKNOWN_TYPE: Type "Reel / Video" is not one of the 15 supported deliverable types.`).
5. A spurious `MONTH_MISMATCH` warning was also triggered due to comparing timestamped dates without start/end of day boundaries.

### 2. Solution Implemented
1. **`@mmp/shared`**:
   - Updated `WORK_TYPE_ALIASES` in `packages/shared/src/index.ts` to map `"Reel / Video"`, `"reel / video"`, `"Video"`, `"Motion Graphic"` to `"Reel"`, `"Carousel"` to `"Carousel Post"`, and `"Article / Blog"` to `"Other"`.
   - Enhanced `normalizeWorkType` to check `CANONICAL_DELIVERABLE_TYPES` and apply case-insensitive pattern matching.
   - Re-compiled `@mmp/shared` cleanly.
2. **`@mmp/api`**:
   - Added virtual `type` getter/setter in `apps/api/src/modules/calendar/contentPiece.model.js` mapped to `contentType`.
   - Updated `submitPlan` in `apps/api/src/modules/calendar/plan.service.js` to heal incomplete or aliased draft rows (normalizing `type`/`contentType` to canonical types and ensuring Reel default shoot stage configuration).
   - Updated `createPlan` to normalize types and assign default `needsScript`/`needsShoot` for Reels when unassigned.
   - Refined `MONTH_MISMATCH` in `apps/api/src/modules/calendar/validation.js` using start-of-day boundaries (`pStartMidnight`, `pEndMidnight`).
3. **`@mmp/web`**:
   - Updated the Individual Plan modal dropdown in `apps/web/src/pages/calendar/PlansTab.tsx` to list all 15 canonical deliverable types from `DELIVERABLE_TYPES_CONFIG`.
   - Ensured creation payload normalizes the deliverable type and assigns script/shoot flags.
4. **Automated Verification**:
   - Added automated regression test in `apps/api/test/plan_fixes.test.js` asserting that plans with `"Reel / Video"` rows heal and submit successfully with HTTP 200.
   - Verified that all 34 API test files (575 tests) and all 16 web test files (109 tests) pass with 100% green status (684 total tests).
   - Verified clean typecheck (`npm run typecheck`) and web production build (`npm run build`).

---

## Feature: Bunny.net Storage Adapter & Legacy Storage Elimination (Status: COMPLETE)

### 1. Overview & Legacy Storage Removal
- Completely eradicated all legacy cloud storage references across code, documentation, configuration files, env examples, `render.yaml`, and `vercel.json`. Added an automated regression test in `apps/api/test/storage_bunny.test.js` asserting zero matches across the repository.
- Replaced legacy upload signature endpoints (`POST /api/uploads/sign`) with direct backend-mediated upload handling and Bunny.net storage integration.

### 2. Unified Storage Module (`apps/api/src/lib/storage/`)
- Implemented `createStorage(driverName)` with two drivers (`STORAGE_DRIVER`):
  - **`local` (default in dev):** Writes to `apps/api/uploads/`, serves locally via Express static route, strictly restricts directory traversal.
  - **`bunny` (production):** Streamed uploads via native `fetch` PUT directly to Bunny Storage API (`https://<BUNNY_STORAGE_HOST>/<BUNNY_STORAGE_ZONE>/<key>`). Zero new dependencies (native Node `crypto`, `fetch`, `fs`, and streams).
  - Deletes files cleanly on both local disk and Bunny Storage when clips, submission files, chat attachments, or replaced avatars are removed.
  - Advanced HMAC-SHA256 URL Token Authentication (`HS256-` Base64URL) for signed Pull Zone URLs with configurable expiry (10 minutes for work/chat files, 7 days for avatars).
  - Byte-range request support natively validated for seeking through CDN video assets.

### 3. Database Keys & Strict Access Control
- Stored values in MongoDB collections (`users`, `mediaitems`, `submissions`, `workitems`, `chatmessages`) use uniform storage keys (`uploads/...`) instead of full external URLs.
- Existing legacy `/uploads/...` paths automatically map to storage keys across all file access points.
- Access rules (Phase 3 workspace rules, Viewer restrictions, published piece access, chat participant access) are enforced before any signed URL or redirect is generated. Unauthorized requests receive a 404.
- Added `/api/files/refresh` and web client hook (`apps/web/src/lib/fileUrls.ts`) for transparent single-retry URL refresh when signed tokens expire.

### 4. Migration & Documentation
- **Migration CLI (`scripts/migrate-uploads-to-bunny.js` & `apps/api/scripts/migrate-uploads-to-bunny.js`):** Idempotent, dry-run by default, uploads local files to Bunny Storage, rewrites database records to storage keys, preserves local disk files, and enforces safety flags for remote databases (`--allow-remote --db-name=<name>`).
- **Documentation (`docs/STORAGE.md`):** Complete guide for Bunny Storage and Pull Zone setup, token auth configuration, environment variables, signed URLs, migration steps, and local rollback instructions.

### 5. Automated Verification Results
- `npm run typecheck`: **PASSED (0 TypeScript errors across monorepo)**.
- `npm run build --workspace=@mmp/web`: **PASSED (production Vite build in 19.85s)**.
- Full test suite (`npm test`): **174 test files, 2,347 tests passed (0 failed)**:
  - `@mmp/api`: 110 test files, 1,829 passed
  - `@mmp/web`: 64 test files, 518 passed




## Feature: Calendar Upload Workspace (Status: COMPLETE, 2026-11-30)

Uploading a preset calendar no longer loses work, checks rows as they are typed, and fixes date problems in one click. Rules and messages: `docs/CALENDAR_PREPARATION.md` (rewritten to match). Work on `develop`, one commit per step, full gate before each push.

| Step | Commit | What |
|---|---|---|
| 1 | `0584eb9` | One shared plan-row validator (`@mmp/shared` `planRows.ts`: cell parsing, deadlines, owner rule, owner suggestions, validation) used live by the browser and authoritatively by the API. "Today" is the IST day everywhere; dates compared as IST `YYYY-MM-DD` (fixes the off-by-one in messages, the plan-period check and the overdue lists). Automatic deadlines never before today (spread evenly from today when the usual offsets would be past; hand-set ones never moved; drafts re-spread at submit). One error for a past posting date. New `TIGHT_SCHEDULE` warning (one day per production step). Auto owners re-picked only on date / type / workflow changes. Close-name suggestions for unknown owners. "Including rows in this upload" on over-limit warnings. |
| 3 | `d34b711` | Working copy (`ImportDraft`, one per user per calendar and month): uploads, pastes and unsaved typed rows, autosaved (~800 ms) with Saving… / Saved, kept on the device and retried offline, resumed after reload or navigation, version check against a second tab. Live checks with Ready / Needs fixes / Warning, summary bar, filters, Next error, "Save N ready rows to plan" (from the stored copy, never the file again; rows with errors stay), "Discard upload". |
| 4 | `aabff32` | Quick fixes, per row and in bulk: move to the earliest valid date, use a shorter workflow (only when it fits), use automatic deadlines, remove. Pre-submit "N rows now have dates in the past" with Fix all. |
| 5 | `c74a3c2` | Gaps 3–6: "Print Poster" (stored value unchanged); optional template columns Brief, Publish Time, Priority, Program / Event (older templates still upload); Workflow choice on individual work (API keeps `needsContent`); job-role warnings on approve / invite and "Can't own steps" in Team Directory. Removed the dead Plans-tab upload dialog and `POST /calendar-plans/preview`, `/commit`. |
| — | (this commit) | Found by the browser check: the close-name button on design rows (hint filed under the Script / Content column); a grid load answering after the working copy joined dropped its rows and autosave then emptied the copy (now kept; month switches clear the previous month's lines at once; a failed working-copy load never deletes the device copy). Regression tests for both. |
| 6 | (this commit) | `docs/CALENDAR_PREPARATION.md` and this entry. |

### Gate (last full run)
- Typecheck clean, web build clean.
- Web: 77 files, 607 tests passed. API: 126 files, 1982 tests passed (the dead `/preview` and `/commit` tests were removed or moved to the grid parser and working-copy upload).

### Browser check
Disposable `marketing_portal_uicheck`, test API on :8095 and web on :5199 (test-only Vite config outside the repo, no `.env` loaded, requests to :8080 aborted). A messy 40-row Excel built from the app's own template:
- 5 past posting dates and 5 too-close full reels;
- 3 number-only dates (2 ambiguous, 1 month-first only);
- 4 unknown owner names;
- 3 "Poster" rows and 1 "Print Poster" with the new columns;
- 3 Edit-only reels without links;
- 16 good rows.

The flow:
1. Upload.
2. Edit a cell, reload mid-way, and check the working copy resumed with the edit kept.
3. Bulk-move the past dates, and apply the suggested names.
4. Save 35 ready rows (5 stay in the working copy).
5. Fix the rest by edits, then save: all 40 rows are in the plan.
6. Submit, and approve as the Creative Manager: the plan is Approved.

Also checked:
- Automatic deadlines are never before today.
- Print Poster is stored as the print type with its details, and "Poster" rows as Static Post.
- No sideways scroll, and no page errors.

**21/21 at 1366 px and 21/21 at 390 px.** Phone edits go through the row panel.

---

## Feature: Full Mobile Responsiveness (Status: COMPLETE except the real-device check, 2026-12-01)

Phones (360/390/414), tablet (768) and small laptop (1024) fixed without changing desktop or any business logic, API response or permission. Rules: `docs/UI.md` §7.

### Audit (before)
All routes × 8 accounts (admin, SM Manager, Creative Manager, writer, two editors, cinematographer/designer, a very long name) × 360/390/414/768 on the disposable `marketing_portal_uicheck` (131 work items, long names, an 82-character title without spaces, a Drive URL title). 620 page×width checks.
- Global: no `viewport-fit=cover`; inputs 13px (iPhone zooms on focus) on almost every page; 10–11px text everywhere (655 instances on Work); `100vh` layouts.
- Shared: header buttons 16–40px; the menu dropped down inside the header with no backdrop or scroll lock; the notifications panel ran off the left edge at 360px; toasts too wide at 360px; dialogs centred with `max-h-[92vh]`; dialogs inside `space-y-*` parents left an uncovered strip (also on desktop); hover-only actions in chat, notifications and snippets.
- Pages: sideways scroll on the plan grid (calendar select and review tabs), the team report (680px print charts) and Work Detail at 768px (an unbreakable title); calendar month chips 30×28; compact 32–40px controls on the plan grid, Live Status, Access & Approvals and login.

### Fixes (commits on develop)
1. `4f2dc22` Global foundation: viewport, 16px fields below 768px, 12px text floor, `dvh`, safe areas, wrapping of long words.
2. `544ecd1` Shared components: slide-in menu drawer, header at 360px, notifications panel, dialogs as full-screen sheets with sticky action rows, tabs that scroll in their bar, toasts, touch sizes, touch access to hover actions, calendar agenda on phones, print charts contained.
3. Pages: Work Detail title, plan-grid controls and tabs, Live Status, Access & Approvals, login and set-password links, the Individual badge; `.ui-btn/.ui-input/.ui-select` are 44px on touch screens.
4. Regression guard: `apps/web/scripts/mobile-check.mjs` (global Puppeteer, no new dependency) and `docs/UI.md` §7.

### Verification
- Mobile check after the fixes: 620 page×width checks, 0 failures (sideways scroll, wide elements, small inputs, console errors); `--strict-taps` passes for the repo script.
- Desktop: the release build (`565664e`) and the new build served side by side from the same test API at 1440px: 32 of 38 page pairs pixel-identical; the other 6 differ only in live data (session order, tab counts, a chart still drawing).
- New tests: `MobileShell.test.tsx` (drawer: dialog, backdrop, close on backdrop/button/Esc/navigation, scroll lock, outside the header; 44px header buttons; CSS contract for viewport, 16px fields, sheets, dvh, safe areas, tabs). No existing test assertion had to change.
- Not done here: the real-device check on an iPhone (Safari) and an Android phone (Chrome). See `docs/UI.md` §7 for how to serve the app on the local network for it.
- Not built: a separate "Filters" sheet. Filter bars wrap and fit at 360px, so the audit found nothing to fix there; a sheet can be added if the real-device check shows it is needed.

---

## Feature: Edit requests on approved plan rows (Status: COMPLETE on develop, 2026-12-02)

Rule change: only the SM Manager edits plan rows. Approvers (Creative Manager, Marketing Growth Manager) and Admin approve or request changes; they never edit rows (this reverts the approver edit access added in `e5ae1dd`).

### What changed
- **One rule for who edits:** `editsPlans` = `calendar.plan` and not `calendar.approve` (`apps/api/src/lib/roleAccess.js`). Approvers and Admin get 403 on `POST grid/rows`, `PATCH :id/rows/:rowId`, add rows, delete rows, upload, save-ready, plan delete and plan move. Reads (grid, owner choices, history, plan) still work.
- **Edit requests:** any change to an approved row is stored as `ContentPiece.pendingEdit`, with a required reason of at least 10 characters (`REASON_REQUIRED`). It is checked with the shared plan-row validator when sent. The row and its steps keep running unchanged until the calendar's approver decides.
  - Approve: atomic claim, then re-check (stale baseline `EDIT_REQUEST_STALE`, started-work lock, validator), then apply through the existing code (reassign notices, deadline changes, replacing the steps).
  - Request changes: comment required (`COMMENT_REQUIRED`); the SM Manager is notified (`row_edit_changes_requested`).
  - The SM Manager can resubmit (pending again; approvers notified again with `row_edit_requested`) or withdraw.
  - Row history records every step. Badges: "Edit waiting for approval" and "Edit changes requested".
  - New module: `apps/api/src/modules/calendar/editRequest.service.js`.
- **Started-work lock for everyone:** `isStepStarted` (shared) = `startedAt` set, or status is not `Not Started`. A started step's owner and deadline never change, the workflow cannot change once any step has started, and the publish date cannot move before a started step's deadline. This is checked when a request is sent and again at approval.
- **No bypass:** these become requests for the SM Manager and return 403 for approvers and Admin:
  - Tracker reassign, reschedule, deadline and skip; Tracker assign (when it changes an existing owner).
  - Team reassign: one request per post; started steps are kept.
  - Deleting an approved row (a delete request; refused while an edit request waits).
  - Moving a plan with approved rows (`CalendarPlan.pendingMove`).
- **Also closed:** `PATCH /api/work/:id` can no longer change the owner, deadline, skip or step fields of an approved post's step (SM Manager: `409 USE_PLAN_EDIT_REQUEST`; others: 403). Deleting a plan that has approved rows is refused (`PLAN_HAS_APPROVED_ROWS`).
- **Web:**
  - Grid: approved rows are no longer edited inline. The row panel asks for a reason and sends "Send edit for approval"; approvers get Approve / Request changes; the SM Manager can withdraw.
  - Delete dialog asks for a reason; the Plans tab is SM-only with a reason field and a move-request banner.
  - Tracker, Work Detail skip and Team reassign ask for a reason.
- **Route guards changed** (snapshot regenerated):
  - `POST grid/rows` and `PATCH :id/rows/:rowId` now require `calendar.plan`.
  - `PATCH /api/content-pieces/:id/reassign` now requires `calendar.plan`.
  - New routes: `POST :id/rows/:rowId/edit-request/decision`, `DELETE :id/rows/:rowId/edit-request`, `POST :id/move-request/decision`, `DELETE :id/move-request`.
  - Full list with file:line: `docs/CURRENT_STATE.md` §3a.

### Gate
- `npm run typecheck`: pass. `npm run build --workspace=@mmp/web`: pass.
- API tests: **2019 / 2019 passed, 128 files** (baseline 2007; +30 in the rewritten `plan_row_edit_after_approval.test.js`, old approver-edit and direct-delete tests updated).
- Web tests: **622 / 622 passed, 78 files** (baseline 619).
- Pushed to `develop` only; `main` untouched until release.

---

## Follow-up: request responses, request versions, emergency reassign (Status: COMPLETE on develop, 2026-12-03)

Follow-up to `6783d91`. Decisions: [A] no change (Admin does not plan). [B] emergency reassign built.

### What changed
- **One response shape:** every route that can create an edit, delete or move request answers `{ editRequested: true, request }` when it stored one, or `{ editRequested: false, ... }` when the change applied directly. This covers grid save, PATCH row, delete row, move plan, Tracker reassign/reschedule/deadline/skip/assign, and team reassign.
- **Web (`apps/web/src/lib/requestResult.ts`):** every caller branches on `editRequested`. A request shows the info message "Sent to the approver for approval"; an applied change shows a success message saying what changed. Team reassign shows one message per outcome (moved now, sent for approval, started steps kept). A reason (at least 10 characters) is asked before every action on an approved post. The Plans tab gained a delete-request button on approved rows; only the SM Manager sees the move picker.
- **Tracker badge:** the same `PendingEditBadge` as the grid and Plans tab ("Edit waiting for approval", "Delete waiting for approval", "Edit changes requested").
- **Request versions:**
  - `pendingEdit.version` and `pendingMove.version` are bumped on every merge or resubmit and never reused (`editRequestSeq` / `moveRequestSeq`).
  - Decisions require `requestVersion` (shared `editRequestDecisionSchema`) and claim on that version.
  - A changed request answers `409 EDIT_REQUEST_CHANGED`; the web reloads and says "This request was updated, review it again".
- **Move requests:** still decided by the source calendar's approver. The target calendar's approvers are told when the request is sent (`plan_move_requested`, info only).
- **Emergency reassign (Admin):** `POST /api/work-items/:id/emergency-reassign`, guarded by `user.manage`, reason at least 10 characters.
  - Allowed for started, unfinished steps (In Progress, Blocked, paused, Feedback with changes requested). Refused while a version waits for review (`SUBMISSION_AWAITING_REVIEW`), for finished steps (`STEP_FINISHED`) and for steps that haven't started (`STEP_NOT_STARTED`). The new owner must pass the owner rule.
  - The step returns to Not Started with `startedAt` cleared. The open round is closed (`round.endedAt`; the shared work-time measure stops there), and the new owner's Start opens a new round. Submissions, comments, rounds and intervals are kept.
  - A pending pause request is cancelled and an approved pause ends; an active blocker stays.
  - Notified: the old owner, the new owner, the SM Managers and the calendar's approvers. Logged as `work_item.emergency_reassigned` (`actingAs: admin`, reason) and in row history.
  - Admin-only button on Work Detail, with an owner picker filtered by the owner rule.
- **API-only routes:** `PATCH /api/content-pieces/:id/reassign` and `/:id/deadline` have no web caller; they are guarded and unchanged.

### Gate
Full gate on the final commit of this change, one step at a time, with no edits during the run:
- `npm run typecheck`: pass. `npm run build --workspace=@mmp/web`: pass.
- Web tests: **645 / 645 passed, 80 files** (was 622 / 78).
- API tests: **2028 / 2028 passed, 129 files** (was 2019 / 128).
- Pushed to `develop` only.

---

## Feature: Shoot, Edit and Design without a link (Status: COMPLETE on develop, 2026-12-03)

Cinematographers, Video Editors and Graphic Designers often have no link to share; the calendar's approver checks their work in person.

### What changed
- **Shared:** `stepRequiresLink(stageKey)` / `LINK_OPTIONAL_STAGES` (Shoot, Edit, Design). `stepLinkSubmitSchema` allows 0 to 20 links; the API decides per step.
- **API (`submit-link`):** Shoot, Edit and Design submit with no link. Script and Content still need one (`LINK_REQUIRED`). Shoot and Edit take at most 1 link and Design at most 20; any link given must be valid https. Every other guard is unchanged (owner only, started, not blocked, not waiting for review, rework started), and so is the outcome (`Feedback`, submitted version).
  - A no-link version is stored as `kind: 'link'` with no files, so no schema or enum change was needed.
  - The Review Hub step timeline marks such a version `noLink`.
- **Owner's screens:** the submit button reads "Shoot done – Submit" / "Edit done – Submit" / "Design done – Submit" on My Work, Work Detail, the Review Hub and Review Studio (also after Start rework). The dialog marks the link field optional.
- **Approver's screens:** Review Studio and Work Detail show the in-person warning above Approve / Request changes for these three steps only. Approve with a 1–5 rating and Request changes with a comment work as before.
- **Missing link on screen:** wherever a link would be, the screen says "Submitted without a link — verify in person" (waiting) or "No link — verified in person" (approved). That covers Review Studio, Review Hub history, and Work Detail (deliverable, approved output, earlier steps, previous step, design handover). Before this, the approved output wrongly said "Not approved yet" and Review Studio showed a blank document.
- **Unchanged:** Script, Content and Post behave exactly as before; workspaces stay locked; clip upload code untouched.

### Gate
Full gate on the final commit, one step at a time, with no edits during the run:
- `npm run typecheck`: pass. `npm run build --workspace=@mmp/web`: pass.
- Web tests: **660 / 660 passed, 81 files** (was 645 / 80).
- API tests: **2033 / 2033 passed, 130 files** (was 2028 / 129).
- Pushed to `develop` only.

---

## Removed: Admin emergency reassign and the target-calendar move notice (2026-12-03)

Two items from `c3208c6` were taken back out as out of scope. They were removed by hand, not by reverting the commit, so the rest of `c3208c6` and all of the no-link work (`e3e81f9`) stay.
- **Emergency reassign removed:** `POST /api/work-items/:id/emergency-reassign`, `emergencyReassign.service.js`, the controller handler, `EmergencyReassignDialog.tsx`, the Work Detail button, the `row.emergency_reassign` history action, `emergency_reassign.test.js`, the two Work Detail tests, and the route snapshot entry. Started steps are locked for everyone again, with no exception.
- **Round `endedAt` removed** from the WorkItem model and the shared `WorkRound` type. The shared work-time calculation and the Start transition are back to their behaviour before `c3208c6`.
- **Move requests:** the target calendar's approvers are no longer notified when a request is sent. They are still told when the move is applied (`performPlanMove`). The source calendar's approver still decides.
- **Docs:** `CURRENT_STATE.md` §3a (244 routes), §3b.4 and §3d updated.

### Gate
Full gate on the final commit, one step at a time, with no edits during the run:
- `npm run typecheck`: pass. `npm run build --workspace=@mmp/web`: pass.
- Web tests: **658 / 658 passed, 81 files** (was 660; the 2 emergency-reassign tests removed).
- API tests: **2026 / 2026 passed, 129 files** (was 2033 / 130; `emergency_reassign.test.js`, 7 tests, removed).
- Pushed to `develop` only.

---

## Calendar updates of 3 Dec, and their follow-up fixes (2026-12-04)

Commits pushed on 3 Dec (`90a43b9`…`e0ed54a`), documented here, and the fixes made on top of them.

### What the 3 Dec commits do
- `90a43b9` **One IST date for step deadlines** (see the entry above and `CURRENT_STATE.md` §3c): shared `istDateKeyToDate` / `dateToIstDateKey`, approval copies planned dates, `deadline` is the source of truth, IST-day overdue checks, `repair-step-deadlines.js`, date tests under `TZ=UTC` and `TZ=Asia/Kolkata`.
- `7ec2f32` **Individual plans:**
  - Submitting needs an owner on every step (Post too when the calendar has a poster).
  - A submitted row can't be edited (`409 ROW_SUBMITTED_LOCKED`).
  - Individual plans keep their planned dates at submit.
- `43651a3` The Create Plan dialog scrolls instead of growing past the screen.
- `7a151be` **New automatic deadline rule and Design columns:**
  - Each step keeps its usual offset before the publish day, clamped to today.
  - With fewer than 2 days left, every step is due on the publish day.
  - The plan grid has Design owner and Design deadline columns.
- `d0624ab` **Design only for every design type** (Story, print types and Other included).
- `96d200a`, `1101690`, `4d45922` **Custom steps for "Other"** (`ContentPiece.customStages`): the SM Manager ticks the steps in the grid row, row panel or Plans tab; steps follow the order Content, Script, Shoot, Design, Edit, Post.
- `e0ed54a` **Review Hub requests:** pending edit, delete and move requests in the Plans approval tab. After an approved edit, the people on the post are told.

### Fixes (this commit)
- **Tests for `d0624ab`:** the two tests that still expected Story to have no workflow choice now expect Design only (`quickFixes.test.ts`, `plan_rows_shared_validator.test.js`). With `d0624ab`, every type has a workflow choice.
- **"Other" offsets:** chosen steps use their usual offset (Script F-8, Shoot F-5, Content F-5, Edit F-2, Design F-2, Post F; shared `USUAL_STAGE_OFFSETS`) with the same clamp rule. That now also covers the approval fallback `calculateStageDueDate`, which used to give the publish day for Script, Shoot and Edit.
- **One notice per person per approved edit** (`applyApprovedEdit`):
  - a deadline-only change sends only `stage_deadline_changed` (the deadline change itself no longer notifies);
  - details with or without a deadline send one `post_details_changed` that names the new deadline;
  - a new owner gets only `stage_assigned`, and the old owner only `stage_reassigned_away`;
  - on a workflow change, each person gets one notice.
- **`repair-step-deadlines.js` now has the same safety as the other repair scripts:**
  - dry run by default, `--confirm` to write;
  - `--db-name` always required and must match `MONGODB_URI`;
  - refuses remote hosts unless `--allow-remote`, and the test database unless `--allow-test-db`.
- **`apps/api/.env.example`:** `FRONTEND_URL` back to `http://localhost:5173` (a local 5174 setting had been committed in `90a43b9`).
- **New tests:** `other_offsets_and_edit_notices.test.js` (7), and the repair-script safety test in `step_deadlines_ist.test.js`.

### Gate
Full gate on the final commit, one step at a time, with no edits during the run:
- `npm run typecheck`: pass. `npm run build --workspace=@mmp/web`: pass.
- Web tests: **658 / 658 passed, 81 files** (were 657 / 658 on `e0ed54a`, 1 failing).
- API tests: **2044 / 2044 passed, 132 files** (were 2035 / 2036 on `e0ed54a`, 1 failing; +7 in `other_offsets_and_edit_notices.test.js`, +1 repair-script safety test).
- API date tests (`npm run test:dates`) under `TZ=UTC` and `TZ=Asia/Kolkata`: 7 / 7 each.
- Pushed to `develop` only; `main` is released after review.

---

## Delay reasons for late submissions (2026-12-04)

Display only: no penalties, no ranking, no effect on ratings or performance figures; no new statuses, no notifications, no new dependencies. Built on top of the IST date fix (`90a43b9`, `e3c9a2c`).

### Rule
- **Late** = today's IST date is after the deadline's IST date (shared `isLateSubmission`, the same rule as overdue). Due today is never late; 00:00 IST the next day is 1 day late (`lateDays`).
- A late submit needs a **category** (`DELAY_REASONS`: Delayed by previous step, Brief unclear, Technical issue, Leave / personal, Other urgent work, Other) and a **note** of at least 10 characters.
  - Missing, or the note is too short → `400 DELAY_REASON_REQUIRED`; unknown category → `400 DELAY_REASON_INVALID`. Nothing is saved.
  - On time: any `delayReason` sent is ignored and nothing is stored.
- **Upstream delay:** when the previous step on the post (not skipped) was approved after its own deadline, `{stageKey, ownerName, daysLate}` is stored with the reason. Worked out by the server (shared `upstreamDelay`); a value sent by the client is ignored.

### API
- `apps/api/src/modules/workItems/delayReason.js` (new): `checkDelayReason` before the save, `recordDelayReason` after it, `delayContext`.
- Checked on every submit path: `submit-link`, `/submit`, `submit-clips`, the owner's transition submit (workspaces open), and Post `mark_as_posted`. Resubmits need a reason again.
- Stored on the step: `WorkItem.delayReasons` (one entry per late version, or per post: `version`, `kind`, `category`, `note`, `daysLate`, `upstream`, `submittedById`, `at`), `select: false`. Plus ActivityEvent `delay_reason_given`.
- New `GET /api/work/:id/delay-context` → `{deadline, late, daysLate, upstream, lastReason}` for the submit dialog. Another worker gets the usual 404.
- Readers: the submission detail (`delayReason` of that version), Review Hub step timeline (`step.delayReason`), Work Detail (`delayReasons`), Tracker list (`stages[].delayReasons`), profile Work tab (`items[].delayReason`), Overdue report done-late rows (`delayReason`, `upstreamDelay`).
- Privacy: a worker sees reasons only on their own steps. Others' steps drop them (`viewerRules.js` `scrubStages`, the submission detail, activity metadata); read-only roles see them. Existing 404 rules unchanged.

### Web
- `StepSubmitDialog` (also the Post dialog): when late, "You're submitting N day(s) after the deadline", a required category select and note. With an upstream delay: "Previous step (<Stage>, <first name>) was approved N day(s) late", and "Delayed by previous step" is pre-selected. A resubmit pre-fills the last reason. Not late: the dialog is unchanged. If the day turns while the dialog is open, the API's answer opens the section.
- `DelayReasonNote` / `DelayReasonChip` (new, read-only): "Late by N day(s) — <category>: <note>" and "Caused by <Stage> approved N day(s) late". Shown in Review Studio above the decision bar, the Review Hub step panel, Work Detail, the Tracker step chip (tooltip), the worker profile Work tab; the Overdue report has "Delay reason" and "Upstream delay" columns.

### Tests
- API `delay_reasons.test.js` (31): the IST boundary (due today 23:30 IST not late; 00:30 IST the next day late), all four paths (late with no reason → 400; short note / bad category → 400; a valid reason stored with `daysLate`, submitter, one event and no notification; on time → nothing stored), the transition submit, upstream (Script approved 3 days late, client value ignored), resubmit, every display place, privacy, measures unchanged. Also part of `npm run test:dates`, run under `TZ=UTC` and `TZ=Asia/Kolkata`.
- Web `DelayReason.test.tsx` (11): the dialog (not late, late, 1 day, upstream pre-select, resubmit pre-fill, Post, the day turning), the note, the chip, the Tracker row.

### Gate
- Changed tests: three older fixtures had deadlines hard-coded in November 2026, now past, so their submits became late; they now use future dates (`media_and_shoot_workspace`, `individual_tracking_and_timing`) or a publish date 14 days ahead (`scope_reset_r4`). The route-guard snapshot has the new route (`scripts/snapshot-route-guards.js`), and the Reports CSV test expects the two new columns.

Full gate on the final commit, one step at a time, with no edits during the run:
- `npm run typecheck`: pass. `npm run build --workspace=@mmp/web`: pass.
- Web tests: **669 / 669 passed, 82 files** (+11 in `DelayReason.test.tsx`).
- API tests: **2075 / 2075 passed, 133 files** (+31 in `delay_reasons.test.js`).
- API date tests (`npm run test:dates`, now with `delay_reasons.test.js`) under `TZ=UTC` and `TZ=Asia/Kolkata`: 38 / 38 each.
- Pushed to `develop` only.

---

## Delay reasons follow-up: approval deadlines, "arrived late", test dates (2026-12-04)

Follow-up to `bf3dd21`. No new features; the delay-reason rules, categories and privacy, edit-request rules, no-link flow and started-work lock are unchanged.

### Findings
- The approval fallback (`calculateStageDueDate`) did not apply the planner's clamp. Reproduced: a reel approved 7 days before its publish date got Script due yesterday, so the worker's first submit asked for a delay reason (`scope_reset_r4` failed with its original 7-day date).
- Other ways a step can start with a past deadline (unchanged, by design): planned deadlines copied at approval, individual plans, the Tracker reschedule of a post that is not approved, standalone work items. See `CURRENT_STATE.md` §3c.
- A run with the clock moved 60 days ahead found 3 time-bomb tests: `phase6e_plan_delete_publish` (2; Post step due 2026-12-10) and `TeamWorkloadPage` (1; "Due 20 Nov" gains the year).

### Fixes
- **Approval deadlines:** `prepareStagesForRow` fills a step with no planned deadline from `autoDeadlineKeys`, the planner's function (usual offsets, never before today IST, all on the publish day when fewer than 2 days are left). Planned deadlines are still copied as-is.
- **Arrived late:** when a step became available to its owner (`unlockedAt`, or creation for the first step) on a later IST date than its deadline, and no previous-step delay applies, the server sets `upstream = { kind: 'arrived_late', daysLate }` (shared `arrivedLateDelay`). The dialog says "This step reached you N day(s) after its deadline" and pre-selects "Delayed by previous step"; elsewhere it reads "Reached the owner N day(s) after its deadline". Same storage (`delayReasons[].upstream`, now with `kind`) and privacy.
- **Test dates:** shared helper `apps/api/test/helpers/dates.js` (days from today, IST, on the shared date helpers). The time-bomb fixtures and the ones moved to 2034 in `bf3dd21` now use them; `TeamWorkloadPage` runs on a fixed fake clock (Date only). `scope_reset_r4` is back to its original 7-day publish date.
- **Clock-shift check:** `CLOCK_SHIFT_DAYS=<n>` moves `Date` forward in both test runners (setup files `apps/api/test/helpers/clockShift.js`, `apps/web/src/test/clockShift.ts`); does nothing when unset.

### Tests
- API `approval_deadlines_and_arrival.test.js` (7): a reel 7 days out has no deadline before today, equal to `autoDeadlineKeys`; far-ahead and <2-day cases; planned deadlines copied as-is; plan approved after the first step's planned deadline → `arrived_late` with the right days, stored on the late submit (client value ignored); a later step unlocked late; a late previous step still comes first; on-time arrival → no upstream. Part of `npm run test:dates` (TZ=UTC and TZ=Asia/Kolkata).
- `delay_reasons.test.js`: its fixture steps are created after their deadline, so they now expect `arrived_late`.
- Web `DelayReason.test.tsx` (+1): the "reached you" line and pre-selection; the read-only text.

### Gate
Full gate on the final commit, one step at a time, with no edits during the run:
- `npm run typecheck`: pass. `npm run build --workspace=@mmp/web`: pass.
- Web tests: **670 / 670 passed, 82 files** (+1).
- API tests: **2082 / 2082 passed, 134 files** (+7 in `approval_deadlines_and_arrival.test.js`).
- API date tests (`npm run test:dates`) under `TZ=UTC` and `TZ=Asia/Kolkata`: 45 / 45 each.
- Clock moved 60 days ahead (`CLOCK_SHIFT_DAYS=60`), both suites, on this code before the commit: web 670 / 670 (82 files), API 2082 / 2082 (134 files). The same run before these fixes failed 3 tests (see Findings).
- Pushed to `develop` only.

---

## Long words wrap at every screen width (2026-12-04)

A title pasted as a long URL ran out of the calendar's quick preview dialog on desktop. Long unbroken text (links, emails, file names) wrapped only below 1024 px (`overflow-wrap: anywhere` on `body` and `.break-words`, `apps/web/src/index.css`); the rule now applies at every width, so cards, dialogs and table cells keep such text inside. Text meant to stay on one line (`truncate`, `whitespace-nowrap`) is unaffected. The calendar preview title also has `break-words`. Not pushed on its own: its gate failed on two `scope_reset_r3` tests that compared a stored IST-midnight date with `Date.now()` and rounded, so the result depended on the time of day (unrelated to the CSS). Fixed in the next change (compare IST date keys) and pushed with it; see the gate there.

---

## Plan-row requests in the Review Hub; request and plan links (2026-12-04)

Fixes two live bugs. No other features. Request rules, recipients, notification texts, the delay-reason feature, the no-link flow and the started-work lock are unchanged.

### Findings
- **Links ignored plan kind.** Every row request notice (`row_edit_requested`, `row_edit_changes_requested`, `row_edit_approved`) used `gridLink(plan)` (`editRequest.service.js`), a `/calendar/plan-grid?...&plan=<id>` link. For an individual plan (e.g. PLAN-2026-12-002, Sales) the grid's `loadGrid` (`planGrid.service.js`) only accepts the month's monthly plans and answered 404 `PLAN_NOT_IN_MONTH` ("That plan is not a monthly plan for this calendar and month."). Move notices already used `/calendar?tab=plans&planId=`, but the Plans tab ignored `planId`.
- **Why a pending delete on an individual Sales row did not show (1.3).** Reproduced with a test plan: the API did list it (`/api/calendar-plans` gave `pendingEditRowCount: 1`, the hub's "Plan approvals" count was 1, the Creative Manager could decide it). It was hidden by the page: the Review Hub opens on "Waiting for review", and requests sat in the 5th tab, "Plan approvals", inside a card per plan. Only the oldest plan opens by itself; the others show one line ("Approved", "0 rows awaiting review", "Waiting since <plan submit date>", "1 edit request" even for a delete), and the request's details load only after the card is opened. Plans are sorted by the plan's submit date, not the request's, so an approved individual plan with a new delete request sits among older plans. Side issues: that tab's count used `review.decide` calendars (reviewers) while deciding needs `calendar.approve` (plan approvers); the move block read fields the API does not send (`toCalendar`, `requestedByName`).
- Decisions: `POST /api/calendar-plans/:id/rows/:rowId/edit-request/decision` and `POST /api/calendar-plans/:id/move-request/decision` (`decideRowEdit`, `decidePlanMove`), both on `requestVersion`, 409 `EDIT_REQUEST_CHANGED` on a stale one.

### Fixes
- **Review Hub "Requests"** (`apps/web/src/pages/feedback/PlanRequestsSection.tsx`, `GET /api/review-hub/requests` → `planRequests` in `reviewHub/service.js`): at the top of the hub, "Requests (N)", every pending edit, delete and move request on monthly and individual plans, oldest first. Approvers: the calendars where the resolver gives `calendar.approve` (admin fallback included), never their own. Read-only viewers: all, no actions. Workers: no section (API 404). Each item: type, plan code and title, calendar, row topic and posting date, requested by and when, reason, and for edits the before → after list. Approve / Request changes (comment required) through the existing routes with `requestVersion`; a 409 reloads and says "This request was updated, review it again". Empty: "No requests waiting".
- **Menu badge:** the Review Hub item shows the same count; refreshed on navigation and after a decision.
- **Links:** approver notices → `/feedback?request=row-<rowId>` / `move-<planId>` (scrolls to and focuses the request). Notices back to the SM Manager → `/calendar?tab=plans&planId=<id>`; the Plans tab now opens that plan. No other plan-grid links are built from a plan.
- **Grid with an individual plan's id:** `PlanGridPage` reads the plan's kind and redirects to its Plans tab view, so old stored notices work too (no migration).
- **Test flake:** `scope_reset_r3` compared stored IST-midnight dates with `Date.now()` offsets and rounded; it now compares IST date keys.

### Tests
- API `review_hub_plan_requests.test.js` (17): Creative Manager sees Sales / Academics / Other requests (monthly and individual, delete, edit, move) with actions, oldest first, all fields; Marketing Growth Manager only Ads; admin all; SM Manager sees them with no actions and is refused row and move decisions; Marketing Head and Production Head read-only; worker 404 with no data; at the service level (`planRequests`) an executive is rejected with 404 and the SM Manager gets `canAct: false` and no item with `canDecide`; an approver never sees their own request; approver notice links open requests in the list (individual and monthly, move); stale `requestVersion` → 409 (row and move); request changes (comment required) and approve a delete on an individual Sales plan, the count drops, the SM notice links to the Plans tab; the plan kind the grid redirect reads.
- Web `PlanRequests.test.tsx` (12): section above the tabs with count and details; approve with the version shown and the badge told; request changes needs a comment; 409 reload and message, next decision on the new version; read-only without buttons; worker without the section; empty state; deep link focus (monthly and individual); grid redirect for an individual plan, grid for a monthly one; menu badge count and update; no badge call for workers.
- Web `PlansTabRequests.test.tsx` (+1): `?planId=` opens that plan.
- `test/fixtures/route_guard_snapshot.json` regenerated (`scripts/snapshot-route-guards.js`): the only change is the new `GET /api/review-hub/requests`, with the same guard as the other Review Hub routes.

### Gate
One run on the pushed commit (with the wrap fix `5d99fcc` under it): shared build, typecheck and web build pass; web **683/683** (83 files); API **2099/2099** (135 files).

---

## Review Hub "Plan approvals" tab: count by plan approvers; move request fields (2026-12-04)

Fixes the two side issues noted in `fc6e51d` (Step 1.3). No other changes.

- **Count:** the tab's count (`reviewInbox`, `apps/api/src/modules/reviewHub/service.js`) filtered plans by `access.decisionCalendars` (reviewers, `review.decide`). It now uses `planApproverCalendars` (`calendar.approve` via the resolver, admin fallback included), the same function the Requests section uses; viewers who approve on no calendar still count every plan.
- **Move request block** (`apps/web/src/pages/feedback/PlansApprovalTab.tsx`): it read `pendingMove.fromCalendar`, `toCalendar` and `requestedByName`, which the API never sends (`/api/calendar-plans` and `/:id` return the stored `pendingMove`: `status, calendar, reason, requestedById, requestedAt, comment, commentById, commentAt, version`; `plan.model.js`). It now shows the plan's calendar → `pendingMove.calendar` by name, the requester (the plan creator's name when `requestedById` is the creator, else "SM Manager") and `requestedAt`.

### Tests
- API `review_hub_plan_requests.test.js` (+3, 20): with Ads set so the Creative Manager reviews but the Marketing Growth Manager approves plans, the Ads plan counts for the Marketing Growth Manager and not for the Creative Manager (fails on the old code), matching the Requests section.
- Web `PlansApprovalMove.test.tsx` (3): "Sales Calendar → Other", requester and time from the stored fields (fails on the old code); another requester shows "SM Manager"; the decision sends the version received.

### Gate
One run on the pushed commit: shared build, typecheck and web build pass; web **686/686** (84 files); API **2102/2102** (135 files).

---

## Reports engine R1: shared definitions and API (2026-12-05)

One report engine for every report (Reports page, calendar filter, profile report, PDF). This phase adds only the shared definitions and the API; no UI changes, and the old reports (`live.service.js`, `/api/reports/*`, `profileKpis.js`, `dashboard.service.js`) are untouched until R6. Definitions, API and access: `docs/CURRENT_STATE.md` section 3i.

- **Shared** (`packages/shared/src/reports.ts`, exported from `@mmp/shared`): `periodRange` (week Mon–Sun IST with ISO week label, month, year; prev/next; trend buckets), the definitions (planned, approved, completed, on time / late, pending buckets, step late, step overdue, stuck), `stuckAt`, `rootCause` (late step, approval wait, late plan approval; `causedBy` down the chain; each step's `upstream` equals the delay-reason feature's), `summarize` (summary, status breakdown, by calendar, trend, delay reasons, works) and `workTimeline`. Reuses the IST date helpers, `upstreamDelay`, `arrivedLateDelay`, `lateDays`, `isFinishedStepStatus`.
- **API** (`apps/api/src/modules/reports/v2.*.js`, mounted at `/api/reports/v2` before the old router): `GET /api/reports/v2` and `GET /api/reports/v2/works/:id`. One query per collection for the period; works paged (default 50, at most 200) while the summary covers all. Access: report.view roles any calendar and person; an Executive only `person=<self>` and works where they own a step (else 404); names only; another person's delay reasons never reach an Executive. Bad parameters: 400 `INVALID_PARAMS`.

### Findings (Step 1)
- **Old figures disagree with each other** (file:line in the Step 1 report): Reports count only pieces with steps (`live.service.js:128`) and deliver non-postable work only through Design (`projectDelivery`); the profile counts steps by due date (`profileKpis.js:121`) and its "in progress" includes waiting for approval (`:158`); the profile strip has no period and counts `In Progress` only (`team/service.js:230,246`); the Performance tab uses server-local months and `updatedAt` (`team/service.js:574,577,764`); the dashboard counts every plan row, drafts included, with UTC month bounds, and calls an approved row "done" (`dashboard.service.js:51,77,78`); its Tracker KPI calls a row overdue by its publish date even when the same row counts as posted.
- **Comparison on one seeded scenario** (`apps/api/test/reports_v2_compare.test.js`, `REPORT_COMPARE_LOG=1` prints the table): planned 9 (Reports) / 11 (dashboard, Tracker) vs 10; completed 3 (Reports) / 9 "done" (dashboard) / 4 (Tracker) vs 4; overdue works 6 (Reports, Tracker) vs 2; overdue steps 2 = 2; steps handed in late 4 = 4; writer's profile 3 assigned, 2 completed, 50% on time vs 3 works, 2 completed, 1 of 2 on time; Performance trend 2 in the current month (by `updatedAt`) vs 2 in the month they were finished. Each difference is pinned with its reason (fixed rule, or a bug in the old code).
- **Indexes:** nothing missing for a year; proposed (not added) `ContentPiece{calendar:1, postingDate:1}` and `{postingDate:1, rowStatus:1}`.

### Tests
- API `reports_engine_shared.test.js` (54): periods (week Mon–Sun IST, ISO Week 1 across a year end, 2026 Week 53, month and year edges, leap year, bad input), every definition, each `stuckAt` state, `rootCause` (writer late → Shoot, Edit and Post caused by Script; approval wait; late plan approval; no delay; a later step late on its own), the invariants for week / month / year × every calendar × everyone and one person, exact year figures, the person filter, the work timeline.
- API `reports_v2_api.test.js` (36) on the seeded scenario (`test/helpers/reportScenario.js`: SM and Ads, reels and designs, a late writer, an approval wait, a waiting design, a blocked step, a non-postable poster, an "Other" row, a skipped step, a draft and a submitted row, a late plan approval): exact figures, buckets, stuck steps, root causes, delay-reason groups, by calendar, the person filter, `upstream` equal to `upstreamOf` for every step; the invariants over HTTP for week, month and year × every calendar × everyone and two people; access per role (Executive only `person=self`, others 404; detail only where they own a step); delay-reason privacy; no email or phone for any role; the full timeline; pagination; defaults; 10 bad parameters → 400.
- API `reports_v2_compare.test.js` (4): the old calculations vs the engine, every difference asserted and explained.
- `npm run test:dates` now also runs the three files above.
- `test/fixtures/unguarded_routes.js` and `unguarded_route_checks.test.js`: the two new routes, checked by `v2.access.js#reportAccess` (no permission-guarded route added, so `route_guard_snapshot.json` is unchanged).

### Gate
One run on the pushed commit: shared build, typecheck and web build pass; web **686/686** (84 files); API **2196/2196** (138 files). Date tests (`npm run test:dates`, 6 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **139/139** each. Clock moved 60 days ahead (`CLOCK_SHIFT_DAYS=60`): date tests 139/139 under both time zones; web and API suites also pass with the clock moved.

---

## Reports page R2: the new page on the reports engine (2026-12-05)

`/reports` is now the new page on `GET /api/reports/v2` (`apps/web/src/pages/reports/ReportsOverviewPage.tsx`). The old page stays at `/reports/legacy` (same guard, no menu link) until R6; `/reports/print` and `/reports/projects/:id` are unchanged, and the Project KPI page links back to `/reports/legacy?report=projects`. No work detail panel (R3), no profile changes (R4), no PDF/CSV (R5). The engine, its definitions and the old report API are unchanged.

### Findings (Step 1)
- Route `/reports` (`App.tsx`): ProtectedRoute > Layout > `RoleBoundary permission="report.view"`; menu entries in `Layout.tsx` (two sidebars, two mobile lists). Executive has no `report.view`, so the page shows Not Found. `ReportPrintPage` imports from the old `ReportsPage.tsx`, which therefore stays where it is.
- `/api/reports/v2` and `/works/:id`: `router.use(authenticate)` (`v2.routes.js:12`) then `reportAccess`.
- Person filter: `/api/people` needs `user.manage`, `people.assign` or `people.view`, which the Viewer lacks, so the v2 response now carries a names-only `people` list.

### What changed
- **Page:** every filter in the URL (default Weekly, this week IST, All calendars, Everyone). Period toggle, ‹ › on the API's `prevKey`/`nextKey`, the API label, a "This week/month/year" reset, a Calendar select, and a searchable Person picker. Four cards with the API values as given; the one derived number is "% of approved". Trend (Recharts: planned area, completed and on-time lines, the bucket label in the tooltip). Status donut with legend and counts; a slice or legend line filters the table. "Why delays happened" chips (hidden when the total is 0); a chip filters the table. By calendar (only for All calendars); a row sets the Calendar filter. Works table: Post, Type, Calendar, Publish date, Current or stuck step and owner, Status (shared status colours), Delay, Root cause. Search by topic (300 ms after typing stops), status, sort (publish date either way, or most delayed), server pages of 50; rows do nothing yet. States: skeletons, "No works in this period", error with retry. Below 768px: cards two across (one column under 360px), charts at full width, tables as stacked cards, 44px controls, no sideways scroll.
- **API** (`v2.service.js` only): table parameters `status`, `delay` (the delay-chip groups over the same steps, respecting the person), `q` (topic, at most 100 characters) and `sort` (`publish` | `publish_desc` | `delay`). They narrow `works` only; the summary, donut, chips, trend and by-calendar stay whole. Bad values → 400 `INVALID_PARAMS`. `people: [{id, name}]`: owners of live steps on the period's works for the calendar (own-scope access: only the viewer).
- **Indexes:** `ContentPiece{calendar:1, postingDate:1}` and `{postingDate:1, rowStatus:1}`.
- Menu description of Reports updated.

### Tests
- Web `ReportsOverviewPage.test.tsx` (18), mocked API:
  - filters update the URL and the API query; ‹ › use `prevKey`/`nextKey`; the reset; a reload restores every filter;
  - the cards show the API values exactly (figures that deliberately do not add up);
  - the donut slice and legend, a delay chip, and a By-calendar row filter;
  - table columns, search, status, sort and pagination;
  - loading, empty and error-with-retry states; names only;
  - 360px: cards, no table, 44px controls;
  - the menu "Reports" link opens the new page.
- Web `TeamMemberRouteBoundaries.test.tsx`: `/reports/legacy` added (Executive → Not Found; other roles get it). `/reports` loads the new page on `/api/reports/v2`; `/reports/legacy` loads the old page on its own API.
- API `reports_v2_table.test.js` (11):
  - the index definitions;
  - `q` (summary untouched), `status` (total equals the donut count), `delay` (with and without a person), `sort`, pagination after the filters;
  - `people` (names only, unchanged by the person picked, an executive sees only themself);
  - 400s.
  - Added to `npm run test:dates`.
- Screenshots (local demo database with the test scenario, never production): Weekly · SM Calendar on desktop (1440px) and at 360px. At 360px, `scrollWidth` = 360 and no control is under 44px.

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **707/707** (85 files);
- API **2207/2207** (139 files);
- date tests (`npm run test:dates`, 7 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **150/150** each.

---

## Reports work detail R3: the work panel (2026-12-05)

A click on a work in the Reports table (or its phone card) opens a side panel built from `GET /api/reports/v2/works/:id` (R1). It shows where the work is stuck, why, who caused the delay, and the root cause. No engine, definition or API change.

### Findings (Step 1)
- **The response** (`workTimeline`, `packages/shared/src/reports.ts:753-833`):
  - `work` (the table row; null for draft rows);
  - `steps[]` in pipeline order, skipped ones included. Each step carries:
    - the dates;
    - `daysLate` and `daysOverdue`;
    - `delayReason`;
    - `approvalWait{days, approverName, approverNames, waiting}`;
    - a ready-made `causedBy` text;
    - `blocker` and `pause`.
  - `stuckAt`, `rootCause{kind, …, delayReason, text}` and `plan`.
  - Approvers come as names only, with no role. The brief's "(Creative Manager: name)" would need an API change, so the panel shows names.
- **Drawer:** `PersonWorkHistoryDrawer` (`.ui-scrim` + `.ui-drawer`) and `lib/useDialogFocus` (focus in, Esc, Tab trap, focus return), reused.
- **"Open work":**
  - `/work/:id` takes a step id and has no route guard.
  - `GET /api/work/:id` accepts `work.request`, `work.update.own` or `work.view_all`, with no further scope check. Every role with `report.view` holds one of them today.
- **Flaky timer:** `WorkerProfilePage.tsx:543` (and the same call at :565) closed the edit dialog with an uncleared 500 ms `setTimeout`. It fired after the test environment was torn down: the "1 error" in an R2 pre-commit run.

### What changed
- **Rows:**
  - Table rows are focusable (Enter or Space opens), with hover and focus styles. Phone cards are buttons with 44px targets.
  - Opening pushes `?work=<contentPieceId>`; X, Esc and browser Back close it, and a shared link opens it directly.
- **Panel** (`apps/web/src/pages/reports/ReportWorkPanel.tsx`), built from the API only:
  - Header: topic, type, calendar, publish date, status badge in the table colours.
  - Status line, for example:
    - "Overdue 2 days — stuck at Edit (Anu, in progress)";
    - "Waiting 3 days for approval of Design (names)";
    - "Changes requested at …", "Blocked 3 days at … : reason", "Paused …";
    - "Completed on time", "Completed 1 day late".
  - Root-cause box: the engine's text plus the delay-reason note; absent when nothing was late.
  - Step timeline, per step:
    - state icon and badge, owner, due date;
    - reached, started, submitted, resubmitted, approved or posted dates;
    - a days-late or days-overdue badge;
    - delay reason and note, the "Caused by …" line, approval wait with the approver, blocker or pause;
    - skipped steps greyed "Skipped", locked steps "Locked".
    - A step waiting by its latest version shows "Waiting for approval" even when its raw status is still Feedback.
  - "Open work" goes to `/work/<stuck step, else last live step>` for users with those permissions.
  - States: skeleton, error with retry, 404 "This work isn't available".
  - Phone: full-screen sheet below 640px.
  - Names only.
- `BUCKET_TONE` (status colours) moved into the panel module and is re-exported by the page.
- `WorkerProfilePage.tsx`: the two dialog-close timers are kept in a ref and cleared on unmount (no behaviour change).

### Tests
- Web `ReportWorkPanel.test.tsx` (19), mocked API:
  - opening by click, Enter and Space sets `?work=`; X, Esc and Back close; a direct link opens; closing keeps the filters;
  - the header;
  - every status-line variant;
  - the late-writer chain ("Caused by" on Shoot, Edit and Post; reason and note on Script);
  - root cause from an approval wait; a step waiting now (raw Feedback) with its approvers; late plan approval; no delay (no box);
  - Skipped and Locked steps; blocker and pause;
  - "Open work" per permission and target step;
  - names only; loading, error with retry, and 404;
  - 360px (card button, full-screen sheet, 44px controls).
- Web `ReportsOverviewPage.test.tsx`: the R2 "a row does nothing yet" check is replaced by the row's focus and hover styles.
- `EditProfileSave.test.tsx`: 20 consecutive runs, all clean (3/3 each, no unhandled errors).
- Screenshots:
  - Taken from a local demo database with the scenario, dropped afterwards. Production was never used.
  - Panels: late writer (Founder story reel), waiting for approval (Workshop poster, Ads), on time (Newsletter copy), each on desktop and at 360px.
  - At 360px the panel is 360 wide, nothing scrolls sideways, and no control is under 44px.

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **726/726** (86 files);
- API **2207/2207** (139 files);
- date tests (`npm run test:dates`, 7 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **150/150** each.

## Reports profile R4: the person's report on the profile (2026-12-05)

The individual profile (`/team/:id` and `/profile`) now shows the same report as `/reports`, scoped to that person, with a person-only quality block. The old profile figures are gone from the screen (their code and routes stay until R6).

### Findings (Step 1)
- **Old sources:** the top strip read `profile.kpis` (`GET /api/team/:id`); the 12 Overview cards and the download read `GET /api/team/:id/kpis` (`profileKpis.js`); the time summary read `/overview`; the Performance tab read `/performance?range=`. Each counted with its own rules, so its numbers could differ from Reports.
- **Tabs:** worker roles: Overview, Work, Performance, Ratings, Activity (+ Changes Log for Admin and the Creative Manager); an SM manager or Creative Manager gets Work and Performance when they own steps, Reviews when they review, and Activity.
- **Access:** the profile API allows `team.profile.view` or your own id (else 404); every role with `team.profile.view` also has `report.view`. v2 lets an own-scope role (the Executive) open only `person=<self>`.
- **Missing for the quality block:** v2 had no ratings and no first-pass figures; added for one person only.

### What changed
- **Shared kit** (`apps/web/src/pages/reports/reportKit.tsx`): `ReportView` (filters in the URL, cards, trend, donut, delay chips, by calendar, works table, work panel) with `fixedPerson`, `header` and `extra`. `ReportsOverviewPage.tsx` is the page header around it and re-exports the kit. No visual change on `/reports`; its tests are untouched.
- **API** (`v2.service.js`): with `person=<id>` the response adds `quality { ratingsCount, averageRating, ratingDistribution, firstPassRate, firstPassCount, firstPassBase }` over that person's live steps on the report's works. The average and the distribution are null under 3 ratings. Never returned for `person=all`. No other engine or definition change.
- **Profile Report tab** (`apps/web/src/pages/team/ProfileReportTab.tsx`): replaces Performance (worker roles, and SM/CM when they own steps). It shows Weekly / Monthly / Yearly with ‹ ›, Calendar (All + 5), no Person picker, the same sections as `/reports` including the work panel, and the quality block (average or "Collecting baseline", the distribution, first-pass %). The coaching note stays. `?tab=report` reopens it; the report filters sit in the URL beside it.
- **Removed from the profile screen:** the KPI strip, the Work figures cards, the time summary, the Performance cards and trend, the `/performance` request and the Range selector (it only fed Performance). Kept: Right Now, Next Up, the 8-week load, the leadership summary, the Work, Ratings, Activity, Changes Log and Reviews tabs, and the old PDF/CSV download (on Overview, until R5).

### Tests
- API `reports_v2_quality.test.js` (5):
  - no quality for `person=all`;
  - 2 ratings give "Collecting baseline" values (null average and distribution);
  - 3 ratings give average 4 and the distribution; a revision makes first pass 50% (1 of 2);
  - the calendar filter narrows it;
  - an Executive's own report equals the SM's view of them, and with no person it is 404.
  - Added to `npm run test:dates`.
- Web `ProfileReportTab.test.tsx` (10):
  - the tab replaces Performance and shows the API values for `person=<id>`, with no Person picker;
  - a filter keeps the person fixed;
  - an Executive on `/profile` asks for `person=<self>`; on another profile it gets "Profile Not Found" and no report request;
  - quality under 3 and at 3 or more ratings; `/reports` never shows quality;
  - parity: the same filters on `/reports` with Person = X and on X's profile give the same request, cards, trend data and works;
  - the old strip, cards and time summary are gone while Right Now, Next Up and the other tabs render;
  - 360px.
- `TeamProfileSuite.test.tsx`: the strip check now asserts the strip is gone and Report replaces Performance.
- Screenshots:
  - Taken from a local demo database, dropped afterwards; email ran on the console driver.
  - Writer Asha Pillai, November 2026: her profile Report tab and `/reports` with Person = Asha Pillai show the same figures (3 planned, 2 completed, 1 pending, 1 late or overdue, the same trend, donut, chips, by calendar and 3 works), on desktop and at 360px.
  - At 360px nothing scrolls sideways (scrollWidth 360) and no control is under 44px.

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **736/736** (87 files);
- API **2212/2212** (140 files);
- date tests (`npm run test:dates`, 8 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **155/155** each.

## Reports downloads R5: PDF and CSV (2026-12-05)

Download PDF (the browser's print, no new library) and Export CSV on `/reports` and on the profile Report tab, with exactly the current filters. The old print pages stay reachable for the legacy pages until R6.

### Findings (Step 1)
- **Old print routes:**
  - `/reports/print` (`ReportPrintPage`, `report.view`) printed the Phase 7 reports (month filters) on a 600 ms timer.
  - `/team/:id/report` (`ProfileReportPage`, route guard `team.profile.view`, API `team.profile.report`) printed `profileKpis` on a 700 ms timer.
  - Neither waited for the charts to render.
- **Charts:** reportKit draws them in `ResponsiveContainer` (measured after mount) with animation already off. The app's print CSS hides every `button`, `header`, `nav`, `aside` and `.fixed`, so the donut legend, delay chips and By-calendar buttons would vanish from a print. A print view needs fixed-size charts and static parts.
- **All works:** `reportV2` already builds the whole list and slices a page (limit at most 200). The export skips the slice. The step timelines are the pure `workTimeline` on the same loaded input, so there is no extra query per work.

### What changed
- **API** `GET /api/reports/v2/export?<filters>&format=json|csv` (`v2.service.js` `exportV2`, `v2.csv.js`):
  - Same access as the report (an Executive only `person=<self>`), names only, delay-reason privacy from the same `loadEngineInput`.
  - json: the report, every work, and `details[]` (the timeline of each late or overdue work, the same as `/works/:id`), plus `generatedAt`.
  - csv: one row per work, with the 13 columns of the brief, UTF-8 with BOM, quoted, formula-safe (`'` before = + - @, tab, CR).
  - File name `HACA-Report-<period>-<calendar>-<person>.csv` (shared `reportExportFileName`: letters in any script, digits, spaces, `.` `_` `-`).
  - More than 5000 works (`REPORT_EXPORT_MAX_WORKS`): 400 `TOO_MANY_WORKS`, asking to narrow the filters.
  - `reportV2` and `exportV2` share one builder, so the figures are the same by construction. No engine or definition change.
- **Print views** (`apps/web/src/pages/reports/ReportPrintView.tsx`), A4 portrait:
  - Header: HACA logo, "Creative Production Report", period, calendar, person, generated at (IST) and by whom.
  - Summary cards (the same component as the screen); quality and the coaching note on the profile print.
  - By calendar (All only); trend and donut at a fixed size; delay reasons.
  - The full works table, with its header repeated on each page.
  - "Late and overdue details": the status line (where it is stuck), the root cause with the reason note and who caused it, and the step chain.
  - Page breaks before the works and the details. No buttons, links or contact details.
  - `window.print()` runs only after the data, both charts and the logo have rendered (`?autoprint=0` for none).
- **Routes:**
  - `/reports/print` is the new view; the old one moved to `/reports/legacy/print`, and the legacy page's button follows.
  - `/team/:id/report` is the new profile print (guard `team.profile.report`; the person comes from the route); the old one moved to `/team/:id/report/legacy`.
- **Buttons** "Download PDF" (the print view in a new tab with the current filters) and "Export CSV":
  - on `/reports`;
  - on the profile Report tab with `team.profile.report` (an Executive on their own profile has none).
  - The old PDF/CSV row left the profile Overview.

### Tests
- API `reports_v2_export.test.js` (19), also in `npm run test:dates`:
  - json equals `/api/reports/v2` (summary, breakdown, by calendar, trend, delay reasons, people, every work across pages) for five filter sets, and the invariants hold;
  - page and limit are ignored; the details equal `/works/:id`; one person gets their quality block;
  - access: report.view roles; an Executive only for self (json and csv), else 404; signed out 401;
  - delay-reason privacy in json and csv; names only;
  - more than the cap gives 400; bad format or calendar gives 400;
  - csv: BOM bytes, the columns, one row per work, Malayalam with a comma and quotes intact, a formula prefixed, the late work's reason and who;
  - the file name and its sanitising; `csvCell`.
- Web `ReportPrintView.test.tsx` (13):
  - the export query equals the URL filters, including the table filters;
  - header values; the summary; all 60 works (more than one screen page);
  - details with the status line, root cause, note, caused by and steps;
  - no buttons, links or contact details; By calendar only for All;
  - print fires once, only after the data, the charts and the logo; `autoprint=0` never prints; the too-many message;
  - profile print: the person from the route, quality and the coaching note; a 404 gives the not-found page;
  - the /reports buttons: the PDF link with the filters, and the CSV request with the file name.
- Web `ReportPrintRoutes.test.tsx` (5): the new routes call the export; `/reports/legacy/print` and `/team/:id/report/legacy` still load the old pages; an Executive cannot open a profile print.
- `ProfileReportTab.test.tsx` (+3): the profile buttons with `team.profile.report`, none for an Executive on their own profile, the old Overview buttons gone. The R4 check of the Overview download row now asserts it is gone.
- `Phase7dReports` and `Phase8ProfileKpis`: the legacy links point to `/reports/legacy/print` and `/team/:id/report/legacy`.
- `e2e_permission_matrix`: `GET /api/reports/v2/export` added to the named allow-list (`test/fixtures/unguarded_routes.js`), checked by `reportAccess` like the other two v2 routes.
- Samples:
  - Run on a local demo database (dropped afterwards), with the API started without the scheduler, the console email driver, and no baseline users.
  - PDFs saved from the print views with Chrome's print: Weekly · SM Calendar (6 planned, 3 completed, 2 pending, 0 late or overdue now, the same as the screen; the late Founder story reel explained step by step), and the writer's profile (November).
  - CSVs saved through the Export CSV button: Weekly · SM, November all, and the writer's November. BOM present; a Malayalam topic with a comma and quotes kept in one cell.

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **757/757** (89 files);
- API **2231/2231** (141 files);
- date tests (`npm run test:dates`, 9 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **174/174** each.

## Reports cleanup R6: the old reports removed (2026-12-05)

Removes the report code nothing used any more once R1–R5 were in. No behaviour change for the new reports (`/reports`, the work panel, the profile Report tab, PDF and CSV). No database collection or record was deleted; no migration.

### Investigation (before deleting)
- `GET /api/reports/v2/export` runs `authenticate` (`router.use` in `v2.routes.js`); `reports_v2_export.test.js` already checks that an Executive asking for someone else's report gets 404.
- Stored data: no code ever wrote `/reports…` links into notifications; permissions come from the role, so no record can hold `report.configure`. A read-only count on the local `marketing_portal` and `marketing_portal_test` found 0 old report links, 0 `report.configure` in AccessChange or WorkflowConfig, and 0 ReportDefinition / ScheduledReport records. Production was not touched.

### Removed
- API:
  - `modules/reports/routes.js`, `live.controller.js`, `live.service.js` (`/api/reports/overview|overdue|production|quality|projects|projects/:id`);
  - `modules/reports/model.js` (the `ReportDefinition` and `ScheduledReport` model code only; the collections stay);
  - `GET /api/team/:id/performance` (`getPerformance`, `team/service.js getPersonPerformance`) and `GET /api/team/:id/report` (`getReport`, `profileKpis.js getProfileReport`);
  - `GET /api/people/:id/performance`, `GET /api/people/performance/team` and `people/metrics.js`;
  - `server.js` no longer mounts `/api/reports`; the API docs (`openapi.js`) list the three v2 routes instead of two routes that no longer existed.
- Web:
  - `pages/reports/ReportsPage.tsx`, `ReportPrintPage.tsx`, `ProjectKpiPage.tsx`, `ReportViews.tsx`; `pages/team/ProfileReportPage.tsx`; `lib/reportExport.ts`;
  - from `ProfileKpiViews.tsx`: `WorkerCards`, `WorkerCharts`, `DownloadReport`; from `profileFigures.ts`: `workerFigureRows`, `FIGURE_COLUMNS`, `STEP_COLUMNS`.
- Shared: the `report.configure` permission (key list, catalog, comment): 39 catalog keys. It was admin only and no route or screen checked it.

### Kept, and why
- `GET /api/team/:id/kpis` and `getProfileKpis`: the profile still uses it (the SM/CM Work and Report tabs read `worker`, the Creative Manager's Reviews tab reads `creativeHead`, and `canDownload` shows the download buttons). It no longer returns the step list (only the removed report asked for it).
- `PeriodPicker`, `FigureCards`, `ReviewerCards`, `ReviewerCharts`, `EmptyNote` (`ProfileKpiViews.tsx`) and `profileQuery`, `reviewerFigureRows` and the KPI types (`profileFigures.ts`): the Reviews tab.
- `ChartBox`, `CHART_AXIS`, `CHART_COLORS`: moved unchanged from `ReportViews.tsx` to `pages/reports/chartTheme.tsx` (used by the report kit, the print view and the Reviews tab).
- The Dashboard (`reports/dashboard.service.js`, `controller.js`, `/api/dashboard`) and the profile's base `kpis` field.
- The `reportdefinitions` and `scheduledreports` collections and anything stored in them.

### Redirects (web)
- `/reports/legacy` and `/reports/legacy/print` → `/reports`.
- `/reports/projects/:id` → `/reports?work=<id>` (the same work opens in the Reports work panel).
- `/team/:id/report/legacy` → `/team/:id/report`.

### Note on `team.profile.report`
With `/api/team/:id/report` gone, the API checked `team.profile.report` only as the profile's `canDownload`; the export itself took `report.view`. Closed by the export permission fix below.

### Tests
- New API `r6_old_report_routes.test.js` (3): all ten old routes answer 404 for the admin, a lead and the person; `/api/reports/v2`, the export, the Dashboard and `/kpis` still answer (also the person's own); `report.configure` is in no role.
- Web `ReportPrintRoutes.test.tsx` (7): the legacy print tests became redirect tests: `/reports/legacy` and `/reports/legacy/print` land on `/reports` (no print), `/reports/projects/:id` lands on `/reports?work=<id>` and loads that work's panel (`/api/reports/v2/works/<id>`), `/team/:id/report/legacy` lands on `/team/:id/report`; no old API is called.
- Removed with the code: `phase7c_live_reports.test.js`, `Phase7dReports.test.tsx`; the worker cards, download and old profile report tests in `Phase8ProfileKpis.test.tsx` (the Reviews-tab card test stays); the old report, performance and metrics checks in `delay_reasons`, `phase6f_small_fixes`, `phase7g_profile_time`, `phase8b_profile_kpis`, `reports_v2_compare` (the live-report and Performance-tab comparisons; the profile KPI and Dashboard comparisons stay), `review_hub`, `team_profile_api`, `workspaces_ws4_ratings`, `plan_row_workflows`.
- Moved to `/api/reports/v2` (same intent, and the old address now 404): `automation_and_reports`, `e2e_fixed_rules`, `executive_role`, `individual_tracking_and_timing`, `pass1_session_security`, `phase12b_roles`, `scope_reset_r1`, `scope_reset_r4`, `viewer_role`, `workflow_v2_journeys`, `TeamMemberRouteBoundaries`.
- `report.configure`: `permissions`, `phase12b_roles`, `scope_reset_r2`, `service_only_permissions` (`team.profile.report` now checked as `canDownload` across every role), `e2e_permission_matrix` (39 catalog keys), `DashboardRoleViews`.
- Snapshots: `route_guard_snapshot.json` loses exactly the 7 removed guarded routes (regenerated with `scripts/snapshot-route-guards.js`; deletions only); `unguarded_routes.js` loses the 3 removed allow-listed routes.
- The R1–R5 tests (reports engine, Reports page, work panel, profile Report tab, PDF/CSV) pass unchanged.

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **747/747** (88 files);
- API **2209/2209** (141 files);
- date tests (`npm run test:dates`, 9 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **172/172** each.

## Reports rework R1–R6: summary (2026-12-05)
- **R1 engine** (`f511af2`): one set of report definitions in `@mmp/shared` (`reports.ts`, IST days) and `GET /api/reports/v2` (summary, breakdown, by calendar, trend, delay reasons, works table); a comparison test pins every difference from the old calculations.
- **R2 page** (`db7e9d3`): `/reports` on the engine (period, calendar and person filters in the URL, cards, trend, donut, delay chips, works table); the old page moved to `/reports/legacy`.
- **R3 work panel** (`51f62de`): `GET /api/reports/v2/works/:id` and the panel (`?work=<id>`): steps, time, root cause and who caused a delay.
- **R4 profile** (`5cfc0b5`): the profile Report tab is the same report with the person fixed, plus the person-only quality block; replaces the Performance tab.
- **R5 downloads** (`86be26c`, `d4b24f4`): `GET /api/reports/v2/export` (json for the A4 print views, csv), Download PDF and Export CSV on /reports and the profile.
- **R6 cleanup**: the old reports, their pages and `report.configure` removed; old addresses redirect; no data deleted.

## Reports export permission fix (2026-12-05)
One person's report download now needs `team.profile.report`, on the API and on screen.

- **API** (`v2.routes.js`): `GET /api/reports/v2/export` with `person` other than `all` and no `team.profile.report` → **403** `FORBIDDEN` (json and csv). `person=all` keeps `report.view`. The Executive's own export (`person=<self>`, self mode) is unchanged, and other people's are still 404. The report on screen (`GET /api/reports/v2?person=…`) is unchanged. Today this refuses the SM Manager and the Viewer (they hold `report.view` but not `team.profile.report`).
- **Web**:
  - `/reports` hides Download PDF and Export CSV while a person is selected and the user lacks `team.profile.report` (`reportKit.tsx`; everyone's report keeps them).
  - The print view (`ReportPrintView.tsx`, both `/reports/print` and `/team/:id/report`) shows "Not available" instead of asking the export, and also on a 403.

### Tests
- API `reports_v2_export.test.js` (+1, in the date run): SM Manager and Viewer get 403 for another person and for themselves (json and csv) and still 200 for everyone and for the on-screen report; the Creative Manager gets 200 for one person (json and csv). The Executive test (own 200, everyone/another 404) is unchanged.
- Web `ReportPrintView.test.tsx` (+6):
  - /reports with a person: no buttons for SM Manager, Viewer and Executive; the Creative Manager keeps them;
  - with everyone: SM Manager and Viewer keep the buttons;
  - print view of one person: "Not available" with no export request for SM Manager, Viewer and Executive (both print routes); everyone still prints for SM Manager; one person prints for the Creative Manager; a 403 from the export shows "Not available".
- `unguarded_routes.js`: the export's reason names the rule.

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **753/753** (88 files);
- API **2210/2210** (141 files);
- date tests (`npm run test:dates`, 9 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **173/173** each.

## Reports works table: the Post column (2026-12-05)
- **Problem:** on /reports the Post column was squeezed to a few letters ("Pytho / n Webin / ar"), and a title pasted as a link ran one character per line down the row. Cause: the global `overflow-wrap: anywhere` (long words wrap everywhere) lets an auto-width table shrink a text column to almost nothing.
- **Fix** (`reportKit.tsx`, works table only):
  - the Post header and cell get a minimum width (200px, about 240px wide, at most 280px), so ordinary titles wrap between words;
  - the title stops at 3 lines (`line-clamp-3`), with the full title on hover (`title`) and in the row's label;
  - the phone cards cap the title at 3 lines the same way.
- **Checked** in a browser on the local demo database (dropped afterwards): at 1440px the titles wrap by word and the Google Docs link stops at 3 lines with an ellipsis; at 360px the card does the same.
- **Tests:** `ReportsOverviewPage.test.tsx` (+1): the column's minimum width, and the long link's 3-line cap, title and row label; the phone test checks the cap on cards.

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **754/754** (88 files);
- API **2210/2210** (141 files);
- date tests (`npm run test:dates`, 9 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **173/173** each.

## Dashboard v2 D1: the "right now" API (2026-12-05)
A live dashboard API on the reports engine's rules (CURRENT_STATE section 3i), so its numbers match Reports. API only: no UI change, and the old dashboard (`dashboard.service.js`, `/api/dashboard*`) is untouched until D4. It fixes what the read-only review found in the old one: approved rows counted as done, overdue by publish date, skipped steps listed, trends on `updatedAt`, approvals not routed by calendar.

- **Shared** (`packages/shared/src/reports.ts`, helpers only, no definition changed): `NOW_BOARD_STAGES`, `stepNowState`, `stuckAtText`, `nowOpenSteps`, `nowCounts`, `completedBetween`, `stepDueKey`, `isOpenStep`.
- **API** (`apps/api/src/modules/reports/dashboardV2.service.js`, `dashboardV2.routes.js`, `dashboardV2.access.js`; mounted at `/api/dashboard/v2` before the old router, whose `/:role` would catch it):
  - `GET /api/dashboard/v2?calendar=<key|all>` (analytics.team or report.view; the Executive 404): `rightNow` (due today, overdue now, waiting for approval with the oldest wait, blocked or paused, posting today; each with its `list` key), `attention` (this viewer's items, max 20 + total), `board` (open unlocked steps by stage, max 15 per stage + total), `comingUp` (next 3 IST days), `justCompleted` (today and yesterday, the engine's Completed rule), `atLimit` (a number).
  - `GET /api/dashboard/v2/list?key=&calendar=`: the list behind one right-now figure (max 200 + total).
  - `GET /api/dashboard/v2/me?calendar=` (a role that takes steps, or admin): the caller's step in progress, day counts, to do next (overdue → changes requested → due soonest, with start / start rework / submit), steps coming to them (the earlier step, its owner and due date), the last 5 decisions (rating with tags and feedback, or the change request's message; no average), and their week from the engine (`person=<self>`).
- **Rules:** names only; no per-person totals or ranking; skipped steps ignored; IST days; delay reasons as in Reports; attention routed by calendar through the resolver, never your own work; read-only roles get the admin items (minus access requests) flagged `readOnly`; a worker only ever gets their own data.
- **Queries:** the works in play (`WorkItem.distinct`), one `ContentPiece` query, then `loadEngineInput` as in Reports; attention adds one query per collection (requests, plans, pause requests, access requests, names); `atLimit` reuses `workloadByPerson`. Nothing per row or step.
- **Allow-list:** the three routes are in `unguarded_routes.js` with their checks (`dashboardLeadership`, `dashboardSelf`); `unguarded_route_checks.test.js` spies the new module.

### Tests
`apps/api/test/dashboard_v2.test.js` (22, in the date run), on the shared report scenario plus its own rows:
- engine consistency: `overdueNow` equals the engine's overdue steps over the same rows; the overdue list names exactly those steps; the skipped step appears nowhere (view and every list); `justCompleted` follows the Completed rule (an approved Design with its Post open is not done; a non-postable work counts on its final approval);
- right-now counts, board by stage (locked steps left out), coming up;
- routing: the Creative Manager gets SM reviews, never Ads; the Marketing Growth Manager only Ads; admin all; nobody their own; plan approvals, edit, move and pause requests per calendar (the pause note never shown);
- each role's items: SM Manager (no owner, overdue, Post due tomorrow, own request sent back, no reviews), admin (plus access requests, names only), Viewer and Creative Head (admin's minus access requests, all `readOnly`); the 20-item cap;
- HTTP: Executive 404 on `/dashboard/v2` and `/list`; 200 for the leadership roles; `atLimit` a number; no email or phone in any response; calendar filter; 400 on a bad calendar or key; `/me` 404 for roles that take no steps;
- `/me`: to-do order and actions, the step in progress, coming to me names the earlier step and its owner, recent feedback (message, rating with tags and feedback, newest first, no average), my week equals the engine for `person=<self>`, another person's data never returned (a `person` parameter is ignored).

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **754/754** (88 files);
- API **2232/2232** (142 files);
- date tests (`npm run test:dates`, 10 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **195/195** each; `dashboard_v2.test.js` also under `CLOCK_SHIFT_DAYS=60` (both TZ): 22/22.

## Dashboard v2 D2: the leadership page (2026-12-05)
The new `/dashboard` on `/api/dashboard/v2` (D1). UI only: no API or engine change. The old page moved to `/dashboard/legacy` (same guard, no menu link) until D4. Landing rules are unchanged: own-scope users (the Executive) land on `/my-work`, and `/dashboard` sends them there.

- **Files:** `apps/web/src/pages/dashboard/DashboardPage.tsx` (new), `apps/web/src/App.tsx` (routes).
- **Header:** title, Calendar filter (All + 5 calendars, kept in `?calendar=`), "Updated N min ago" with Refresh, and "New plan" for roles with `calendar.plan` (SM Manager; not the superuser) → the existing create flow `/calendar?tab=plans&new=individual`. No "New Deliverable".
- **A. Right now:** due today, overdue now, waiting for approval ("oldest N days"), blocked or paused, posting today ("N posted"). Each card opens a drawer on `/api/dashboard/v2/list?key=`; a row opens the Reports work panel (`?work=`, Back closes it).
- **B. Needs attention:** up to 20 items + "N more"; icon by kind, work and step, owner, days, reason, and one button to where it is handled (review → Review Studio; edit / delete / move / pause requests → the Review Hub; access requests → Access & Approvals; plan approval and sent-back requests → the plan; no owner / overdue / Post due → the work panel). Read-only roles (Viewer, Creative Head) see the items with no buttons. Empty: "Nothing needs your attention".
- **C. In progress:** steps by stage with counts, "+N more" over 15 per stage; on mobile the board scrolls inside its section.
- **D. Coming up / E. Just completed:** next 3 days grouped by day (locked steps marked "Waiting on an earlier step"); today and yesterday. Side by side on desktop, stacked on mobile.
- **At limit:** "N people at their step limit" → `/workload`, only when the number is above 0 and the viewer has `people.view`. A number only; no per-person totals or ranking anywhere.
- **Refresh:** every 60 s, on window focus and on socket `notification:new`; the last data stays on screen while it reloads (no flicker). Loading skeletons, an error with Retry, and empty states per section.
- **Mobile (360 px):** no horizontal page scroll, controls at least 44 px.
- Known (API text, unchanged here): the "no owner" reason shows its due date as `YYYY-MM-DD`.

### Tests
- `apps/web/src/__tests__/DashboardV2Page.test.tsx` (22, mocked): filter writes the URL and refetches; Refresh; the 60 s refetch; focus refetch; socket refetch; New plan only for SM Manager, never "New Deliverable"; Executive redirect; loading and error with Retry; cards and their drawers (rows open the work panel); every attention kind and its link; read-only roles get no buttons; "N more"; empty states; board counts and "+N more"; coming up (days, locked) and just completed; the at-limit link only with permission; the 360 px layout classes.
- `apps/web/src/__tests__/DashboardRoutes.test.tsx` (4): `/dashboard` is the new page; `/dashboard/legacy` is the old page on the old API; leadership lands on `/dashboard`; the Executive lands on `/my-work`.
- Screenshots (local demo DB, `EMAIL_DRIVER=console`, scheduler off, DB dropped afterwards): creative_lead, sm_manager and viewer at 1440 px and 360 px; no page overflow and no target under 44 px in any of them.

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **780/780** (90 files);
- API **2232/2232** (142 files);
- date tests (`npm run test:dates`, 10 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **195/195** each; `dashboard_v2.test.js` also under `CLOCK_SHIFT_DAYS=60` (both TZ): 22/22.

## Dashboard v2 D3: "Your day" on My Work (2026-12-05)
The worker dashboard, at the top of `/my-work`, on `GET /api/dashboard/v2/me` (D1). For the roles that take steps (`takesSteps`: the Executive and the SM Manager). My Work's list, tabs, search and card actions are unchanged below it. Other roles (admin, leads) see My Work as before and never call `/v2/me`.

- **Files:** `apps/web/src/pages/work/MyDaySection.tsx` (new), `apps/web/src/pages/work/MyWorkPage.tsx` (section, list state filter, reload after actions), `apps/api/src/modules/reports/dashboardV2.service.js` (the date fix).
- **Step 1 findings:** My Work had no "Right now" banner; its top was a six-card KPI strip whose Overdue and Due today repeat My day, so the strip is replaced by the section for those roles. The list's tabs (all, stages, outputs, submissions) had no state filters; My day adds four list states (due today, overdue, changes requested, waiting approval), shown as a "Showing: …" chip with "Show all".
- **A. Right now:** the own step in progress: work and step, "Working for Xh Ym" from its own `startedAt` (updates each minute), own due date, Open, and the step's submit button ("<Step> done – Submit", "Submit link", or "Mark as posted"), which opens My Work's submit dialog (delay reason when late). Empty: "Nothing in progress. Pick your next step below."
- **B. My day:** four cards (2×2 on mobile); a card sets the list below to that state and scrolls to it.
- **C. To do next:** up to 5 from `toDoNext` (overdue → changes requested → due soonest) with Start / Start rework (the list's own transition to In Progress) or Submit (the same dialog). "See all" clears the list filter and scrolls to it.
- **D. Coming to me:** "Edit · Sports reel · waiting for Shoot (Faiz Ahmed) · my due 10 Dec"; hidden when empty.
- **E. Recent feedback:** the last 5 decisions: approved with that decision's stars, tags and feedback, or sent back with the comment; a row opens the step. No average.
- **F. My week:** completed, on time, late, pending for the IST week, with "My report" → `/profile?tab=report`.
- **Wording:** own due dates and own working time only; no countdowns, comparisons or other people's figures.
- **Refresh:** on window focus, after any action on the page (list or section), and on socket `notification:new`; the last data stays on screen. First load shows placeholders; an error (or an answer without the day's figures) shows Retry instead of zeros.
- **API fix:** the "no owner" attention reason reads "Design has no owner (due 7 Dec)" (`formatShortDate`, IST), not `YYYY-MM-DD`. No other API or engine change.

### Tests
- `apps/web/src/__tests__/MyWorkDay.test.tsx` (21, mocked): renders from `/v2/me`; working time from own `startedAt`; no KPI strip and one Right now; empty text; Open; each My day card sets the list filter (and Show all clears it); Start and Start rework post the list's transition and reload list and section; Submit opens the existing dialog with the delay reason when late; at most 5 and See all; Coming to me text and hidden when empty; a rating per decision, never an average; My week values and the Report link; the Calendar filter in the URL; focus and `notification:new` refetch keeping data on screen; error and Retry; an unusable answer is an error, not zeros; the SM Manager sees it; creative_lead, growth_lead and admin never call `/v2/me`; 360 px classes and 44 px controls.
- `apps/api/test/dashboard_v2.test.js`: the SM Manager's "no owner" reason has the formatted date (no `YYYY-MM-DD`).
- Existing My Work tests unchanged and passing.
- Screenshots (local demo DB, `EMAIL_DRIVER=console`, scheduler off, DB dropped afterwards): an Executive with a step in progress and the SM Manager, at 1440 px and 360 px; no horizontal scroll, no control under 44 px.

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **801/801** (91 files);
- API **2232/2232** (142 files);
- date tests (`npm run test:dates`, 10 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **195/195** each; `dashboard_v2.test.js` also under `CLOCK_SHIFT_DAYS=60` (both TZ): 22/22.

## Dashboard v2 D4: the old dashboard removed (2026-12-05)
Code only: no data deleted. No change to Dashboard v2 (`/api/dashboard/v2`, `/list`, `/me`), the reports engine or the new pages.

- **API removed:** `reports/dashboard.routes.js` (`GET /api/dashboard`, `/overview`, `/summary`, `/:role`, now 404), `reports/dashboard.service.js`, `reports/controller.js` (its only two handlers), the mount in `server.js`. Shared: `DASHBOARD_KPI_STATUSES`, `DashboardKpiKey`, `dashboardKpiCounts` (only the old dashboard used them). Route-guard snapshot: the four old entries (the unguarded-route list had none).
- **Web removed:** `TeamDashboardPage.tsx` (`/dashboard/legacy` now redirects to `/dashboard`), `GlobalFilterBar.tsx` and `GlobalFilterContext.tsx` (only that page read them; the provider is gone from `App.tsx`), and ProfileView's `/api/dashboard` call for read-only profiles (its result was never shown).
- **Revision flags:** the old page's read-only flag panel went with it. Flags stay on Issues and Blockers (`/issues`, the full list with classify) and the Review Hub ("Flagged (round 4)" tab, step history), with the `revision.flagged` notification; `GET /api/revisions/flags`, the `revision_pattern_flag` job and the data are unchanged.
- **Kept, with reason:** the My Work KPI strip (admin and the leads still see it; D3 replaced it only for roles that take steps); `overdueLabel` (Calendar), `displayStatus` / `roleClass` (profile, team, workload pages); `derivePlanStatus`, `markAwaitingReview`, workload `bandCounts` (other services).
- **Comments only:** `reports/v2.service.js` and `reports/dashboardV2.service.js` no longer name `dashboard.service.js`; `DashboardPage.tsx` says `/dashboard/legacy` redirects.

### Tests
- New: `apps/api/test/d4_old_dashboard_routes.test.js` (2): every old route 404 for admin, lead, viewer, SM Manager and Executive; `/v2`, every `/v2/list` key and `/v2/me` answer as before (same keys, same 404s).
- `DashboardRoutes.test.tsx`: `/dashboard/legacy` now redirects to `/dashboard` and nothing calls the old API.
- Deleted (only covered the old dashboard): `dashboard_and_filters.test.js` (2), `dashboard_kpi_tracker_links.test.js` (5), `DashboardRoleViews.test.tsx` (7).
- Cases removed (old overview only): `reports_v2_compare` (old Dashboard vs engine), `scope_reset_r1` (6 sections), `scope_reset_r2` (member 403), `scope_reset_r4` (8 sections, member rejected), `executive_role` (overview, summary 200). Old-route lines dropped from the `scope_reset_r4` route walks and `revision_root_causes_canonical`.
- Pointed at Dashboard v2: `viewer_role` (allowed pages; no contacts), `r6_old_report_routes`, `phase12b_roles` (permission matrix).
- No-ranking assertions kept and pointed at v2: `e2e_fixed_rules` "no aggregate endpoint ranks people" now walks `/v2`, all five `/v2/list` keys and `/v2/me`; `phase7h_closeout` "the Dashboard lists flags … never by person" becomes "the Dashboard (v2) never groups, counts or ranks by person" over `/v2` and every list (the flag-panel part went with the panel).
- Untouched and passing: `DashboardV2Page.test.tsx`, `MyWorkDay.test.tsx`, `dashboard_v2.test.js`, the reports tests.

### Dashboard v2, D1 to D4 in short
- **D1 (`0c1e71e`):** `GET /api/dashboard/v2` (right now, attention routed by calendar, board, coming up, just completed, at limit), `/list` and `/me` on the reports engine's rules, so the numbers match Reports.
- **D2 (`697311a`):** the new leadership `/dashboard` page on it; the old page at `/dashboard/legacy`.
- **D3 (`898030f`):** "Your day" at the top of My Work for roles that take steps; the "no owner" reason date formatted.
- **D4:** the old dashboard API, page and helpers removed; `/dashboard/legacy` redirects.

### Gate
One run on the pushed commit:
- shared build, typecheck and web build pass;
- web **794/794** (90 files);
- API **2220/2220** (141 files);
- date tests (`npm run test:dates`, 10 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **194/194** each; `dashboard_v2.test.js` also under `CLOCK_SHIFT_DAYS=60` (both TZ): 22/22.

## Review Hub H1: two live bugs and one hub API (2026-12-06)
Phase 1 of 4 of the Review Hub redesign. API and labels only; the hub page is unchanged (H2), and the old `/api/review-hub` routes stay until H4.

- **B1, a waiting step labelled "Changes requested".** Cause: the hub labelled a step from its raw status (`getStepStatusLabel('Feedback')` = "Changes requested"), but a link submission is also saved as `Feedback`. Fix: one shared `stepStatusLabel` (`@mmp/shared`, on `stepReviewState` and the latest version): Waiting for approval / Changes requested / Rework in progress / the plain words. Used by the hub (list and step panel), Review Studio (owner header; the version list now says "Waiting for approval", "Changes requested", "Approved" via `submissionStatusLabel`, with IST short dates instead of the browser's date), Work Detail and My Work.
- **B2, "Overdue by 1 day" on a step submitted on its due date.** Cause: the Overdue rule (`stepTimeLabels`, and the engine's `stepOverdueDays`) looked only at "open, unlocked, past due". Fix, one rule everywhere: a step whose latest version is waiting for review is **never overdue**; the wait is the approver's (an approval wait, as `stuckAt` and `rootCause` already said). A step sent back and still in rework past its due day is overdue, labelled "Rework overdue N days"; the earlier on-time version keeps its on-time record. `evaluateSteps` reads each open step's latest version and passes the review state to `stepTimeLabels`.
- **Review Studio queue:** `waitingDays` in IST calendar days (was 24-hour blocks).
- **New API** `GET /api/review-hub/v2?tab=&calendar=&q=&page=` and `GET /api/review-hub/v2/counts` (`reviewHub/v2.service.js`): one item shape for every kind (`work_review`, `plan_rows`, `row_edit`, `row_delete`, `plan_move`, `pause`, `flag`, `sent_back`, `history`, `my_request`); lists and counts built by the same code, so a count always equals its list. Tabs: approvers and read-only heads (Work reviews, Calendar approvals, Pause requests, Flagged (round 4); Sent back, History); SM Manager (Sent back to me, Waiting for the approver, My steps sent back, History); Executive (Needs my action, Waiting for approval, History). Routing by the resolver (Creative Manager: SM, Sales, Academics & Management, Other; Growth Manager: Ads; admin: all), never one's own work, plan or request. To-do order: overdue or Urgent first, then longest waiting, then due soonest; Calendar approvals kept together per plan, plan groups by their most urgent item; plan items take the earliest posting date involved as their due date and are never overdue. History: last 30 days, 20 a page. `total` = what this person must act on (read-only roles 0). The Viewer still gets 403. Plain words and IST short dates in every text. Links: Review Studio for the version; plan grid (monthly) or Plans tab (individual) with `review=<rowId|move>` (read from H2/H3); pause and flag in the hub (null); Work Detail or the grid row for items sent back.

### Figures that change (and why)
All from the one rule "waiting for review is never overdue" (nothing else changed in the engine):
- **Reports** (`/api/reports/v2`, page, profile report, CSV, PDF): a pending work whose only past-due open step is waiting for review moves from the **Overdue** bucket to **Waiting for approval** (`pendingBreakdown`, the status donut and the table's status); `lateOverdueNow.overdueSteps` no longer counts such steps; `daysOverdue` of the work and of that step in the work timeline is 0 (its approval wait is shown instead). Completed, on time, late, planned, approved, the root cause (still "approval wait", same days) and the delay-reason summary are unchanged; `isStuck`: such a work is stuck only once it has waited more than 2 days (`STUCK_WAIT_DAYS`); before, being past due made it stuck at once.
- **Dashboard v2:** `rightNow.overdueNow` and the `overdue_now` list drop waiting steps (they stay in `waitingApproval`); the board's days overdue for them is 0; the SM Manager's and admin's "Needs attention" no longer list them as overdue steps; `/me` (Your day) no longer counts them as overdue and they are not "to do next" as overdue.
- **My Work:** a waiting step past its due day moves from the **Overdue** group (and the Overdue count) to Upcoming; its card shows no Overdue chip. Rework past due: "Rework overdue N days".
- **Work Detail, Tracker, work list, pipeline stepper, Calendar:** no Overdue chip on a waiting step (the Calendar's step `isOverdue` is now also by IST day and never for a locked or skipped step).
- **Profiles and team:** the profile KPI `lateCount` / `openOverdue` and the Team directory's "late" on the current step no longer count waiting steps.
- **Overdue reminder job:** no "Overdue" notification for a step waiting on its reviewer.

### Tests
- New `apps/api/test/h1_review_hub_v2.test.js` (25, in the date run): B1 labels (shared function, old hub list and step panel, v2); B2 (time labels, v2 on time / late / waiting days / rework overdue, the engine's overdue, bucket, `stuckAt`, root cause and Dashboard `nowCounts`, My Work groups, Review Studio queue in IST days); routing (Creative Manager no Ads, Growth Manager Ads only, admin all, never one's own); each role's tabs; counts equal list totals on `/v2` and `/v2/counts`; totals (read-only 0); Viewer 403; order; plan groups; plan due dates; History 30 days and paging; `shortTitle` ≤ 90; no raw values in any text; links per kind and plan kind.
- New `apps/web/src/pages/feedback/review-studio/__tests__/H1Labels.test.tsx` (2): the version list's plain states and IST dates; the owner header labels.
- Changed: `team_profile_api.test.js` (`lateCount` 1 → 0: its only past-due step is waiting for approval); `fixtures/route_guard_snapshot.json` (the two new routes, same guard as `/api/review-hub`). `test:dates` now includes the H1 test.

### Gate
One run on the final code (HEAD `4314ee5` plus this change, the working tree unchanged from start to end of the run; this entry's figures are the only edit after it):
- shared build, typecheck and web build pass;
- web **796/796** (91 files);
- API **2245/2245** (142 files);
- date tests (`npm run test:dates`, 11 files, now with the H1 test) under `TZ=UTC` and `TZ=Asia/Kolkata`: **219/219** each;
- `reports_engine_shared`, `dashboard_v2` and `h1_review_hub_v2` under `CLOCK_SHIFT_DAYS=60` (both TZ): **101/101** each.

## Review Hub H2: the new page (2026-12-06)
Phase 2 of 4 of the Review Hub redesign. `/feedback` is rebuilt on `GET /api/review-hub/v2` and `/v2/counts` (H1). The old page moved to `/feedback/legacy` (same guard, no menu link) and stays until H4; its code is unchanged apart from two exports (`TimelineEvent`, `describe`) that the new page reuses.

**API commit `57ee331` (its own commit, approved before the page was built).** Four fields added to every `/v2` item, nothing renamed or removed: `stepId` on every step-based kind (`work_review`, `pause`, `flag`, `sent_back`, `history`), `version` and `submittedAt` (the step's latest version, ISO) and `rowCount` on plan-row items (`plan_rows`, and the SM Manager's `my_request` of type `plan_rows`); `null` where a kind has no such value. The latest versions of paused and flagged steps are now loaded as well. Tests: 4 new in `h1_review_hub_v2.test.js` ("H2 fields", each field per kind; the file has 29).

**The page** (`apps/web/src/pages/feedback/ReviewHubPage.tsx`):
- Header "Review Hub" with one line per role (approver "Things waiting for your decision", read-only "What is waiting across the team", SM Manager "Your requests and what came back to you", Executive "Your work in review"); "Open Review Studio" only for roles that decide work.
- One toolbar row: TO DO and TO FOLLOW pill groups with counts, search and a calendar select; tab, search, calendar and page in the URL. No Requests box.
- One card per item: kind icon, short title (2 lines, full title on hover), chips (step, type, calendar, Urgent), one status line, reason or comment. Overdue appears once, in the status line.
- Primary button per kind: "Review →" (work review), "Review in calendar →" (calendar items), Approve / Reject inline for pauses (reject needs a message), Classify inline for flags, "Open" (sent back, history), Start rework / Resubmit for the Executive's own steps. ▸ History opens the timeline inline.
- Calendar approvals grouped by plan (code, title, calendar, requester; one line per item with reason and age; one "Review in calendar →"). Sent back split into "Not started" and "Rework in progress".
- Read-only roles: no action buttons. Loading skeletons, empty states, error with Retry. After any action the list and the counts reload.
- Old links: old `?tab=` values map to the new tabs, `?request=` opens Calendar approvals, `?step=` opens that card.
- 360 px: pills scroll sideways, cards full width, 44 px targets, no sideways page scroll.

**Tests:** new `apps/web/src/pages/feedback/__tests__/ReviewHubV2.test.tsx` (20): each role's header, tabs and buttons; no Requests box; status lines; order kept as served; search and calendar filters in the URL across tabs; old links; pause approve and reject (message required); flag classify; Start rework and Resubmit; plan groups and their link; sent back sections; links per kind; history paging; inline timeline; loading, empty and error with Retry; refetch of list and counts after an action; 360 px classes.

**Screenshots** (local demo DB `marketing_portal_r2demo`, `EMAIL_DRIVER=console`, scheduler off, API :8091, web :5199; DB dropped after): desktop 1440 and 360 px for Creative Manager, Growth Manager, SM Manager, Executive and Marketing Head, plus the Creative Manager's Calendar approvals. No sideways scroll at either width, no control under 44 px, no Requests box, no buttons for the Marketing Head.

### Gate
One run on the final code (HEAD `57ee331` plus this change, the working tree unchanged from start to end of the run; this entry's figures are the only edit after it):
- shared build, typecheck and web build pass;
- web **816/816** (92 files);
- API **2249/2249** (142 files);
- date tests (`npm run test:dates`, 11 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **223/223** each;
- `reports_engine_shared`, `dashboard_v2` and `h1_review_hub_v2` under `CLOCK_SHIFT_DAYS=60` (both TZ): **105/105** each.

## Review Hub H3: plan review mode (2026-12-06)
Phase 3 of 4 of the Review Hub redesign. The Review Hub's calendar links (`review=<rowId|move>`, built in H1) now open a review mode in the plan grid (monthly plans) and in the Plans tab plan view (individual plans), with one shared panel. Decisions use the existing routes; no decision rule changed.

**API commit.**
- New `GET /api/calendar-plans/:id/review` (`planReview.service.js`, read only, same guard as `GET /:id`): the plan, its pending items (move, edit, delete, new rows) with who asked, when, why, the edit's before → after list and the move's calendars, every row with its steps (owner, deadline, state), and per item `canDecide` / `blockedReason`. `canDecide` runs the decision routes' own check (`decisionBlock` wraps `assertDecidesOn`), so the page never offers a button the server refuses.
- `loadGridRows` is exported with an optional `steps` list (the grid's own call is unchanged).
- Approver notices open review mode on the right item (`planReviewLink`, shared with the hub): edit and delete requests, move requests, "plan submitted" (first waiting row) and "row resubmitted" (that row). Notices to the SM Manager are unchanged. Old `/feedback?request=` links still open the hub.
- Tests: new `apps/api/test/h3_plan_review_mode.test.js` (17); `review_hub_plan_requests.test.js` (the two link tests now expect review mode); `fixtures/route_guard_snapshot.json` (the new route).

**Web commit.**
- New `apps/web/src/pages/calendar/plan-review/PlanReviewMode.tsx`: banner ("Reviewing <code> · N items to decide", Prev / Next, Back to Review Hub, leave review mode), the plan's rows with "New" / "Edit waiting" / "Delete waiting" (and "Move waiting"), the selected row outlined and scrolled into view, and the panel (side panel on desktop, bottom sheet on a phone) per kind, with row history. Approve / Request changes (comment required); new rows: Approve selected / Approve all / Request changes with a comment per row. After a decision: message, reload, next item; "All done" at the end; 409 `EDIT_REQUEST_CHANGED` reloads with "This request was updated, review it again". Read-only: no buttons; not the approver or one's own request: no buttons and "Only the <role> can decide this."
- `PlanGridPage.tsx` and `PlansTab.tsx` show it when `review=` is in the URL; the grid's redirect of an individual plan keeps `review=`.
- Tests: new `apps/web/src/pages/calendar/plan-review/__tests__/PlanReviewMode.test.tsx` (24): banner, highlighting, panel per kind, approve and request changes (comment required), new rows (selected, all, comment per row), auto-advance, all done, 409 reload, other errors, read-only and non-approver, Prev / Next, deep links (no item, individual plan from the grid, Plans tab), 360 px bottom sheet.

**Screenshots** (local demo DB `marketing_portal_r2demo`, `EMAIL_DRIVER=console`, scheduler off, API :8091, web :5199; DB dropped after): Creative Manager on an SM monthly plan, an edit, a delete and new rows, each at 1440 and 360 px. No sideways scroll, panel sticky on desktop and a bottom sheet at 360, selected row in view, no control under 44 px.

### Gate
One run on the final code (HEAD `2d5670d` plus both H3 commits, the working tree unchanged from start to end of the run; this entry's figures are the only edit after it):
- shared build, typecheck and web build pass;
- web **840/840** (93 files);
- API **2266/2266** (143 files);
- date tests (`npm run test:dates`, 11 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **223/223** each;
- `reports_engine_shared`, `dashboard_v2` and `h1_review_hub_v2` under `CLOCK_SHIFT_DAYS=60` (both TZ): **105/105** each.

## Review Hub H4: badge, links, one order, old hub removed (2026-12-06)
Phase 4 of 4 of the Review Hub redesign. No new dependencies; no decision, engine or request rule changed; no data removed (code only).

**Step 1 findings (reported before anything was removed).** The menu badge read `GET /api/review-hub/requests` (plan requests only) and refreshed only on `PLAN_REQUESTS_CHANGED` and page changes. Old-screen notice links: `submission_ready` and `approval_requested` (`/feedback?tab=stages&workItemId=`), clip messages and clip submissions (`/feedback?workItemId=`), `revision.flagged` (`tab=flagged`), the flag escalation (`/feedback`), the "plan submitted" fallback (`tab=plans`); sent-back plan notices to the Plans tab even for monthly plans; `revision_requested` to `/my-work?id=`. Review Studio's queue was oldest-first, the hub's Work reviews `compareTodo`. Old hub code used only by itself and its tests: `FeedbackPage.tsx` (except `timeAgo`, `describe`, `TimelineEvent`), `PauseRequestsTab`, `PlanRequestsSection`, `PlansApprovalTab`, `GET /api/review-hub`, `GET /api/review-hub/requests`.

**Built.**
- Menu badge = the person's `/v2/counts` total, one React Query key (`lib/reviewHubCounts.ts`); hidden at 0 and for read-only roles; on the icon rail (collapsed) and the menu; now also in the Worker and Planner menus. Read again on socket `notification:new`, every 60 s, on window focus and after any decision (`apiFetch` signals a successful write to a review, work or calendar route, `lib/reviewCountsEvents.ts`; `PLAN_REQUESTS_CHANGED` is now that event); a burst gives one read.
- Notice links: a submitted version → Review Studio on it (`?submissionId=`, or `?workItemId=`, which Review Studio now reads); a sent-back step → Work Detail; round-4 flag → `/feedback?tab=flags&step=`; escalation → `?tab=flags`; plan submitted with no waiting row → the plan's review link. Notices back to the SM Manager (`planOwnerLink`, `reviewLink.js`): monthly → the plan grid on that row (`&row=<rowId>`, the grid opens the row panel), individual → the Plans tab plan. Calendar items keep `planReviewLink` (edit, delete, move, new rows; checked again for both plan kinds).
- Old links: `/feedback/legacy` → `/feedback`; `/feedback?request=` → review mode while the request waits (every page of the list searched), else the hub with "This request has already been decided."; `/feedback?tab=stages&workItemId=` and `?workItemId=` → Review Studio on the step; `tab=stages` maps to Work reviews.
- One order: `reviewHub/order.js` (`compareTodo`, `reviewOrderFields`) sorts the hub lists and `GET /api/submissions/review-queue`.
- Toolbar: from 1280 px the TO DO and TO FOLLOW pills stay on one line at full width; search and the calendar select sit beside them when there is room, otherwise on the row below (measured: every role's pills on one line and fully visible at 1280 and 1440 px, no page overflow at 360 px); phones unchanged; `max-w-7xl` from 1536 px.

**Removed** (code only): `apps/web/src/pages/feedback/FeedbackPage.tsx`, `PauseRequestsTab.tsx`, `PlanRequestsSection.tsx`, `PlansApprovalTab.tsx`; `GET /api/review-hub` (`reviewInbox`) and `GET /api/review-hub/requests` (`planRequests`, `requestIdOf`, the old tab lists and helpers) — both 404 now. Tests that covered only them: `ReviewHub.test.tsx`, `PlanRequests.test.tsx`, `PlansApprovalMove.test.tsx`, and the old-page cases in `PauseControls`, `Phase13RequestChanges`, `PlanGridRoles`, `NoLinkSteps`, `RootCauseChoices`, `review_hub.test.js` (Inbox), `review_hub_plan_requests.test.js` (old list; the rest now reads the hub's Calendar approvals tab), `h1_review_hub_v2.test.js` (one old-list assertion). Route snapshot: the two routes removed; `e2e_fixed_rules` and `viewer_role` now check `/v2`.

**Kept, with the reason.** `GET /api/review-hub/steps/:id/timeline` and `stepTimeline` (the hub's ▸ timeline, Review Studio's owner view); `planApproverCalendars` (hub v2 and dashboard); `revisionsLabel` (its test); `timeAgo` / `describe` / `TimelineEvent` (moved to `pages/feedback/timeline.tsx`; hub and Review Studio); `lib/planRequests.ts` (alias of the badge event; plan review mode and its unchanged tests); the dashboard's `/feedback?request=` and `?tab=waiting&step=` links (the hub resolves them; the dashboard tests stay unchanged).

**Tests added.** Web: `components/__tests__/ReviewHubBadge.test.tsx` (badge per role, hidden for read-only and at 0, on the rail, one key, updates after a decision, the hub / review-mode event, socket, focus, 60 s, one read per burst; which writes count), `lib/__tests__/apiReviewCountsSignal.test.ts`, `pages/feedback/__tests__/ReviewHubLegacyLinks.test.tsx` (request found monthly / individual / move / on page 2, already decided, `stages&workItemId`, `workItemId`, `flagged`, toolbar classes), `review-studio/__tests__/StudioWorkItemLink.test.tsx`, `Timeline.test.tsx`, a `/feedback/legacy` case in `TeamMemberRouteBoundaries`, two `?row=` cases in `PlanGridRoles`. API: `h4_review_hub_finish.test.js` (Studio order = hub order on the same data; links per kind for monthly and individual plans; removed routes 404). The hub (`ReviewHubV2`), review mode, dashboard, My Work and reports tests are unchanged.

**Screenshots** (local demo DB `marketing_portal_r2demo`, `EMAIL_DRIVER=console`, scheduler off; DB dropped after): sidebar badge expanded and collapsed; toolbar at 1280 px (one line), 1440 px and 360 px.

### Gate
One run on the final code (HEAD `5388890`, both H4 commits; working tree clean from start to end of the run; this entry's figures are the only edit after it):
- shared build, typecheck and web build pass;
- web **842/842** (95 files);
- API **2266/2266** (144 files);
- date tests (`npm run test:dates`, 11 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **223/223** each;
- `reports_engine_shared`, `dashboard_v2` and `h1_review_hub_v2` under `CLOCK_SHIFT_DAYS=60` (both TZ): **105/105** each.

## Review Hub redesign H1–H4: summary (2026-12-06)
- **H1** (`8d303e5`): two live bugs (one shared step label; a step waiting for review is never overdue) and the hub API `GET /api/review-hub/v2` and `/v2/counts` (one item shape, lists and counts from the same code).
- **H2** (`57ee331`, `2d5670d`): the new `/feedback` page: TO DO / TO FOLLOW pills, one card per item with its one action, inline pause and flag decisions, plan requests in Calendar approvals; the old page parked at `/feedback/legacy`.
- **H3** (`5729460`, `ecf4922`): plan review mode in the grid and the Plans tab, `GET /api/calendar-plans/:id/review`, approver notices open it.
- **H4**: menu badge from `/v2/counts` with live refresh, notice links per kind, Review Studio in the hub's order, toolbar on one line from 1280 px, the old hub page and its two list routes removed.
## Rework tracking (2026-12-06)
Leaders can see how many reworks each step, work and person had in a week, month or year, with causes, to coach fairly. Display only: no ranking, no per-person comparison, no penalties, no effect on ratings, workload or anything else. Definitions in `packages/shared/src/reports.ts` (one place); full rules in `docs/CURRENT_STATE.md` section 3i (Rework).

**Before (Step 1 findings).**
- **Where causes were stored:** only in the activity log, as the `submission.revision_requested` event's `metadata.rootCause` (`submissions/service.js` `requestRevision`). The cause was optional (`submissionReviewRevisionSchema`), and the web pre-picked "Brief unclear". It was not stored on the Submission or its comment.
- **Shoot send-backs** (`media/service.js` `finishShootStepReview`) had no cause at all.
- **Revision counts:** `WorkItem.revisions` also counts reviewer moves on `/transition` that create no Submission; first pass mixed three signals.
- **Past decisions without a cause:** production was not checked (off limits). The local dev database had 1 send-back, and it had a cause; the test database had 1, with no event.

**Now.**
- **Required cause:** every "Request changes" (`POST /api/submissions/:id/request-revision`, and `POST /api/work/:id/shoot-review` when clips are flagged) needs one of the 7 canonical causes; without one it answers 400 `ROOT_CAUSE_REQUIRED` before any write. The retired Feedback route still answers 410.
- **Stored decision:** `{ rootCause, comment, ownerId }` is saved on the version as `Submission.changeRequest`, in the same atomic claim (restored if the decision is undone). Round-4 classification is unchanged.
- **Cause select:** the select in Review Studio, Work Detail and the Shoot review starts empty and is grouped (Worker side, Not worker side, Other); Send stays off until a cause is chosen.
- **Engine:** reworks per step (rounds: date, version, reviewer, cause, cause group, comment), per work and in `summary.rework` (`totalReworks`, `stepsSentBack`, `onOtherWorks`, first pass, `byCause`, `byCauseGroup`).
  - Counted by the IST day of the decision, attributed to the owner at decision time.
  - Older decisions read their cause from the activity event (old values mapped), else show "Not recorded".
  - Clip reshoot flags are never counted.
  - The profile quality block's first pass now uses the same rule: approved on the first version.
- **API:** `works[].reworks`, `rework=has`, `sort=reworks`; with one person, `reworkDetails` (and the needs-coaching note for `team.profile.view` viewers on someone else: 4+ reviewed steps and under 50% first pass on worker-side causes; never the person, never `all`, never exported, nothing stored or sent); on a work, `reworkRounds` and `totalReworks`; a Reworks CSV column.
- **Privacy:** causes are shown to report viewers. Reviewer notes go only to the round's owner and `review.read_all`. Own-scope viewers see only their own rounds.
- **UI:**
  - The rework card on /reports and the profile Report tab.
  - A sortable Reworks column and a "Has rework" filter.
  - The work panel shows "Total reworks N" and, per step, "Rework N rounds" (expandable).
  - The profile shows "View details" and the coaching note.
  - The print view has a Reworks column and a rework section.
  - The works table fits at 1440 px with the new column.
- **Tests:**
  - `apps/api/test/rework_tracking.test.js` (24; in the date run and the 60-day clock run): 400 on every route, the stored cause, counts (reassigned step, IST edges, Not recorded, skipped, reshoots), invariants for week, month and year × calendar × person, privacy, the coaching note, the CSV and no ranking.
  - `apps/web/src/__tests__/ReworkTracking.test.tsx` (13).
  - The print-view and no-ranking walks were extended.
  - Existing callers now send a cause.

One run on the final code (HEAD `7c7cfac`; working tree clean from start to end of the run; this entry is the only edit after it):
- shared build, typecheck and web build pass;
- web **857/857** (96 files);
- API **2290/2290** (145 files);
- date tests (`npm run test:dates`, 12 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **247/247** each;
- `reports_engine_shared`, `dashboard_v2`, `h1_review_hub_v2` and `rework_tracking` under `CLOCK_SHIFT_DAYS=60` (both TZ): **129/129** each.

## Approved monthly row edits, edit counts and edit history (2026-12-07)

Bug: the SM Manager could edit an approved row of an individual plan but not of a monthly plan. No edit-request, started-work, decision or report rule changed; no data migrated or removed.

- **Step 1 findings (line numbers as of `aaaa985`):**
  - The API was never the block. Grid save (202 `edit_requested`), `PATCH …/rows/:rowId` and `DELETE …/rows/:rowId` all store a request for a monthly row; there is no monthly-only check. `ROW_SUBMITTED_LOCKED` (`plan.service.js:761`) applies to submitted rows only. Review mode is not involved.
  - Main cause: `apps/web/src/pages/calendar/plan-grid/PlanGridRowPanel.tsx:272` stopped the save on any `validateRowSteps` error. Those are the new-row rules (`packages/shared/src/planRows.ts:921`, `PAST_DATE`), applied to every step, started and untouched ones included. Once any step deadline of an approved row had passed, nothing was sent. The server accepts the same edit (`planGrid.service.js:1019`).
  - The Plans tab showed no row actions for a monthly plan (`PlansTab.tsx:1477`, `:1551`, `:1613`), and an approved row's grid cells were read-only with no hint (`PlanGrid.tsx:283`). The Delete button was hidden once work had started, with no reason.
- **Fix (web):**
  - `approvedEditErrors` (`planRowSteps.ts`): an approved row's edit is checked only on what it changes.
  - Started steps are locked with "Started — can't change"; type and workflow lock once a step has started.
  - An approved row's grid cells open row details for the SM Manager.
  - Delete asks for a reason and sends a request; it is switched off with "Work has started — can't delete".
  - Monthly plans get the same row actions in the Plans tab as individual plans, with the same components (`planEdits.tsx`).
- **Edit counts:** one shared helper (`packages/shared/src/planEdits.ts`), read from the row history. Per row: `editsApproved`, `editsSentBack`, `editsWithdrawn`, `editPending`, `pending`, `deletesRequested`. Per plan: the same plus `rowsEdited`. Per calendar and month in the Plans tab header. Plan moves are listed, not counted. No ranking, no per-person figures.
- **Edit history:** "Edited N×" badge on a row (grid, phone card, Plans tab) and an "Edit history" section on the open plan, with filters by outcome and type. Read-only for admin, the heads, the leads, the SM Manager and the viewer.
- **API (read-only):** `GET /api/calendar-plans/edit-summary` and `GET /api/calendar-plans/:id/edit-history` (`planEditHistory.js`), 404 for team members, guard `calendar.view`. Rows carry `startedStages`, `deletable` and `editCounts`; the plan carries `editTotals`. Route guard snapshot regenerated (two routes added, nothing else).
- **Also in this change:** Plans tab column alignment; the open plan fits at 360 px (the header's calendar select shrinks); the date-dependent "This week" test in `ReportsOverviewPage.test.tsx` uses a period that holds today.
- **Tests:**
  - `apps/api/test/plan_approved_row_edits.test.js` (26; also in the date run): monthly and individual side by side (owner, deadline, publish date, type and workflow, started-step refusals, delete request, delete refused once started, 403 for approvers and admin, 404 for executives, counts against the history, every outcome).
  - `apps/web/src/pages/calendar/__tests__/ApprovedRowEdits.test.tsx` (40): the helper, the root-cause regression, locks, delete, badges, history, filters, the read-only roles.
  - That web file has a 15 s timeout. Its root-cause test takes about 0.45 s alone and ran past 5 s in the full run (first render of the grid with 96 other files in parallel); it waits on no request or timer.
- **Checked in the browser** on a local demo database (console email, scheduler off, dropped afterwards), at 1440 px and 360 px: no sideways overflow on the grid, row details, delete dialog, open plan, Edit history or row history.

One run on the final code (HEAD `ec55c64`; working tree clean from start to end of the run; this entry is the only edit after it):
- shared build, typecheck and web build pass;
- web **897/897** (97 files);
- API **2316/2316** (146 files);
- date tests (`npm run test:dates`, 13 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **273/273** each;
- `reports_engine_shared`, `dashboard_v2`, `h1_review_hub_v2` and `rework_tracking` under `CLOCK_SHIFT_DAYS=60` (both TZ): **129/129** each.

Earlier runs of the same gate, before the final commit: on `8510c59` the permission matrix flagged the two new routes (no standard guard) and the root-cause web test timed out; both fixed. On `24a885c` the route guard snapshot lacked the two routes (fixed), and five other API tests failed once (two `access_parity` default-poster checks, one each in `plan_row_workflows` and `workload_api`, one timeout in the new API test); they passed alone and in the final run, cause not found.

## Flaky tests: causes and fixes (2026-12-07)

Test-only: no application code changed. Line numbers of tests are as of `e323e32` (before the fix).

- **Baseline (`e323e32`, dev servers stopped):** API 3 full runs, all 2316/2316. Web 3 full runs: one failure in run 1 (`PlanReviewMode.test.tsx:140`), the other two clean.
- **Shared test database state (API).** Every API file uses one database (`marketing_portal_test`), one file at a time, and cleans up only its own people. A run that is stopped part-way never reaches its cleanup, so its people stay for the next run. The failures on `24a885c` came from a stopped run: the stray SM Manager was created at 11:58:42, before that run's API suite started at 12:04:41. Planting two stray eligible people (an SM Manager and a Video Editor) reproduced the same four failures, and a full run with them planted found two more files:
  - `access_parity.test.js:185` (both default-poster checks): the oracle used `findOne` with no sort (natural order); the resolver sorts by name (`src/lib/accessResolver.js:146`). Fix: the oracle uses the same order (name, then id).
  - `plan_row_workflows.test.js:156`: looked the auto-assigned Edit owner up among its own people. Fix: load whoever was assigned, check they can take Edit, sign in as them.
  - `workload_api.test.js:203`: same, with the recommended owner (`src/modules/assignment/service.js:55` considers every active person). Fix: the step is built for the recommended person, who must be eligible for Edit.
  - `review_hub.test.js:232`: expected the recommendation to be its own `recA`. Fix: whoever is recommended must be eligible and stay recommended; both fixtures must be in the pool.
  - `assignment_and_workload.test.js:472`: expected one of two names. Fix: the recommended person is eligible for Edit and is in the pool.
  - With the strays still planted, all five files pass (76/76).
- **Clean start.** `apps/api/test/helpers/globalSetup.js` (new, in `vitest.config.js`) runs once before any file: it removes every document from the local test database (collections and indexes stay) and puts the reference departments back. It refuses any database but `marketing_portal_test` on this machine. The departments matter: `plan_row_workflows` approves rows and failed on an empty database, because it had relied on departments another file seeded.
- **Unawaited updates (web).**
  - `ReviewHubLegacyLinks.test.tsx:110` asserted the URL in the same tick as the notice. The page sets the notice and the URL together (`ReviewHubPage.tsx:468`, `:471`), but the router (react-router 7) applies a location change in a transition, so it can land one render later. Fix: wait for the URL.
  - `PlanReviewMode.test.tsx:140` asserted the scroll straight after the panel appeared. The scroll runs in an effect after the rows render (`PlanReviewMode.tsx:226`). Fix: wait for the call.
  - Neither was reproduced on demand (8 runs of both files under CPU load passed); the cause is from the code.
- **Not explained:** the single 15 s timeout of `plan_approved_row_edits.test.js:243` in the run on `24a885c`. It did not reproduce with stray people, and the file takes about 6 s in every other run. Nothing was changed for it.

Three consecutive full runs on the final code (HEAD `a7da948`; working tree clean from start to end of each; this entry is the only edit after them), each:
- shared build, typecheck and web build pass;
- web **897/897** (97 files);
- API **2316/2316** (146 files);
- date tests (`npm run test:dates`, 13 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **273/273** each;
- `reports_engine_shared`, `dashboard_v2`, `h1_review_hub_v2` and `rework_tracking` under `CLOCK_SHIFT_DAYS=60` (both TZ): **129/129** each.

## Published page rework: posted and handed-over gallery (2026-12-14)

Access and Edit live link rules, the report engine, the publishing flow and the models are unchanged. No data migrated or removed. No new dependencies.

- **Step 1 findings (line numbers as of `6e99497`):**
  - `published/service.js:63` loaded every posted Post step and `:80` every matching piece with no limit. Month, workflow and search were filtered in JS (`:86-94`), then sorted and sliced (`:95-99`). Previews made 1–3 queries per item (`:116-117`, `previewFor` `:152-170`).
  - Membership was `publishedAt` or a Post step `postedAt`. Non-postable work has no Post step and never listed, although the engine counts it as completed.
  - Calendar `sm` also matched pieces with no calendar (`:77`). Local dev DB: 0 of 28 pieces have none. Production was not queried. The model defaults to `sm`.
  - Engine Completed rule: `completionOf`, `packages/shared/src/reports.ts:335`. On time: `statusBucketOf` `:385`.
  - Reused: the header and subtitle from `ReportsOverviewPage.tsx:23`, the drawer from `ReportWorkPanel.tsx:310`, the Dashboard skeleton (`DashboardPage.tsx:228`) and its react-query `keepPreviousData`, `ui-tabs`, `cal-dot`.
  - Indexes used: WorkItem `{contentPieceId, stageOrder}` and `{contentPieceId, stageKey}`, and ContentPiece `_id`. No new index.
- **API:**
  - `GET /api/published?tab=posted|handed_over&month=&calendar=&type=&q=&page=&limit=`. Posted = a live Post step that is Published, dated by `postedAt`, else `publishedAt`. Handed over = no live Post step and the last live step finished, dated by its `approvedAt`.
  - Two aggregations per request: the tab with a `$facet` (types, total, page), and the other tab's count. A worker adds the scope query and one query for their own steps on the page. The count is the same for 1 or 60 items, and a test checks it.
  - Items: `id, title, type, typeLabel, calendar, calendarName, date, plannedDate, onTime, liveUrl, platform, thumbnailUrl, canEditLiveLink, workId`. The response also carries `counts {posted, handedOver}`, `typeBreakdown` (all filters) and `types` (no type filter).
  - New `GET /api/published/:pieceId` for the side panel, allow-listed like the list route.
  - Shared helpers: `livePlatformOf` and `youtubeThumbnailUrl`.
  - Behaviour change: a piece with `publishedAt` whose Post step is not Published no longer lists as posted. Pieces with no calendar show as "No calendar" (`calendar=none`); Reports still counts them as SM.
- **Web:**
  - `PublishedPage.tsx`, `PublishedPanel.tsx` and `publishedKit.tsx`.
  - Grid cards are equal at every width (1440: all 312×552; 360: all 328×574). The grid holds no frames.
  - The thumbnail placeholder (type icon and name) always sits under a YouTube image, so a card is never blank.
  - `EmbedFrame` lost its scroll-lazy path and card size. It now loads only after "Load preview" in the panel.
- **Tests:**
  - `apps/api/test/published_page.test.js`: 41 tests, now also in `test:dates`.
  - `apps/web/src/pages/published/__tests__/PublishedPage.test.tsx`: 50 tests.
- **Checked in the browser** on a local demo database (console email, scheduler off, ports 8091/5199, dropped afterwards), at 1440 px and 360 px: no sideways overflow on the grid, list, panel or filter sheet. One fix came out of it: a long calendar name in the list view now truncates.

Gate on the final code (HEAD `b4f113f`; working tree clean from start to end; this entry is the only edit after it):
- shared build, typecheck and web build pass;
- API **2328/2328** (146 files);
- date tests (`npm run test:dates`, 14 files) under `TZ=UTC` and `TZ=Asia/Kolkata`: **314/314** each;
- `reports_engine_shared`, `dashboard_v2`, `h1_review_hub_v2` and `rework_tracking` under `CLOCK_SHIFT_DAYS=60` (both TZ): **129/129** each;
- web: the first run was **911/912**, and the second run on the same commit **912/912** (97 files).
  - The failure: `PlanGrid.test.tsx`, "simple view (the default)…", timed out at 5.4 s against the 5 s limit.
  - Alone it takes 0.88 s, and 0.70 s with its own file. Nothing it imports changed.
  - It is the first test of its file, so it pays for the first render of the plan grid, while 96 other files ran in parallel and the local dev servers were up.
  - Nothing was changed for it.

## Phase TG1: Telegram bot for workers (2026-12-14)

Workers (role key `executive`, the brief's "team_member") can link Telegram, get three notices, see `/mywork`, and Start, Submit, Start rework and Mark as posted from the chat. No new dependencies. Access rules, the review flow, delay-reason rules and the report engine are unchanged: every bot action goes through the existing services.

- **Step 1 findings (line numbers as of `42024f6`):**
  - User model `apps/api/src/modules/people/model.js` (fields added after `skills`).
  - Start, owner submit and posting: `transitionWorkItem`, `workItems/transition.service.js:42` (start `:97`, posting `:362`, delay reason `:381-384`). Link submit: `submitStepLinks`, `submissions/service.js:451`. Saved-draft submit: `submitForApproval`, `:246`. Rework: `assertReworkStarted`, `submissions/reviewDecision.js:88`.
  - `getAvailableActions`: `packages/shared/src/index.ts:2458` (keys `start`, `submit_for_approval`, `mark_as_posted`, …).
  - My Work: `getMyWork`, `workItems/service.js:647`.
  - Notices: `stage_unlocked` (`transition.service.js:695`, `contentPiece.service.js:553`, `plan.service.js:1377`), `stage_assigned` (`contentPiece.service.js:441`, `:621`, `planGrid.service.js:685`), `revision_requested` (`transition.service.js:430`, `submissions/service.js:977`, `media/service.js:983`), `submission_approved` (`reviewDecision.js:304`). Owner changes: `afterOwnerChange`, `workItems/pause.service.js:414`. Role and status: `changePersonAccess`, `accessConfig/personAccess.service.js`.
  - **Not as briefed:** no BullMQ or Redis in the API (`lib/queue.js` is a stub); workspaces are locked (`WORKSPACES_LOCKED = true`), so nothing is saved in a workspace and workers submit links; Post steps belong only to SM Managers (`eligibleStepsFor`), so no worker owns one under the owner rule; late submits need a delay reason; a sent-back step needs Start rework before resubmitting; no CSRF middleware (the webhook just has no `authenticate`).
- **Decisions (agreed with the user):** while workspaces are locked, Submit asks for the Drive link in the chat (Shoot, Edit and Design may reply "none"; Design may send several). When unlocked, Submit sends the saved draft ("Nothing saved yet" when empty). A late submit or post asks for the delay reason in the chat (category buttons, then a note). Without Redis, the "telegram" queue is in-process: 3 tries with exponential backoff, logged, never failing the action.
- **API:**
  - `services/telegram/`: `telegramClient.js` (native fetch; off unless `TELEGRAM_ENABLED=true` with a token; the token is cleaned out of every error; never calls the network in tests), `telegramLink.js`, `telegramUpdateHandler.js`, `telegramSteps.js`, `telegramNotify.js`, `telegramQueue.js`, `telegramPolling.js`.
  - Routes (`modules/telegram/`): `POST /api/webhooks/telegram` (secret header, constant-time, else 401; 200 at once, then handled; repeated update ids handled once), `GET|DELETE /api/me/telegram`, `POST /api/me/telegram/link-code` (workers only, 403 otherwise; 503 when the bot is not set up). All allow-listed in `test/fixtures/unguarded_routes.js`.
  - User fields (all `select: false`): `telegramChatId` (unique, sparse), `telegramLinkCode` (SHA-256 of the code), `telegramLinkExpiresAt`, `telegramPending`.
  - Link cleared by `changePersonAccess` on suspension or a role other than worker (in the same transaction).
  - Notices hook into `createNotification` (types above) and `afterOwnerChange` (new owner gets "ready"). Each job re-reads the person and step before sending; the same notice for the same step and person is sent once a minute. No reminders or timers.
  - Messages never show elapsed time, day counts, ratings, ranks, other people's work, review notes or contact details. Local dev: Telegram refuses URL buttons to localhost, so the Open link is sent as text.
  - `scripts/telegram-set-webhook.js`: dry run by default (prints getWebhookInfo), `--confirm` sets the webhook.
- **Web:** `pages/team/TelegramConnectRow.tsx` on your own profile's Overview tab (workers only): Connect Telegram (opens the one-time link in a new tab, with a fallback link) or Connected ✓ with Disconnect. The state is read again when the tab regains focus.
- **Tests:** `apps/api/test/telegram_bot.test.js` (20), `apps/api/test/telegram_set_webhook.test.js` (4), `apps/web/src/pages/team/__tests__/TelegramConnectRow.test.tsx` (6). `vitest.config.js` forces the bot off, no token and webhook mode for every test, whatever `apps/api/.env` says.

### Settings (`apps/api/.env`; names in `.env.example`)

`TELEGRAM_ENABLED` (`true` to turn on), `HACA_TELEGRAM_BOT_TOKEN`, `HACA_TELEGRAM_BOT_USERNAME` (without @), `TELEGRAM_MODE` (`polling` or `webhook`), `TELEGRAM_WEBHOOK_SECRET` (16+ characters of A-Z, a-z, 0-9, _ or -), `WEB_URL` (portal address for Open buttons; defaults to `FRONTEND_URL`).

### Setup

1. **BotFather:** `/newbot`, pick a name and a username; copy the token into `HACA_TELEGRAM_BOT_TOKEN` and the username into `HACA_TELEGRAM_BOT_USERNAME`. Optional `/setcommands`: `mywork - your steps`, `cancel - stop the current question`.
2. **Local dev (polling):** `TELEGRAM_ENABLED=true`, `TELEGRAM_MODE=polling`. The API removes the bot's webhook on start and polls. **Use a separate dev bot:** polling removes the webhook of whatever bot the token belongs to, so a shared token would stop production.
3. **Production (webhook):** set the variables on the host with `TELEGRAM_MODE=webhook`, deploy, then run `node scripts/telegram-set-webhook.js --url https://<api-host>` (dry run), check, and run again with `--confirm`.
4. Workers open their profile, press **Connect Telegram**, then **Start** in Telegram within 10 minutes.

### Polling fix (`af18d5a`)

Polling started last in `startServer`, so a later boot step that failed (retried every 3 s) left the bot silent, and a disabled bot logged nothing. Now `startTelegramForBoot` runs right after the database connects and logs `telegram polling started bot=@<name>` or `telegram polling off reason=<…>` (never in tests, never the token). One poller per process; shutdown aborts the open `getUpdates`; a 409 is logged as another poller on the same token. Tests: `apps/api/test/telegram_polling.test.js` (5).

### Gate

- On `9a83e09`: one failure, `phase9_reset_seed` timed out at 15 s (it spawns the reset script; it passed alone, 9/9 in about 8 s, and ran while a manual reset was running on the same machine). Everything else passed.
- On `af18d5a` (working tree clean from start to end; this entry is the only edit after it): shared build, typecheck and web build pass; API **2357/2357** (149 files); web **918/918** (98 files); date tests under `TZ=UTC` and `TZ=Asia/Kolkata` **314/314** each; clock-shift tests (both TZ) **129/129** each. Total API + web: **3275**. `@mmp/shared` has no tests.

### getMe check before polling

Before polling, the API calls `getMe` (up to 3 tries, 5 s apart, not delaying boot) and logs the real username: `telegram polling started bot=@<getMe.username>`. If that username is not `HACA_TELEGRAM_BOT_USERNAME` (case-insensitive, `@` optional), or `getMe` fails 3 times, it logs a warning and does not poll. Shutdown during `getMe` starts nothing. Error text is also cleaned of anything shaped like a bot token, not only the configured one. `telegram_polling.test.js`: 8 tests.

### Env rename and the Telegram row after Disconnect

- **Root cause of "polling never starts":** a `TELEGRAM_BOT_TOKEN` set in the Windows user environment (another bot). dotenv never overrides an existing variable, so the API used that token instead of the one in `apps/api/.env`. The bot settings are now `HACA_TELEGRAM_BOT_TOKEN` and `HACA_TELEGRAM_BOT_USERNAME` (config, client, polling, webhook script, tests, `.env.example`, this file). `TELEGRAM_ENABLED`, `TELEGRAM_MODE`, `TELEGRAM_WEBHOOK_SECRET` and `WEB_URL` keep their names.
- **Root cause of "no Connect button after Disconnect":** `apps/api/.env` already used the `HACA_` names while the code still read the old ones, so the username was empty and `GET /api/me/telegram` answered `available: false`. `TelegramConnectRow.tsx:42` hid the row when not available and not connected, which is exactly the state after Disconnect. Unlink itself was complete (`$unset` of the chat id, link code, expiry and pending question).
- **Fix:** the rename; the row is always shown to a worker (Connect, Connected ✓, or "Telegram isn't set up yet. Ask an admin."), and shows Connect at once after Disconnect before the reload confirms it.
- **Tests:** `telegram_bot.test.js` 2c (unlink clears every field; the same chat links again to the same worker and then to another worker) and 2d (the unique sparse index is in place and does not block it); `TelegramConnectRow.test.tsx`: connect → disconnect → Connect → a new link, and the "not set up" state.

## TG-REMOVE: Telegram feature removed (2026-12-15)

The Telegram bot (Phase TG1 and its follow-ups above) is no longer wanted. It was never pushed or deployed. The entries above stay as history; nothing they describe is in the code any more.

- **Method:** `git revert --no-commit` of the five Telegram-only commits (`0e03883`, `989d08c`, `356044a`, `af18d5a`, `9a83e09`), keeping this file's history, in one commit. Apart from this file and the cleanup script, the tree is identical to `42024f6`, the last commit before Telegram.
- **Removed:** the client, link, queue, polling, notice and update-handler services, the webhook and `/api/me/telegram` routes, the webhook script, the four user fields and two indexes, the profile row, the settings (`TELEGRAM_*`, `HACA_TELEGRAM_*`, and `WEB_URL`, which only the bot used), and their tests.
- **Shared code:** `server.js`, `notifications/service.js`, `pause.service.js`, `personAccess.service.js`, `people/model.js`, `config/env.js` and `WorkerProfilePage.tsx` are back to their earlier versions. Nothing else needed the Telegram additions.
- **Stored data:** `apps/api/scripts/remove-telegram-fields.js` unsets the four fields on all users and drops the two indexes. Dry run by default, `--confirm` to apply; it refuses `NODE_ENV=production` and any host that is not local. Dry run on the local `marketing_portal`: 15 users, 0 with Telegram fields, 2 indexes to drop (`telegramChatId_1`, `telegramLinkCode_1`).
- **Checked:** the API boots with no Telegram log line and `POST /api/webhooks/telegram` answers 404. `rg -i telegram apps packages` finds only the cleanup script.
- **Gate:** typecheck 0 errors, web build clean, API 2328/2328 (146 files), web 912/912 (97 files), total 3240. Date tests 314/314 and clock-shift tests 129/129, each in UTC and IST. Compared with `0e03883`, the only tests gone are the Telegram ones: 34 API, 7 web.

## SC1: OK shot codes, shoot done time and submit confirmations (2026-12-15)

### Shoot details

- **What:** a Shoot submission records `okShotCodes` (optional, trimmed, up to 2000 characters) and `shootDoneAt` (defaults to the submit time) on its version, so each round keeps its own. The fields are in the submit dialog, after Start.
- **Rules:** the time can't be in the future or before the step started (compared by the minute). The API checks both (`INVALID_SHOOT_DONE_AT`) and refuses the fields on any other step (`SHOOT_FIELDS_ONLY`).
- **Shown read-only:** Review Studio, "From earlier steps" on Work Detail, the Edit workspace and the earlier outputs viewer. Access rules are unchanged: people not on the piece get a 404.
- **Display only:** no deadline, lateness, work-time or report code reads `shootDoneAt`; a test lists the API files allowed to mention it.
- **Code:** `packages/shared/src/index.ts`, `apps/api/src/modules/submissions/shootDetails.js`, `apps/web/src/components/ShootDetails.tsx`.

### Submit confirmation

- **What:** every step submission asks "Submit <Step> for <Topic>?" first, through one component, `apps/web/src/components/SubmitConfirm.tsx`. With no link it warns and offers Add link / Proceed without link; a Shoot with no codes is warned too (Proceed anyway). It sends once, and the buttons are disabled while sending.
- **Unchanged:** Script and Content still need a link, and Post still needs its live link, so those steps have no "Proceed without link". A workspace with a file, clip or document attached gets no link warning.
- **Schemas:** the `submit-link` and `submit-clips` bodies now refuse unknown fields. `POST /api/work/:id/submit` still ignores them, because older callers send `deliverableType`.

### SC1.1: draft of the Shoot details

- **What:** the codes and an edited shoot done time are kept in `localStorage` under `haca:shootDraft:<stepId>`: saved 400 ms after the last change and at once when the form closes, restored when it reopens, removed after a successful submit. A failed submit keeps them. Nothing is sent to the server before submit.
- **Storage errors:** every access is in a try/catch; without storage the form works with no draft.
- **Also in the Shoot workspace (locked):** it uses the same draft. A failed submit there showed "Footage submitted for review!"; it no longer does, and keeps the draft.
- **Tests:** 8 more in `SubmitConfirm.test.tsx` (32 in all).
- **Gate:** typecheck 0 errors, web build clean, API 2336/2336, web 944/944, total 3280. Date tests 314/314 and clock-shift tests 129/129, each in UTC and IST.

### Known limits

- A draft stays in the browser where it was typed, also when the step is submitted from another one.
- On a 360px phone the Shoot note leaves little room for the review area in Review Studio.

### Tests and gate

- **New:** `apps/api/test/shoot_details.test.js` (8), `apps/web/src/components/__tests__/SubmitConfirm.test.tsx` (24).
- **Changed, only to press the new confirm button:** `DelayReason`, `NoLinkSteps`, `ReviewDecisionFlows`, `Workspaces`, `Phase5dPostCaption`.
- **Gate:** typecheck 0 errors, web build clean, API 2336/2336 (147 files), web 936/936 (98 files), total 3272. Date tests 314/314 and clock-shift tests 129/129, each in UTC and IST. This entry is the only edit after the gate.

## Email: sender check and Resend error log (2026-12-17)

- **`EMAIL_FROM` is checked at startup:** with `EMAIL_DRIVER=resend` or `smtp` it must be `Name <address@domain>` or `address@domain`, otherwise the API exits with a message that does not print the value. The console driver skips the check.
- **Resend errors are logged:** status code, name and message only, with the API key and any email address masked in the message. The thrown error uses the same masked message.
- **`apps/api/.env.example`:** placeholders only, with the sender `no-reply@space.harisandcoacademy.com`.
- **Before a deploy:** check `EMAIL_FROM` in the host dashboard, for the API and the worker. A malformed value, or quotes around the whole value, now stops the start.
- **Tests:** 11 more in `apps/api/test/email_smtp.test.js` (61 in all).
- **Gate:** typecheck 0 errors, web build clean, API 2346/2347, web 944/944, total 3290/3291. Date tests 314/314 and clock-shift tests 129/129, each in UTC and IST. This entry is the only edit after the gate.
- **The one failure:** the delete test in `storage_access.test.js` timed out in the gate run, probably because the computer slept (it recorded 1 h 48 min). Rerun on its own, unchanged, the file passed 6/6. The full API suite was not run again.

### Known limits

- The Bunny trial expired, pending plan upgrade. Real Bunny storage cannot be checked until then. The automated tests use a local mock Bunny server, so they do not depend on the plan.
- No real email has been sent from the new sender yet.

## Phase RB — Rebrand to HACA Team-Space (2026-12-18)

- **One source:** `BRAND` in `packages/shared/src/brand.ts` (name, full name, tagline, logo, compact logo, alt text). Web and API read the name from it.
- **Logo:** `<BrandLogo>` (`apps/web/src/components/brand/BrandLogo.tsx`), variants `full` (with "Marketing OS"), `compact` (one line) and `mark` (square H), sizes sm, md, lg, and `invert` for dark surfaces. Header: compact from 640px, the mark below, inside a 44px link. Sign-in and Set password: compact, md (22px), aligned with the page content. Emails: the full logo.
- **Images:** `public/brand/haca-teamspace-logo.png` and `haca-teamspace-compact.png`, trimmed with transparent backgrounds from the logo PNG supplied in Downloads. New `favicon.svg` (black rounded square, white H) and `site.webmanifest`. Removed the old FORGE files: `favicon.png`, `favicon-32x32.png`, `haca-icon.png`, `haca-forge-logo.png`, `haca-forge-logo-white.png`.
- **Tab titles:** `usePageTitle` sets "<Page> · HACA Team-Space": once in `Layout` from the current page name, and on Sign in, Request access, Reset password, Set password and Access restricted.
- **Emails:** every subject starts with "[HACA Team-Space]"; the header logo is `EMAIL_LOGO_URL`, otherwise `FRONTEND_URL` + `/brand/haca-teamspace-logo.png`; footer and plain text use the new name. Overdue notifications and the Excel export creator use `BRAND.name`.
- **Docs:** old names replaced in README and docs; history lines reworded so they stay true. The one historical mention is in `docs/CONTEXT.md` (History, item 9).
- **Not changed (category F):** the `admin@hacaforge.com` login, cookies, storage keys, JWT settings, queues, socket events, database names, the Bunny storage zone and CDN host, `haca-forge.pages.dev`, the repo and folder name, `@mmp/*` and the root package name.
- **Not built (not in the app):** a 404 page (unknown URLs redirect to `/`), a splash screen, SMS text (codes go by email), PNG favicons and an apple-touch icon.
- **Tests (6 new):** `brand_guard.test.js` (1), `BrandLogo.test.tsx` (3: full, mark, invert), `LayoutBrand.test.tsx` (1), and 1 in `email_smtp.test.js` (OTP and other subjects carry the name, never the old one). Existing email tests and snapshots were updated to read the name from `BRAND`.
- **Gate:** typecheck 0 errors, web build clean. Baseline: API 147 files / 2347 tests, web 98 / 944, total 245 / 3291, no skips. Now: API 148 / 2349, web 100 / 948, total 248 / 3297, no skips, no failures. Date tests 314/314 and clock-shift tests 129/129, each in UTC and IST, same files as the baseline.
- **Branch:** `rb-rebrand`, not merged.

## Phase PWA — Install App (2026-12-22)

- **What it does:** the portal can be installed as an app that opens full-screen (no browser bar). The profile menu (all roles) has one item: "Install on Desktop" (MonitorDown icon) on laptops and desktops, "Add to Home Screen" (Smartphone icon) on phones and tablets. Chrome and Edge show their own install dialog; on iPhone and iPad a small dialog gives the two Safari steps (other iOS browsers: "Open this page in Safari to install."). The item is hidden once installed and where the browser cannot install (desktop Firefox). No banners or automatic pop-ups.
- **Hook:** `apps/web/src/hooks/useInstallApp.ts` keeps `beforeinstallprompt` (captured in `main.tsx` before React renders, because it fires once and early) and gives `canInstall`, `isInstalled` (`display-mode: standalone` or `navigator.standalone`, plus `appinstalled`), `platform` and `promptInstall()`. Dialog: `components/InstallAppDialog.tsx`.
- **Service worker:** `apps/web/public/sw.js`, hand-written, no dependencies. It caches nothing: install takes over at once, activate deletes any old cache, fetch never calls `respondWith` and returns first for other origins (the API host, the live socket, direct uploads) and for `/api`, `/socket.io`, `/auth` and `/uploads`. So a new deploy loads on the next open. Registered in `main.tsx` only in production builds, after the page `load` event. No offline mode, no push, no background sync.
- **Hosting:** new `apps/web/public/_headers` with one rule, `/sw.js  Cache-Control: no-cache`. The Pages Function that forwards `/api` is unchanged; there is no `_redirects`.
- **Manifest and head:** `site.webmanifest` gains `"id": "/"` and `"scope": "/"`; `index.html` gains `mobile-web-app-capable`, `apple-mobile-web-app-capable` and `apple-mobile-web-app-status-bar-style` (default). Icons: `favicon.svg` only until the PNG icons are added (see Known limits).
- **Installed-app layout:** the header already pads for the notch. Added bottom padding for the iPhone home bar on the review decision bar, the shoot submit bar and the plan-review sheet; the chat page height also subtracts the top inset. The two print pages (`/reports/print`, `/team/:id/report`), which have no app header, got a screen-only Back button (hidden when printing; goes to Reports or the person's profile when the page was opened in a new tab). `lib/fileUrls.ts`: the tab opened for a refreshed file link gets `opener = null`.
- **Checked in a browser** (production build, local demo API and database, headless Chrome): Chrome's installability check reports no errors; the service worker is active at `/`; no caches exist; Socket.io connects (101) to the API host; no sideways scroll at 360, 390, 768, 1024, 1280 and 1440 px, in a tab and as the installed app (with iPhone-sized insets); the menu label follows the platform (iPhone, iPad and Android: "Add to Home Screen"; computers: "Install on Desktop") and the item is hidden in the app.
- **Known limits:** `icon-192.png`, `icon-512.png`, `icon-512-maskable.png` and `apple-touch-icon.png` are not in `apps/web/public/` yet (VERIFY). Until they are, the manifest lists only `favicon.svg`, so some Android launchers and iOS show a plain or screenshot icon. Real-device checks (Android, iPhone, Edge desktop) and Lighthouse are still to do after deploy.
- **Tests (8 new, 3 files):** `hooks/__tests__/useInstallApp.test.ts` (4: stores the event and `promptInstall()` calls `prompt()`; installed app; iPhone opens the instructions; desktop Firefox cannot install), `components/__tests__/LayoutInstall.test.tsx` (3: label on desktop and phone with the iPhone steps; iPad that reports as a Mac, at 1024 px, gets "Add to Home Screen" and the steps; hidden when installed), `lib/__tests__/serviceWorker.test.ts` (1: no caching, no `respondWith`, `/api` and `/socket.io` skipped, `_headers` rule).
- **Gate:** typecheck 0 errors, web build clean (only the large-chunk warning that was already there). Baseline: API 148 files / 2349 tests, web 100 / 948. Now: API 148 / 2349, web 103 / 955. No skips, no failures.
- **Branch:** `pwa-install`, merged into `develop` (not pushed).

### Known issues → next phase

- **iPhone installed app scrolls 34 px:** in app mode on iPhone every page can scroll by the home-bar height (34 px). Cause: the `body` safe-area bottom padding (`padding-bottom: env(safe-area-inset-bottom)` in `index.css`) is added on top of the app shell, which is already one full screen tall (`min-h-screen`, 100dvh). Not changed in this phase.


## Phase PERF — Speed & Mobile Polish (2026-12-22)

Measured first on a local copy (13 users, 1,464 steps, `marketing_portal_perf`), then changed in two commits on `perf-mobile`. Responses, access rules (RBAC, 404/403, read-only redaction) and the timing rules are unchanged; snapshot tests compare the old and new code on seeded data.

### Batch A — API (`perf(api): batch queries, paginate tracker, trim payloads`)

- **My Work:** the earlier-step checks and the previous-step owners are read in one query each (`$in`, lean) instead of one per step; the unlock writes go together in one `bulkWrite`. Same JSON for every role (snapshot test).
- **Tracker `GET /api/work`:** optional `page`/`limit` (default 50, max 200) with a field projection; the reply is `{ data, meta: { page, limit, total, hasMore, counts } }`, where `counts` (all, overdue, done late, blocked) cover every matching step. Without `page`/`limit` the reply is the same as before.
- **Chat channels:** unread and member counts by aggregation, one DM lookup. `GET /api/chat/channels` no longer writes: Team Chat membership is updated when a person is approved, created, or their role or status changes. `apps/api/scripts/sync-team-chat.js` fixes an existing database (dry run by default, `--confirm` to apply).
- **Calendar:** steps carry only the fields the Calendar page uses (1,313 kB → 570 kB on the lab data).
- **Dashboard:** the open-steps filter uses `$in` instead of `$nin` (same result). New indexes declared: `workitems { updatedAt: 1 }` and `contentpieces { "pendingEdit.status": 1 }`. `apps/api/scripts/sync-indexes.js` prints the plan (create / conflict / undeclared, never drops) and creates only with `--confirm`.
- **Work Detail and Team:** the activity endpoint checks access with a light read; the team directory reads every member's open steps in one query.
- **Lab timings (p50/p95 ms, queries):** SM My Work 1393/1820, 1000 queries → 192/236, 23 queries; editor My Work 348/475 → 118/163 (331 → 32 queries); Tracker first page 453/535, 2,321 kB → 133/200, 35.6 kB; chat channels 20/34 → 9/14 (23 → 8 queries); step activity 19/21 → 3/4; team (admin) 67/80 → 53/62 (36 → 13 queries). Dashboard and step detail are unchanged within noise.

### Batch B — Web (`perf(web): cache, live updates, lighter first load, mobile fixes`)

- **Cache:** My Work, Tracker, Team, Review Hub, Work Detail and Calendar use React Query (30 s fresh), so a return visit shows the list at once. The header's chat list is read once (60 s) instead of on every route change, and refreshes on chat socket events. Review Hub counts: 30 s fresh, the 60 s poll stays, no refetch on window focus. `/auth/me` keeps the same user object when nothing changed. App query defaults moved to `lib/queryClient.ts`.
- **Live updates:** a successful write that changes steps or pieces sends `work:changed { workItemIds, pieceIds }` (ids only) to the step owners on those pieces and to the roles that see all work (admin, heads, leads, SM Manager, Viewer) within their calendar scope, never to a worker (executive) with no step on the piece and never to suspended people. Server: `lib/workChangeTracking.js` (schema hooks on WorkItem and ContentPiece, per request) and `lib/workEvents.js` (middleware, recipients, emit). The client refreshes only the matching lists and the named step pages. Reads (including My Work's unlock writes) and refused writes send nothing.
- **Tracker:** 50 rows and "Load more"; filter counts from the server totals. Phone profile (390 px, 4× CPU, Fast 3G), admin: long tasks 10 → 9, total 11,540 ms → 881 ms, longest 8,431 ms → 164 ms, 29,870 → 1,341 DOM nodes, settled in 17.2 s → 6.0 s.
- **First load:** sign-in, Set password and Access restricted load on demand; socket.io-client loads after first paint. First-load JS 168.2 → 148.5 kB gzip (582.9 → 516.7 kB raw). `"sideEffects": false` on `packages/shared` was measured and not kept: the package is one bundled file, so the gain is 0 kB, and it would be a risk if top-level code is added later. The only top-level code today is `HEADER_TO_COLUMN.set(...)` (plan-grid header names), used inside the same module.
- **Mobile:** the installed app no longer scrolls 34 px (`.shell-min-h` = screen height minus the bottom inset, used by the app shell and the sign-in pages). Touch targets raised to 44 px on touch screens only (`[@media(pointer:coarse)]`): Published titles, Work Detail step links, SM My Work Drive links, Live status chips, Workload "Change limit", Plan grid toolbar and review Cancel, Reports prev/next (`shrink-0`). Desktop looks the same. Touch check at 390 px on those screens: 35 controls under 44 px → 0. New avatar uploads are cropped to 256×256 (was 512). The glass blur is unchanged.
- **Workflow check (lab):** plan approval → the writer's open My Work shows the new step in 0.8 s, and a submit → the reviewer's open Review Hub in 0.5 s, both without a reload (before: only after a reload). 50 calls, 0 errors.

### Tests and gate

- **New tests:** API 7 files (My Work batched vs old for every role, paged Tracker, chat channels, calendar fields, team and activity, indexes, `work:changed` recipients and emits); web 2 files (live updates and caching; Tracker pages, window focus, shell height, avatar size). Updated: `chat_system`, `ReviewHubBadge` (no refetch on focus), `ChatSuite` (clears the shared query cache), `ReviewHubLegacyLinks` (waits for the tabs).
- **Gate on `perf-mobile`:** shared build, typecheck 0 errors, web build clean (only the large-chunk warning that was already there). Baseline (develop `1c161e6`): API 148 files / 2349 tests, web 103 / 955. Batch A: API 154 / 2377. Batch B: API 155 / 2381, web 105 / 965. Batch C: API 155 / 2381, web 107 / 977. No skips, no failures.

### Batch C — Web (`perf(web): lighter loader, deferred chat members, immutable asset cache`)

- **Why:** on the phone profile the Tracker's settle time broke down as JS 1.6 s (about 1.2 s of it the loading animation, redrawn every frame), rendering 1.15 s, API wait 1.1 s (round trips that wait on each other; server time ≤ 262 ms), static network 1.1 s.
- **MatrixLoader:** at most 24 frames a second (time-based skip; the clock follows real time, so a cycle still takes 3.1 s). The colour ramp and glow sprites are built once per page. The resting dots (level 0) are drawn once to an offscreen layer per canvas size and pixel ratio; a frame draws only the glow and the lit dots. The canvas has a fixed CSS size (`size / 0.5` px, from the prop); a `size` change rebuilds the layer once, and a pixel-ratio change (another screen, zoom, rotation) rebuilds it once on `resize`. The loop stops when the tab is hidden, when the loader is off screen, and on unmount. Reduced motion still draws one still frame.
- **Looks the same:** old and new loader compared pixel by pixel in headless Chrome over one full cycle (75 frames) at pixel ratio 1 and 2: at most 9 of 36,864 pixels differ (0.02 %), each a single anti-aliased edge pixel (largest difference 48/255).
- **Loader cost (loader alone, 4× CPU, 5 s, 3 rounds):** JS in animation frames 2,301 ms → 488 ms (−79 %). Headless Chrome runs frames at about 130 a second, so the old loader drew more often than on a 60 Hz phone; the saving on a phone is smaller but of the same kind.
- **Team Chat faces in the header:** the members list loads on `requestIdleCallback` (`{ timeout: 2000 }`; `setTimeout` 1.5 s where it is missing) or as soon as the user reaches for a chat link (hover, focus, touch) or opens a `/chat` page, not straight after the channel list. Unread counts are unchanged.
- **`_headers`:** added `/assets/*  Cache-Control: public, max-age=31536000, immutable` (every file Vite writes there has a content hash; there is no `public/assets`). `/sw.js` stays `no-cache`; no rule for `/`, `index.html`, the manifest or the icons. Today Cloudflare Pages sends `public, max-age=0, must-revalidate` (with an ETag) for `/assets/*`, so every visit revalidates each file. No wrangler is installed, so the new header is VERIFY after deploy. `vite preview` ignores `_headers`, so the lab numbers below do not include it.
- **Socket token:** unchanged.
- **Tracker, phone profile, 3 interleaved runs each (median):** settle 6.44 s → 6.33 s, JS 2.00 → 1.56 s, rendering 1.48 → 1.29 s, API wait 0.91 → 0.79 s. The loader function's own time fell in every run (900–960 ms → 390–575 ms). Settle time did not move beyond noise: the same build varies by about ±1 s between runs on the lab machine, and the socket token (unchanged, after first paint) is the last request of the window in both builds.
- **Tests:** `components/__tests__/MatrixLoaderPerf.test.tsx` (6: 24 fps on 60 Hz and 120 Hz, stops when hidden and restarts, stops on unmount, one rebuild per size or pixel-ratio change and none otherwise, a frame draws only lit dots over the layer, reduced motion), `__tests__/PerfChatMembersDeferred.test.tsx` (3: no members request until idle with a 2 s timeout; chat link intent loads at once; timer fallback), `lib/__tests__/serviceWorker.test.ts` (+3 for `_headers`).

### Production check

Read-only timings for `/api/auth/me`, `/api/my-work`, `/api/dashboard/v2`, `/api/chat/channels` and `/api/review-hub/v2/counts` (10 samples each, with the socket transport), and the sign-out check: still to do, waiting for the test leadership account.

### Hosting recommendations (not changed here)

- **Database:** keep MongoDB Atlas in the same region as the API, M10 or higher (VERIFY the current region and tier).
- **API region:** `render.yaml` says `region: oregon`. If Atlas and most users are in Asia, move the API next to Atlas (for example Singapore) (VERIFY).
- **API plan:** `starter`; move to Standard if CPU stays high under normal use (VERIFY in the Render metrics).
- **Redis:** the code has not used Redis or BullMQ since `9d0cbb4`. Cancel any Redis add-on that is still billed (VERIFY).
- **To run on production by the owner:** `node apps/api/scripts/sync-indexes.js` (prints the plan), then with `--confirm`; `node apps/api/scripts/sync-team-chat.js` (dry run), then with `--confirm`. Both are safe to run again.

### Docs note

The brief said `CONTEXT.md` and `WORKSPACES.md` list BullMQ/Redis; they do not. The stale mention is in `README.md` (project tree "MongoDB & Redis containers" and the Docker steps). Docs fix only, not done in this phase.

### VERIFY

- Atlas region and tier; Render region and CPU; any Redis billing.
- Production timings and socket transport (see Production check).
- Run the two scripts above on production (owner).
- Live updates with several API instances need a shared Socket.IO adapter (not installed); today there is one instance.

## Phase BI — Brand icons (Tile H) (2026-12-26)

- **The mark:** Tile H (seven white rounded tiles forming an H on a black rounded square). The asset pack was copied into `apps/web/public/` byte for byte (sha256 checked); no image was edited, resized or regenerated. Files and where each is used: `docs/UI.md` §5.1.
- **Files checked from their headers:** `favicon.ico` 16/32/48 (PNG frames); `favicon-16.png`, `favicon-32.png`; `apple-touch-icon.png` 180×180 opaque; `icon-192.png`, `icon-512.png` with transparent corners; `icon-512-maskable.png` 512×512 full bleed, the tiles 32.3% from the centre (inside the 40% safe zone); lockups 1203×128 (6.6 / 12.0 kB), logos 1035×128 (6.0 / 11.3 kB); `favicon.svg` = `brand/mark.svg`.
- **One source:** `BRAND` in `packages/shared/src/brand.ts` gains `mark`, `markInverted`, `lockup`, `lockupWhite`, `logoWhite` and `lockupAspect`; `logo` keeps its path (now the wordmark-only file); `logoCompact` removed.
- **`<BrandLogo>`:** `full` = the lockup (sm 24 / md 32 / lg 48 px tall, width and height set so the box is reserved), `mark` = `mark.svg`, square, name for screen readers. `invert` uses `lockupWhite` / `markInverted`; the CSS `invert` filter and the `compact` variant are gone.
- **Where:** header: the mark below 640px, the lockup (226×24) from 640px; mobile menu, sign-in / forgot / reset and Set password: the lockup. Report print views: `BRAND.lockup` at 40px with the brand alt text (was `/haca-logo.png`, alt "HACA"). No 404 page or splash screen exists (unknown URLs redirect to `/`), so none changed.
- **`index.html`:** exactly six links: `favicon.ico` (48x48), `favicon.svg`, `favicon-32.png`, `favicon-16.png`, `apple-touch-icon.png`, `site.webmanifest`, each with `?v=2`. Title, description, viewport and PWA meta unchanged. `site.webmanifest`: the pack's file with `?v=2` on the four icon `src`s, nothing else changed.
- **Emails:** the header logo is `EMAIL_LOGO_URL` when set, otherwise `FRONTEND_URL` + `/brand/haca-teamspace-lockup.png`, 32px tall (was the logo at 28px). `docs/EMAIL.md` says to leave `EMAIL_LOGO_URL` empty or point it at the lockup.
- **Removed (nothing referenced them):** `haca-icon-original.png`, `haca-logo-original.png`, `haca-logo-white.png`, `haca-logo.png`, `brand/haca-teamspace-compact.png`.
- **Not changed:** business logic, routes, RBAC, auth, `sw.js`, `_headers` (icons and the manifest stay revalidated; only `/assets/*` is immutable), the perf work, glass tokens and role colours.
- **Checked in a browser** (production build, local demo API and throwaway database `marketing_portal_bidemo`, console email, no scheduler; database dropped afterwards; headless Chrome): installability errors none; manifest read with 0 errors; every icon URL 200 with the right type; header at 360 and 639px shows the 24px mark, at 640 and 1280px the 226×24 lockup; no sideways scroll at 360, 639, 640, 1280; no layout shift from the logo (the only shifts on the dashboard come from its sections loading); the image is the file itself, with no CSS filter. Sign-in: lockup 301×32 (278×32 at 360px). Print view: lockup 376×40.
- **Tests (+15 web, +1 API):** new `__tests__/BrandIcons.test.ts` (10: exact `<head>` links and nothing else, each file exists with `?v=2`, meta kept, manifest valid with 192/512 any and 512 maskable, every `src` exists and its sizes match the PNG header, favicon and Apple sizes, ICO 16/32/48, every `BRAND` path exists and `lockupAspect` matches, the removed files stay gone and no code names them); `BrandLogo.test.tsx` 3 → 7 (lockup, sizes, mark, invert files and no filter); `LayoutBrand` (lockup from 640px with reserved size, `mark.svg` below); `ReportPrintView` (lockup and alt); `email_smtp` +1 (lockup URL, 32px, `EMAIL_LOGO_URL` wins); 12 email snapshots updated (only the logo line). Mutation check: an extra icon link and a wrong manifest size each fail the new tests.
- **Gate:** typecheck 0 errors, web build clean (only the large-chunk warning that was already there). Baseline (develop `71673c8`): API 155 files / 2381 tests, web 107 / 977. Now: API 155 / 2382, web 108 / 991. No skips, no failures.
- **VERIFY after deploy:** the tab icon at 16/32 in Chrome, Edge, Firefox and Safari; Chrome Install and Android Add to Home Screen show the tile H and the adaptive icon is not clipped; iOS Add to Home Screen uses the 180px icon; Lighthouse (PWA / best practices) shows no icon warnings; an email received in Gmail shows the lockup.
- **Branch:** `brand-icons`, merged into `develop` (not pushed).

## Phase D — Docs refresh (2026-12-26)

- **Scope:** docs only, on branch `docs-refresh` from `develop` (`af15b29`). No code, config or data changed.
- **Rewritten from the code:** `docs/CONTEXT.md`, `docs/ROLES_AND_FEATURES.md`, `docs/UI.md` (corrected in place) and `docs/WORKSPACES.md`. `README.md` was fixed too.
- **New:** `docs/PROJECT_INSTRUCTIONS.md`, a short current version of the project instructions to paste into the Claude project settings.
- **What changed in the docs, matching the code:**
  - **Roles:** 8 roles. Each has its key, display title, menu (5 / 10 / 9 / 9 / 12 / 5 items), permissions from `SYSTEM_ROLES` (39 keys), read-only status and contact redaction.
  - **Workload:** step counts with Available / Busy / Over and a default limit of 4. The percentage bands are removed from the docs.
  - **Profile tabs:** Overview, Work, Report (not Performance), Ratings, Activity, and Changes Log for Admin, Creative Manager and Marketing Growth Manager.
  - **Settings:** 3 tabs (Security, Notifications, Preferences).
  - **Phone code (OTP):** built but switched off (`PHONE_VERIFICATION_REQUIRED = false`).
  - **Caption and hashtags:** not built, and deferred. The proposed design is in the redesign summary §12.
  - **Workspaces:** locked (`WORKSPACES_LOCKED = true`). Submitting with links and the open review flow are now described.
  - **Deliverable types:** the current 15 (`CANONICAL_DELIVERABLE_TYPES`), with the older names listed as legacy.
  - **Owner suggestion rule:** step counts, nobody excluded for load.
  - **Stack:** no Redis or BullMQ, with `node-cron` in the API. `README.md` lost the Docker / Redis setup and the non-existent `npm run lint`, and gained `/api/health` and `/api/ready`.
  - **Brand:** Tile H, the file list, and the installed app name "Team-Space".
- **Planned redesign changes** are not described as built; the docs link to `/ui-redesign`.
- **VERIFY:**
  - Which decision items the Viewer's dashboard list holds.
  - Contact-free profile exports.
  - Whether Shoot uploads resume.
  - The unlock date for the workspaces.
- **Code notes found, not fixed (docs only):**
  - The `SYSTEM_ROLES` comment says "7 fixed system roles" (there are 8).
  - The chat DM error messages say "Executives" where they mean read-only roles. This joins redesign item 14 in phase F.
- **Gate (docs only, so the code is unchanged):**
  - Typecheck: 0 errors.
  - Web build: clean, with only the existing large-chunk warning.
  - Tests: API 155 files / 2382 tests and web 109 files / 998 tests, all passed, no skips.
- **Branch:** `docs-refresh`, merged into `develop` with `--no-ff` (not pushed).

## Release 2026-12-26

- **Releases on `main`:**
  - `cc36f39`: "release: Team-Space rebrand, installable app, performance, brand icons".
  - `dfa7689`: short installed app name Team-Space.
  - `07b14c2`: "release: UI/UX audit, redesign proposal, docs refresh (docs only)". Nothing under `apps/` or `packages/` changed since `dfa7689`. `/ui-redesign` is 398 files, 18.9 MB, outside `apps/web/public` and the web build.
- **Gate on `develop` `571d62d`:**
  - Typecheck: 0 errors.
  - Web build: clean.
  - Tests: API 155 files / 2382 tests and web 109 / 998, with 0 failed and 0 skipped.
- **Pushes:** `origin/main` `07b14c2` and `origin/develop` `571d62d`. The first `main` push failed ("remote end hung up"), so `develop` was pushed first; the `main` retry succeeded.

### Step 2: production check (read-only GETs, https://space.harisandcoacademy.com)

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Version | PASS | The deployed entry is `index-7vL85anA.js`. The CSS (`index-Dqi_6yzW.css`) and 53 of the 54 JS chunks match the local `main` build exactly, apart from hashed names. The entry differs only by the build-time API base URL (Cloudflare's production value against the local `.env`) and the minifier names that follow from it. |
| 2 | Headers | PASS | `/assets/index-*.js`: `public, max-age=31536000, immutable` · `/sw.js`: `no-cache` · `/`: `public, max-age=0, must-revalidate` · `/index.html`: 308 to `/` |
| 3a | Brand files (15) | PASS | 200, the right content type, and the same sha256 as the git blobs. A Windows checkout with `core.autocrlf=true` has CRLF in the SVGs and the manifest, so a local hash differs. |
| 3b | Deleted old files | FAIL (1 file) | 7 old names return the SPA page. `brand/haca-teamspace-compact.png` is still served as the old image from the Cloudflare edge cache (`CF-Cache-Status: HIT`, `Age` about 4.3 days, `Cache-Control: public, s-maxage=604800`). That rule is not in `_headers`, so it is a Cloudflare setting. Nothing references the file. |
| 4 | Manifest | PASS | Valid JSON; `name` and `short_name` are "Team-Space". Every icon `src` with `?v=2` returns 200, and the sizes match: 192, 512, 512 maskable, and `favicon.svg` declared `any`. |
| 5 | `/api/health` via the Pages forwarding | PASS | 10/10 returned 200; p50 142 ms, p95 254 ms |
| 6 | Installability (headless Chrome) | PASS | 0 installability errors and 0 manifest errors (`/site.webmanifest?v=3`). The service worker `/sw.js` is activated at scope `/` and controls the page after a reload. No page exceptions. |
| 7 | Old brand text | PASS | No "forge" in `/login` or the entry chunk. The only "media manager" match is the job title "Social Media Manager". |

- **3b, pending (owner):** purge `https://space.harisandcoacademy.com/brand/haca-teamspace-compact.png` in Cloudflare (Caching → Purge by URL), or let it expire within the 7-day `s-maxage`.
- **Step 3 (test account):** not run; no credentials were sent.

### Owner scripts (not run by the assistant)

**`sync-indexes.js`: optional.**
- Mongoose `autoIndex` is on: the default in Mongoose 8.24.5, and the app never turns it off. So the API builds the declared indexes, including the PERF indexes `workitems.updatedAt` and `contentpieces.pendingEdit.status`, at startup.
- An autoIndex failure is not logged. A dry run (read-only) confirms it.
- Use `--confirm` only if the dry run lists indexes to create. The script never drops an index.

**`sync-team-chat.js`: dry run recommended.**
- Since PERF, `GET /api/chat/channels` no longer adds members. Membership changes only on create, approve, reactivate, and role or status changes.
- Accounts that relied on the old add-on-open behaviour may be missing, for example ones made by seed or setup scripts, or migrated from `team_member`. People who may no longer chat may still be members.
- The dry run lists the emails it would add and remove. Use `--confirm` only if it lists changes. Running it again is safe.

**Commands** (PowerShell, from the owner's computer; the URI is set for the session only and never saved):

```powershell
cd <path-to>\haca-forge
npm install
npm run build -w packages/shared
cd apps\api
$env:MONGODB_URI = "<production MongoDB URI, including the database name>"
node scripts/sync-indexes.js --db-name=<dbName> --allow-remote              # dry run
node scripts/sync-indexes.js --db-name=<dbName> --allow-remote --confirm    # only if it lists indexes to create
node scripts/sync-team-chat.js --db-name=<dbName> --allow-remote            # dry run
node scripts/sync-team-chat.js --db-name=<dbName> --allow-remote --confirm  # only if it lists adds or removes
Remove-Item Env:MONGODB_URI
```

- `--db-name` must equal the URI's database.
- The scripts refuse a remote database without `--allow-remote`, and they write nothing without `--confirm`.
- Build indexes on Atlas outside busy hours.

## Phase RS — Review Studio rework (2026-12-27)

- **Scope:** `/feedback/review-studio/:id` becomes one screen: project, workflow, submission, then one decision, on desktop and phone. No new dependencies; no change to business logic, permissions or other pages.
- **Desktop:** the top bar has Back, "Review queue", Prev / "1 of 5" / Next and "In the queue for N days". The header is the title (28 px) with chips for type, calendar, "Reviewing: <step>" (amber) and "Round N". The left column holds:
  - **Project:** Plan, Publish date, Planned by, and Program / event only when set; then the brief's first line with "Show full brief".
  - **Workflow:** one card per step with a header and Owner / Status / Due rows, joined by connectors on a dotted background. Done steps show "Approved <date>" and "View approved <output>"; the step under review is amber with "Waiting for your review"; later steps show "Starts after <previous>"; Post shows "Publish <date>".
  - **Submission:** "Round N · only version" or the "Earlier versions" dropdown; "Submitted by <name> · <job role>" with the avatar and "<date, time> · N days after the due date | on time"; a link card with Open (new tab, `noopener noreferrer`) and Copy link, or the media viewer; the step fields; one quiet blue info line for Shoot, Edit and Design.
  - **Timing:** one quiet line.
- **Right column:** "Your review", 400 px and sticky, sized to the screen so Approve is always visible. It holds the rating (1–5, with a label, required to approve), tags, "Feedback for <owner>", Comments (the filter only when there are comments), and Request revision, Approve and "?" (keyboard shortcuts). Roles that can't decide get no panel, only a line saying who reviews the step.
- **Phone (390):** Back · "Review" · Prev / Next (44 px). Order: Submission, Project (collapsible), Workflow (collapsible, vertical), Comments, timing. A sticky bottom bar: Approve opens a sheet; Request revision opens the root-cause sheet. Checked: no sideways scroll, inputs 16 px, text 14 px or more except the avatar initials (12 px, shared `Avatar` component, unchanged).
- **Removed:** the shortcut bar, the unlabelled icon buttons, the 2×2 tabs, the dark link panel, the role chip, the duplicate comment counter, the Late-by banner and the "Make sure…" banners.
- **Kept:** mandatory rating; the 7 root causes; the revision rule (root cause + a written note or at least one pinned comment); the self-approval block; RBAC and the 404/403 rules; redaction; per-clip Shoot review; the FIFO queue with auto-advance; share to chat; display-only timing.
- **API:** `GET /api/submissions/:id` adds read-only `planName` and `plannedByName` (names only, no contact fields), with the same access rules, in both the full and the redacted response.
- **Tag bug (found here, also on production):**
  - **Symptom:** approving with a quality tag selected failed with a 400 (ZodError "Invalid enum value… received 'On Brand'").
  - **Cause:** the approve panel kept its own tag list (Sharp Hook, Clean Audio, On Brand, Punchy Edit, Great Pacing, Stunning Visuals). The API validates against `RATING_TAGS` in `@mmp/shared` (Great hook, Clear message, Needs polish, Off brief).
  - **On production** (`47168ce`): the same local list is in `DecisionBar.tsx:6-13`. There the tags only appear in the panel that A opens before a rating is chosen, so it was rarely hit.
  - **Fix:** the panel renders `RATING_TAGS` from `@mmp/shared`, the same constant the API schema and model use; the local copy is deleted, so there is one list. Every other tag picker (Work Detail, ratings, Shoot review) already used `RATING_TAGS`.
  - **Hotfix:** branch `hotfix-review-tags` from `47168ce`, with only the tag fix and its test (`6f45dd3`), merged with `--no-ff` into `main` (`c2cba49`) and `develop` (`05168d9`). Hotfix gate: typecheck 0 errors, web build clean, API 155 files / 2382 tests, web 109 / 999. The test fails with the old list.
- **Element count:** all controls reachable on the screen at 1440, clicking through the old Brief / Outputs / Versions tabs, measured the same way in a browser on develop and on this branch with the same mock data:

  | Scenario | Before | After |
  |---|---|---|
  | Shoot (link) | 30 | 24 |
  | Edit (media) | 40 | 35 |
  | Design (media) | 35 | 29 |
  | Read-only role | 21 | 8 |

- **Acceptance at 1440×900, no scrolling:** title, type, calendar, step, the whole workflow, submitter and time, and the link (Open) are all visible in every scenario, including the read-only view.
- **Files:**
  - **API:** `apps/api/src/modules/submissions/service.js`; new `apps/api/test/review_studio_plan_names.test.js` (4: the response shape with names only; the read-only role and owner on the redacted path; a missing plan gives nulls; a role without access gets 403/404 and no names, anonymous 401).
  - **Web:** `ReviewStudioPage.tsx` reworked; new `ReviewSections.tsx`, `ReviewPanel.tsx`, `ReviewComments.tsx` and `reviewModel.ts`; removed `DecisionBar.tsx`, `ReviewStudioSidebar.tsx` and `LinkOpenerViewer.tsx`.
  - **Tests:** new `ReviewStudioLayout.test.tsx` (10: header and chips, project and brief, workflow states and the output dialog, submission and link card, single round, the panel and keyboard, the revision rule, the read-only line, the owner's own step, the phone layout and sheets). Updated `ReviewStudio.test.tsx` (including the tag test), `H1Labels`, `RootCauseChoices`, `NoLinkSteps`, `SubmitConfirm` and `Phase5cHandoff`.
- **Gate:** typecheck 0 errors; web build clean (only the existing large-chunk warning). Baseline (develop `07d7172`): API 155 files / 2382 tests, web 110 / 1002. Now: API 156 / 2386, web 111 / 1014. No skips. One full run on a loaded machine timed out in unrelated suites; they passed when rerun, and the final web run passed in full.
- **Branch:** `review-studio`, merged into `develop` with `--no-ff` (not pushed).

## Phase PC — Published live cards (2026-12-28)

- **Scope:** the Published page grid becomes "live cards": the picture fills the card, with type and platform chips at the top and the title, one meta line, who posted it and one action over a dark gradient at the bottom. The List view, filters, paging and the side panel are unchanged. No new dependencies.
- **Step 1 findings:** the list sent only YouTube's public thumbnail (other links had no picture) and no poster. The local dev DB has one published item (a Drive link, no stored images). Production was not checked.
- **Card (web, `LiveCard.tsx`):**
  - Every card is 4:5 on every screen size (`aspect-[4/5]`, `object-fit: cover`), so grid rows line up; 1 / 2 / 3 / 4 columns.
  - The picture is `coverUrl`; if a stored picture fails to load the YouTube thumbnail is tried, then the branded cover (dark, faint Tile H pattern, type icon and name).
  - "Posted by" (or "Handed over by"): the avatar and first name in the overlay; the full label is read by screen readers, the avatar is hidden from them.
  - One action: Open post (new tab, `noopener noreferrer`) on Posted with a live link, otherwise View details; the whole card opens the details panel. Hover on pointer devices only: 4 px lift, stronger shadow, 1.03 image zoom, all under `motion-safe` (none with reduced motion). No stats.
- **API (`GET /api/published` and `/:id`), read-only fields per item:**
  - `postedBy { name, avatarUrl }`: the Post step owner, or for handed-over work the final step owner. Names and photos only; no email, phone or other contact fields.
  - `coverUrl`: the approved Design output's first stored image, then the approved Edit output's first stored image, then the existing YouTube `thumbnailUrl`, else null. Only files already stored (`uploads/...` keys with an image type); Drive and web links are never used; nothing is fetched or generated. "Approved" follows `approvedOutputOf` (the latest approved version, or the latest version for older steps with no approved one).
  - **Edit "thumbnail":** there is no dedicated Edit thumbnail field (`MediaItem.thumbnailUrl` is for Shoot clips), so it is the first stored image in the approved Edit version.
  - **Access:** stored files are signed by the existing `signFileUrls` middleware, as everywhere else. A worker gets a stored cover only from a step whose output they may open (`canSeeStepOutput`, the same rule as `/api/files`); otherwise it falls back to the YouTube thumbnail or null. Leadership roles see all.
  - **Queries:** two more per page whatever its size (the page's steps with owners, and their Design / Edit versions); no per-item queries.
- **Tests:**
  - API (`published_page.test.js`): the exact card shape now includes `coverUrl` and `postedBy`; new "Card extras" (3: the response shape with no contact fields for posted and handed-over items; the fallback order Design → Edit → YouTube → null, Drive links and a version sent back for changes ignored, the detail too; RBAC: a worker who owns an earlier step gets no stored cover and `/api/files/refresh` agrees, a later step's owner and leadership get it); the query-count test counts the two new queries.
  - Web (`PublishedPage.test.tsx`): every card 4:5 with no breakpoint override; the picture is `coverUrl`; a failed stored picture falls back to YouTube, then the cover; posted-by avatar and first name, "Posted by" / "Handed over by".
- **Screenshots (mock data, 1440 and 390, Posted and Handed over):** every card measures height/width 1.250; rows aligned; no sideways scroll; action buttons 44 px; no console errors.
- **Gate:** typecheck 0 errors; web build clean (only the existing large-chunk warning); before (develop `9a6c2cc`): API 156 files / 2386 tests, web 111 / 1017; now API 156 / 2389, web 111 / 1019, 0 failed. No skips.
- **Branch:** `published-cards` (`9bebf90` the live cards, then this change), merged into `develop` with `--no-ff` (not pushed).

## Phase CI — green CI (2026-12-28)

- **Before:** GitHub's "Run unit tests" had never passed (0 of 113 runs). The workflow started no database, and the API suite's global setup needs MongoDB at `127.0.0.1:27017` (it only ever empties `marketing_portal_test` on a local host).
- **Workflow (`.github/workflows/ci.yml`):** a `mongo:8` service container on port 27017 with a `mongosh` ping health check; test-only env values on both test steps (`NODE_ENV=test`, the test DB URI, dummy JWT secrets, console email, local storage; no real secrets); `actions/checkout@v7` and `actions/setup-node@v7` (current majors), Node 22, npm cache. `ci-fix` is in the push triggers so that branch runs.
- **Test portability and flakes fixed (tests only, no app code):**
  - `security_probe.test.js`: borrowed whatever row other suites left in `departments` / `profiles`; failed whenever none was left (always on a fresh database). Now fixed placeholder ids.
  - `phase4d_sockets.test.js`: fixed 300–600 ms sleeps replaced by `waitForEvent` (resolves on the event, fails after 5 s); "nothing arrives" checks use an ordering sentinel (a `chat:join` round trip on the denied socket, then an event that must arrive). 10 consecutive runs pass; with the read-receipt membership check disabled, the non-member test fails as it should.
  - `wipe_keep_users.test.js`: `'C:\\temp\\backups'` is not absolute on Linux, so it resolved inside the repo; now `path.join(path.parse(REPO_ROOT).root, 'temp', 'backups')`.
- **Result:** run `52297316351` on `ci-fix` (`26ff051`) green: typecheck, syntax check, build, unit tests (API and web, 7 min) and the date tests in UTC and Asia/Kolkata. First green run.
- **Local gate:** typecheck 0, syntax check 0, build OK, API 156 files / 2389 tests, web 111 / 1019, 0 failed, 0 skipped.
- **Branch:** `ci-fix`, merged into `develop` and `main` with `--no-ff`.

## Phase PC3 — Instagram previews (2026-12-28)

- **Scope:** Published grid cards with an Instagram link show the real post image: Instagram's own embed page in the card's media box, cropped to the media. Card size, grid, overlay, chips and List view unchanged; other platforms keep their covers. No new dependencies, no embed.js, no scraping, no server requests to Instagram.
- **Step 1 measurements** (public @natgeo samples, measured only; not in the repo or tests):
  - Embed page at 400 px: header 0–54 px; photo post media 400×400 (1:1) from 54 px; reel media frame 400×500 holding a 9:16 video (about 281 px wide, black side bars, Instagram's play button); 154 px of "View more", likes and comment box below.
  - Per embed (cache off): photo posts 837–894 KB, 31 requests, 1.2–1.9 s; reels 1.37–1.96 MB, 41–42 requests, 1.2–2.3 s.
  - Deleted or unknown post: "The link to this photo or video may be broken, or the post may have been removed." (618 KB); its load event did not fire within 8 s. Private posts were not tested (no sample).
  - CSP: `https://www.instagram.com` was already in `frame-src` (shared `FRAME_SRC_HOSTS`, helmet, Vite dev, `vercel.json`); no change.
- **Build:**
  - `INSTAGRAM_PREVIEW_ENABLED` (shared, default true) turns it all off.
  - `InstagramPreview.tsx`: links parsed by the shared `toEmbed` (/p/ post; /reel/, /reels/, /tv/ reel; query strings and username prefixes; only trusted embed URLs). The iframe is laid out at 400 px and scaled with a CSS transform: a post fills the box height (sides cropped, a 4:5 photo loses a little top and bottom); a reel is scaled to the video width (bars cropped, play button stays). Crop constants in one place (`IG_CROP`).
  - `pointer-events: none`, `tabindex -1`, `aria-hidden`; the card keeps its own title and actions (card click, Open post).
  - Loads only near the screen (IntersectionObserver, 200 px margin, plus `loading="lazy"`), at most 6 loading at once page-wide; the branded cover shows until the frame's load event, then a fade (none with reduced motion); no load in 8 s: the frame is removed and the cover stays.
  - Skipped (branded cover) with Data Saver (`navigator.connection.saveData`) or on 2G / slow-2G; never in the List view.
  - Order: stored cover → Instagram preview → YouTube thumbnail → branded cover (a stored cover that fails to load moves on to the preview).
- **2× check:** Chrome's DevTools pixel-ratio emulation gives cross-origin frames the wrong viewport (400 × real scale ÷ emulated ratio: 500 px at "1×", 250 px at "2×" on this 125% display), so emulated 2× screenshots are misleading. In Chrome really at 2× (`--force-device-scale-factor=2`, a real window, no emulation) the frames see 400 px and the media boxes match the constants; previews render correctly. This screen limits a real 2× window to 958 × 377 CSS px wide, not 1440 / 390; the exact 1440 and 390 screenshots are at 1×.
- **Full page** (2 previews + 1 Drive card, 1×, cache off): previews settled 1.0–1.9 s after the page rendered, page to settled 1.9–2.8 s; Instagram's share about 2.4 MB (cdninstagram 1.95 MB, fbcdn 0.43 MB, instagram.com 0.06 MB).
- **Dev seed:** `scripts/dev-seed-instagram.js` adds one Static Post and one Reel with Published Post steps and the given live links: local MongoDB only, never the test database or `NODE_ENV=production`, dry run by default, `--confirm` to apply, `--undo` removes only its rows; links are arguments. Run with `--undo` afterwards.
- **Tests:** new `InstagramPreview.test.tsx` (parsing for /p/, /reel/, /reels/, /tv/ with query strings and a username prefix; non-Instagram and look-alikes get none; the crop; mounts only in view with the 200 px margin; never more than 6 at once and a load frees a slot; none in List view; Data Saver, 2G and slow-2G; stored cover first and its fallback; the 8 s timeout keeps the cover and frees the slot, a loaded frame stays; card click and Open post) and `InstagramPreviewFlag.test.tsx` (flag off: no frames anywhere). `PublishedPage.test.tsx`: an Instagram card is `data-media="instagram"` with the cover until it loads. All shortcodes in tests are made up.
- **Gate:** typecheck 0 errors; syntax check 0; web build clean (only the existing large-chunk warning); API 156 files / 2389 tests (the brand guard caught "forge" inside "forget" in a new comment; reworded and rerun); web 113 / 1030 (was 111 / 1019), 0 failed, 0 skipped.
- **Branch:** `instagram-preview`, merged into `develop` with `--no-ff` (not pushed).

## Phase DM — Monthly dashboard (2026-12-28)

- **Scope:** the leadership Dashboard (`GET /api/dashboard/v2`, `DashboardPage.tsx`) shows one calendar month instead of "right now" across all months. Default: the current month in Asia/Kolkata, so it moves on by itself on the 1st. Reports keep the full history; My Work (`/my-work`, `/dashboard/v2/me`) is unchanged. Read-only query changes only: no change to steps, plans or statuses. No new dependencies.
- **An item's month** (`reports/monthScope.js`, on the shared `planMonthKey` / `monthKeyInAppTz`): the IST month of its plan's `periodStart` for monthly, individual and project plans; a row with no plan uses its posting date (else its publish date); a row with neither counts as the current month. Local dev database (read-only check): 28 rows, all on 2 existing plans, **0 plan-less rows** (so 0 undated ones). Production was not checked.
- **API:**
  - `?month=YYYY-MM` on `/api/dashboard/v2` and `/list`, combined with `?calendar=`; default the current IST month; a bad month or one later than next month → 400.
  - Scoped to the month: the five cards and their lists, Needs attention (plan approvals, edit, delete and move requests and requests sent back by their plan's month; a request with no plan and access requests are never hidden), In progress, Coming up, Just completed, Posting today. Not scoped: the step-limit count (`atLimit`) and Workload.
  - New response fields: `month`, `currentMonth`, `planned` (rows of the month that are submitted, sent back or approved; for the empty-month message) and `carriedOver` (`{ count }` for the current month, else `null`). Same access rules and redaction.
  - Carried over: open, not skipped steps on approved rows of earlier months. The Work list takes `?carriedOver=YYYY-MM` (plus `calendar`) and returns exactly those steps (the same query, `carriedOverStepIds`).
  - Fix found by the new tests: a request on a plan-less row made the attention query fail (an empty plan id was cast to an ObjectId); empty ids are now dropped.
- **UI:** a month switcher next to the Calendar filter (‹ month ›, › stops at next month, **This month** when another month is shown; 44 px named buttons), in the URL as `?month=` (a fresh visit opens the current month); the subtitle "What is happening in January 2027"; a 44 px notes line under the cards for "No work planned for January 2027 yet.", "N unfinished from earlier months · View" (current month only) and the step-limit line. View opens `/work?carriedOver=…`, which shows "Unfinished from earlier months" with **Clear**. At 1440 px the cards, the notes line and the first section start at the same place in every month (measured). On a phone the notes line takes two lines (92 px) when both the carried-over and step-limit lines show.
- **CI:** `ci-fix` removed from the workflow's push branches.
- **Tests:** new `dashboard_month.test.js` (default month; fixed clock 31 Dec 23:59 IST → December, 1 Jan 00:00 IST → January; a December-plan step is not counted in January; `month=2026-12` returns December; bad and far-future months 400, next month 200; individual and project plans by `periodStart` (including a local-midnight `periodStart`); plan-less rows by posting date and undated ones in the current month; carried over counts only open, non-skipped steps of approved rows from earlier months, only for the current month; the Work list filter returns exactly those (paged and unpaged); the step-limit line is the same every month; read-only roles get the same scoping with redaction intact; My Work still lists December steps). Web: month tests in `DashboardV2Page.test.tsx`, new `WorkListCarriedOver.test.tsx`. `dashboard_v2.test.js` and `d4_old_dashboard_routes.test.js` updated for the new fields and the month.
- **Screenshots** (mocked API, real components): current month, past month, empty month, the carried-over line and the filtered Work list at 1440; the current and a past month at 390.
- **Gate:** typecheck 0 errors; syntax check 0; web build clean (only the existing large-chunk warning); API 157 files / 2399 tests (was 156 / 2389); web 114 / 1039 (was 113 / 1030); 0 failed, 0 skipped.
- **Branch:** `dashboard-monthly`, merged into `develop` with `--no-ff`.

## Phase PC4 — standard cards (2026-12-29)

- **Scope:** Published grid cards only: Instagram embeds no longer cropped, and smaller, standard cards with the text under the picture. Data, API, List view, filters, details panel, load rules, the flag and the fallbacks unchanged. No new dependencies.
- **Instagram, no crop:** the whole embed page (header, media, footer) at its 400 px layout width, scaled to fit the media box (contain: `fitFor`, never cut, never shifted), centred on #F4F4F5 once loaded (the branded cover shows until then). `IG_CROP` and `cropFor` removed. Frame heights: the measured defaults (post 54 + 400 + 154 = 608 px, reel 54 + 500 + 154 = 708 px), then the embed page's own `MEASURE` height message (accepted only from `https://www.instagram.com` and only from that frame, bounded to 300–1400 px). Checked on the seeded samples: Instagram sends `MEASURE` 608 for the photo post and 708 for the reel, matching the defaults. Unchanged: `pointer-events: none`, lazy loading near the screen, at most 6 loading at once, the 8 s timeout, Data Saver / 2G.
- **Cards:**
  - Columns: 1 on a phone, 2 from 640 px, 3 from 1024 px, 4 from 1280 px, 5 from 1440 px; each column at most 280 px, 16 px gap; one column is centred on a phone. Cards in a row stretch to the same height, so their buttons line up.
  - Media: a fixed 3:4 box on every card (stored image, YouTube and branded covers fill it with `object-fit: cover`; Instagram fits inside it).
  - 12 px radius, 1 px #E4E4E7 border, no shadow; hover lifts 2 px on pointer devices under `motion-safe` (none with reduced motion); the image zoom is gone.
  - Text under the picture in a white footer: title (14 px semibold, two lines at most), meta line (12 px grey, "SM Calendar · Posted 27 Dec"), then the posted-by avatar and first name on the left and "Open post" as a small outline button on the right (36 px tall with a fine pointer, 44 px on touch). The dark gradient overlay is gone. Type and platform chips stay on the picture (12 px, smaller padding).
  - The loading skeleton uses the same card and 3:4 box.
- **Measured** (headless Chrome, 1×; the seeded samples plus the dev database's Drive card and preview-only filler cards): columns 5 / 4 / 3 / 2 / 1 at 1440 / 1280 / 1024 / 640 / 390; media boxes 244×326 at 1440, 270×360 at 1280, 278×371 from 1024 down (all 3:4); Instagram fits 214×326 (post) and 184×326 (reel) at 1440, 244×371 and 210×371 at 1024 and below, every frame fully inside its box; no horizontal scroll. In headless Chrome a frame below the first screen is not painted in a full-page capture; scrolled into view it shows in full.
- **Seed:** `scripts/dev-seed-instagram.js` with two public sample links (not in the repo or tests), `--undo` afterwards (0 rows left).
- **Tests:** `InstagramPreview.test.tsx`: the whole frame fits a 3:4 box for posts and reels at three widths (contain: one side touches); the iframe has only `scale(...)` (no translate, no negative offset) in a centred box of its scaled size, inside a 280×373 box; the neutral background once loaded; `MEASURE` messages parsed and bounded, others ignored. `PublishedPage.test.tsx`: the five column steps and 280 px cap, gap 16 px, no `items-start`; every media box 3:4; card radius, border, 280 px cap and 2 px lift; title, meta, posted-by and "Open post" in the footer after the media box, never over it; no gradient; chips on the picture; the button 44 px on touch, 36 px with a fine pointer.
- **Gate:** typecheck 0 errors; syntax check 0; web build clean (only the existing large-chunk warning); API 157 files / 2399 tests; web 114 / 1042 (was 1039); 0 failed, 0 skipped.
- **Branch:** `published-cards-v2`, merged into `develop` with `--no-ff` (not pushed).
- **Follow-up fixes (2026-12-29, on `develop`):** once a card's Instagram preview has loaded, the type and platform tags leave the picture (Instagram's own header shows the account) and the type starts the meta line ("Reel · SM Calendar · Posted 21 Dec"); cards whose preview has not loaded, timed out or is not Instagram keep their tags. Below 640 px a card takes the full width inside the existing 16 px page gutter (the 280 px cap applies from 640 px). Tests: tags and meta before and after a load and after a timeout; one full-width column and no 280 px cap on a phone. Gate: typecheck 0, syntax check 0, web build clean; API 157 files / 2399 tests; web 114 / 1044; 0 failed, 0 skipped.

## Phase PR — Plan approval rework (2026-12-29)

- **Scope:** the plan approval screen (reached from the Review Hub for plan rows; monthly and project plans in the plan grid, individual plans in the Plans tab) reworked in the Review Studio style. Same actions, payloads, `canDecide`, self-decision block, queue order and advance, "All done", conflict messages and `PLAN_REQUESTS_CHANGED` notifications. No new dependencies.
- **API (read-only):** `GET /api/calendar-plans/:id/review` adds `plan.submittedAt` (ISO, `null` before the first submit), with the same access rules.
- **Layout (desktop):**
  - Top bar: Back to Review Hub, "Plan approvals", Prev / "N of M" / Next, and "Open the full plan" (its tooltip names the host view).
  - Header: the plan name as the title (28 px); chips for plan kind, calendar and "N rows to decide" (amber); then "<code> · Requested by <name> · <submitted time>".
  - Left column:
    - "Move this plan" above the table.
    - "Rows in this plan": a table with checkbox, Posting, Deliverable, Type, Workflow and Status, plus the count "N new · N approved · N sent back". The selected row is amber with a left bar, and clicking a row selects it.
    - Row titles never show a raw link: a topic that is a web address falls back to "<Type> · <posting date>" and shows as a brief chip ("Google Doc brief", "Drive brief", "Link").
    - "Selected row": posting date, type, workflow and calendar in four columns; the brief text (without the link) and a link card (kind · domain, the address, Open in a new tab with `noopener`, Copy link); "Workflow and owners" with one card per step (number, owner, due date, "starts after …"); one quiet blue line only when a check applies (a step due on the posting date, a step with no owner). Row history sits under it.
  - Right column (400 px, sticky), "Your decision":
    - For new rows: "N rows selected", one note ("Note · required to request changes", with "Applies to all selected rows. For different notes, select one row at a time."), Request changes and Approve N rows, then a quieter "Approve all N new rows" with one line on what approving does (shown only with two or more new rows).
    - For edit, delete and move requests: who and when, the reason, the change table, the delete impact or the move calendars, the note, then Request changes and Approve edit / delete / move.
    - Approvers who cannot decide an item see its blocked reason.
  - Read-only roles get no decision column; the request's details show as a card in the left column.
- **One note for new rows:** Request changes sends that note as the comment for every ticked row (same endpoint and payload shape, `changes: [{ rowId, comment }]`); the server's rule of one non-empty comment per row is unchanged. With an edit, delete or move open, ticking a new row opens that row.
- **Phone (below 1024 px):**
  - Top bar: Back, "Plan approval", "N of M". Then the header and Open the full plan.
  - Rows as cards (checkbox, title, date · type · workflow, status). Then the selected row (2-column details, the brief card with Open brief / Copy link, steps as a vertical list, the info line), then the note and Approve all.
  - A fixed bottom bar with Request changes and Approve, with safe-area padding. The note is 16 px, targets are 44 px, and nothing scrolls sideways.
- **Tests:**
  - API `h3_plan_review_mode.test.js`: the exact plan and top-level response keys, `submittedAt` for the creative manager, head, SM manager and admin; `null` for a draft; 403 for a worker.
  - Web `PlanReviewMode.test.tsx` (35):
    - The header, top bar, Prev / Next and Open the full plan.
    - The table, counts, badges, checkboxes and highlight; the link-topic fallback, brief chip and helpers.
    - The selected row's facts, steps and info line; the brief card (new tab, `noopener`, Copy).
    - The decision column per kind, and the checkbox-driven "N selected".
    - Contract tests: approve and request changes on an edit, approve and request changes on a move, approve delete then All done, approve ticked rows, approve all, send back with the shared note, `EDIT_REQUEST_CHANGED`, other errors, and the badge event.
    - Read-only (no decision column), blocked reason, the approver's queue, links from the grid and the Plans tab.
    - Phone: the sticky bar with the same payloads, nothing wider than 390 px.
- **Screenshots** (mock data, headless Chrome at 1×, 1440 and 390): an individual plan with 1 row, a monthly plan with rows in mixed statuses, an edit request, and a read-only view. No sideways scroll at 390.
- **Gate:** typecheck 0 errors; syntax check 0; web build clean (only the existing large-chunk warning); API 157 files / 2400 tests (was 2399); web 114 / 1055 (was 1044); 0 failed, 0 skipped.
- **Branch:** `plan-review`, merged into `develop` with `--no-ff` (not pushed).

## Phase UI-S — Soft UI restyle, part 1 (2026-12-29)

- **Scope:** colours, radii, shadows, borders and blur only, plus the fixes asked for during review. Batch B (the remaining pages) is still to do.
- **Tokens (`apps/web/src/index.css` :root, bridged in `tailwind.config.js`):**
  - Canvas #ECEDEF, card #FFFFFF, inset #F3F4F6, hover #F7F7F8; text #111113, secondary #5F626B.
  - Lines: `--ui-line` rgba(17,17,19,0.06) (cards, dividers), `--ui-line-mid` rgba(17,17,19,0.12) (white controls on a white card), `--ui-line-strong` #8B8C91 (inputs).
  - Radii: card/panel 20, inner 14, control 12, pill. Shadows: card and raised.
  - Lime accent #D9F46B with #111113 text for counts; dark rail #111113 with #A1A1AA icons.
- **Shell:** header, search, dark icon rail (white active pill), dropdowns, popovers and toasts are opaque (no blur). Plain CSS classes (`ui-rail`, `ui-rail-item`, `ui-count`) so they never depend on the Tailwind build.
- **Background:** the sign-in page's light streaks, same settings, behind every signed-in page (`AmbientBackground`). The grey ribbon is kept behind `AMBIENT_BACKGROUND_ENABLED` (off).
- **Mobile menu:** floating rounded sheet, profile card with Chat / Settings / Sign out, icon tiles, dark active pill, staggered slide-in, swipe left to close; reduced motion turns the animation off.
- **Visibility fixes:** calendar month cells (inset grey with a 1px inner stroke), nested white blocks moved to inset grey (notifications, work detail, plan review, review studio), secondary buttons and header pills use `--ui-line-mid`, tab pills placed on a white card use the black selected pill with a lime count (Review Hub).
- **Dashboard and Published:** inset list items and skeletons; live cards on the card token with the card shadow.
- **Guards:** `SoftUiTokens.test.ts` (token values and contrast floors) and `SoftUiGuard.test.ts` (no new backdrop blur outside sign-in/password, no arbitrary `shadow-[…]` / `rounded-[…]`; a ratchet list of what Batch B still has to clear).
- **Layout check** (headless Chrome, 1440 and 390, demo copy of the dev data): no element moved except through the new fixed background layer; the work list at 390 no longer scrolls sideways.
- **Open:** Batch B; inputs placed straight on the page background reach 2.86:1 with #8B8C91 (decision pending).
