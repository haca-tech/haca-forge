# HACA Marketing OS: Current State (code-derived snapshot)

This document is generated from the code, not from the older docs. Where the code and another document disagree, the code wins. Anything not confirmed from code is marked **VERIFY**.

## 0. Snapshot

| Item | Value |
|---|---|
| Snapshot date | 2 December 2026 |
| Branch / commit | `develop` = `main` = `e5ae1dd` |
| Working tree | clean when the snapshot was taken (this file is the only change) |
| `npm run typecheck` | pass, 0 errors (`@mmp/shared` and `@mmp/web` run `tsc --noEmit`; the API is plain JS) |
| `npm run build --workspace=@mmp/web` | pass (exit 0; Vite built in 30.23s; one chunk-size warning) |
| Web tests (`apps/web`, Vitest) | 619 passed (619) tests; 78 passed (78) test files |
| API tests (`apps/api`, Vitest, local test DB) | 2007 passed (2007) tests; 128 passed (128) test files |
| Shared package build (`packages/shared`, tsup) | pass (exit 0) |

How the numbers were taken: each command was run once on this commit, one after another (the API suite alone, since its files share one test database).

**Stack (from `package.json` files and `render.yaml`):** npm workspaces (`packages/shared` = `@mmp/shared`, `apps/api` = `@mmp/api`, `apps/web` = `@mmp/web`). API: Node ≥ 22, Express 5 (ESM), Mongoose 8, Socket.IO, `node-cron`, CASL. Web: React 18 + Vite + TypeScript + Tailwind, React Query. Hosting: API on Render (`render.yaml`: service `mmp-api`, plan `starter`, region `oregon`, health check `/api/health`, start `npm run start -w apps/api`); web on Cloudflare Pages with a Pages Function proxying `/api/*` to the API (`functions/api/[[path]].js`, same file in `apps/web/functions/api/[[path]].js`). Files on Bunny.net (`STORAGE_DRIVER=bunny`) or local disk. Email through `console`, `smtp` or `resend` drivers. **No Redis and no BullMQ** since `9d0cbb4` (24 Nov 2026).

---

> **Update 14 Dec (Published page rework):** sections 3a (row 156: `GET /api/published` now takes `tab=posted|handed_over`, filters and pages in the database, and returns card fields only — no embeds, previews or credits; `workflow` filter removed; new row 156a `GET /api/published/:pieceId` for the side panel) and 3e (row 226, the rebuilt page). Membership now follows the report engine's Completed rule: a piece with `publishedAt` whose Post step is not Published no longer lists as posted, and non-postable work appears under Handed over. Pieces with no calendar show as "No calendar" here (Reports still counts them as SM). Access and Edit live link rules unchanged. Details in `docs/PROGRESS.md`.

> **Update 7 Dec (approved monthly row edits, edit counts and history):** sections 3a (new `GET /api/calendar-plans/edit-summary?calendar=&month=` and `GET /api/calendar-plans/:id/edit-history`, both read-only and 404 without `calendar.view`; plan detail rows and grid rows also carry `startedStages`, `editCounts`, and plan detail carries `deletable` per row and `editTotals`), 3b.4 (the edit request row: what the screens now do, the counts) and 3e (monthly rows edit like individual rows; started-step locks; "Edited N×" badge; the plan's Edit history; the month line in the Plans tab header). No edit-request, started-work, decision or report rule changed; no data migrated or removed. Details in `docs/PROGRESS.md`.

> **Update 6 Dec (rework tracking):** sections 3a (rows 121 and 188: "Request changes" and a Shoot send-back require `rootCause`, else 400 `ROOT_CAUSE_REQUIRED`; rows 169a–169c: `summary.rework`, `works.items[].reworks`, `rework=has`, `sort=reworks`, `reworkDetails` and `coaching` for one person, `reworkRounds` / `totalReworks` on a work, a Reworks CSV column), 3e (the rework card on /reports and the profile Report tab, the Reworks column and "Has rework" filter, the work panel's rounds, the required cause select in Review Studio, Work Detail and the Shoot review) and 3i (the rework definitions). New field `Submission.changeRequest`; no data migrated or removed. Details in `docs/PROGRESS.md`.

> **Update 6 Dec (Review Hub H4, finish):** sections 3a (`GET /api/review-hub` and `/api/review-hub/requests` removed, rows 170 and 170a; they answer 404), 3e (menu badge = the `/v2/counts` total; `/feedback/legacy` redirects to `/feedback`; old `?request=` and `?workItemId=` links; notification links per kind; the Review Studio queue in the hub's order; `&row=` on the plan grid; toolbar on one line from 1280 px) and 4 (retired code). No decision, engine or request rule changed; no data removed. Details in `docs/PROGRESS.md`.

> **Update 6 Dec (Review Hub H3, plan review mode):** sections 3a (new `GET /api/calendar-plans/:id/review`, row 73a) and 3e (review mode on `/calendar/plan-grid?…&plan=<id>&review=<rowId|move>` and `/calendar?tab=plans&planId=<id>&review=<rowId|move>`; approver notices open it). Decisions use the existing routes (plan review, edit-request decision, move-request decision with `requestVersion`); no decision rule changed. Details in `docs/PROGRESS.md`.

> **Update 6 Dec (Review Hub H2, the new page):** section 3e. `/feedback` is the new Review Hub (`apps/web/src/pages/feedback/ReviewHubPage.tsx`) on `GET /api/review-hub/v2` and `/v2/counts`; the old page moved to `/feedback/legacy` (same guard, no menu link) until H4. API (own commit `57ee331`): every `/v2` item also carries `stepId` (every step-based kind, pause and flag included), `version`, `submittedAt` (latest version, ISO) and `rowCount` (plan-row items and the SM Manager's `my_request` of type `plan_rows`); nothing renamed or removed. Details in `docs/PROGRESS.md`.

> **Update 6 Dec (Review Hub H1: two live bugs and one hub API):** sections 3a (new `GET /api/review-hub/v2` and `/v2/counts`), 3b.2 (one shared step label; a step waiting for review is never overdue) and 3i (the engine's step-overdue rule and pending bucket). The old hub routes and page are unchanged until H4. Details and every figure that changes in `docs/PROGRESS.md`.

> **Update 5 Dec (Dashboard v2 D4, old dashboard removed):** sections 3a (the old `/api/dashboard`, `/overview`, `/summary` and `/:role` rows removed; they answer 404), 3e (`/dashboard/legacy` redirects to `/dashboard`), 3i (Dashboard v2 text) and 4 (retired list). Code only: no data deleted, no change to Dashboard v2, the engine or the new pages. Revision flags stay on Issues and Blockers and the Review Hub. Details in `docs/PROGRESS.md`.

> **Update 5 Dec (Dashboard v2 D3, worker dashboard on My Work):** section 3e. For the roles that take steps (Executive, SM Manager), `/my-work` opens with "Your day" on `GET /api/dashboard/v2/me` (`apps/web/src/pages/work/MyDaySection.tsx`): Calendar filter (`?calendar=`), A. Right now (own step in progress, "Working for Xh Ym" from its own `startedAt`, own due date, Open and the step's submit button), B. My day (due today, overdue, changes requested, waiting approval; a card sets the list below to that state, shown as a clearable "Showing:" chip), C. To do next (up to 5, Start / Start rework / Submit with My Work's own transition and submit dialog, delay reason included), D. Coming to me (locked steps: the earlier step, its owner, my due date; hidden when empty), E. Recent feedback (last 5 decisions, each with its own rating or comment; no average), F. My week (link to `/profile?tab=report`). It replaces the KPI strip for those roles; other roles see My Work as before and never call `/v2/me`. Reloads on window focus, after any action on the page and on socket `notification:new`, keeping the last data on screen. API: the "no owner" attention reason shows its due date as "7 Dec" (`formatShortDate`, IST) instead of `YYYY-MM-DD`; nothing else changed. Details in `docs/PROGRESS.md`.

> **Update 5 Dec (Dashboard v2 D2, the page):** section 3e. `/dashboard` is the new leadership page (`apps/web/src/pages/dashboard/DashboardPage.tsx`) on `/api/dashboard/v2`: header (Calendar filter in `?calendar=`, "Updated N min ago" and Refresh, "New plan" for SM Manager → `/calendar?tab=plans&new=individual`), five right-now cards (each opens a drawer on `/api/dashboard/v2/list`; a row opens the work panel via `?work=`), Needs attention (max 20 + "N more"; one button per item to where it is handled; none for read-only roles), In progress by stage ("+N more" over 15; scrolls inside its section on mobile), Coming up (next 3 days, locked steps marked) and Just completed (today / yesterday), and "N people at their step limit" → `/workload` only with `people.view`. Refreshes every 60 s, on window focus and on socket `notification:new`, keeping the last data on screen. The old page moved to `/dashboard/legacy` (same guard, no menu link) until D4. Landing rules unchanged: workers land on `/my-work`. No API change. Details in `docs/PROGRESS.md`.

> **Update 5 Dec (Dashboard v2 D1, API only):** sections 3a (new `GET /api/dashboard/v2`, `/api/dashboard/v2/list` and `/api/dashboard/v2/me`, mounted before the old `/api/dashboard`, which is unchanged) and 3i (the "right now" helpers and the dashboard's rules). No UI change. Details in `docs/PROGRESS.md`.

> **Update 5 Dec (export permission fix):** sections 3a and 3i: `GET /api/reports/v2/export` with a person (not `all`) needs `team.profile.report` (403 otherwise; SM Manager and Viewer); `person=all` keeps `report.view`; the Executive's own export is unchanged. /reports hides Download PDF / Export CSV when a person is selected without that permission, and the print view says "Not available". Details in `docs/PROGRESS.md`.

> **Update 5 Dec (old reports removed, R6):** sections 3a (the old `/api/reports/*` live reports, `/api/reports/projects/:id`, `/api/team/:id/performance`, `/api/team/:id/report`, `/api/people/:id/performance` and `/api/people/performance/team` are gone and answer 404; `/api/team/:id/kpis` stays for the profile Work and Reviews tabs), 3d (`report.configure` removed: 39 catalog keys), 3e (`/reports/legacy`, `/reports/legacy/print` → `/reports`; `/reports/projects/:id` → `/reports?work=<id>`; `/team/:id/report/legacy` → `/team/:id/report`), 3f (the `ReportDefinition` / `ScheduledReport` model code removed; their collections and data stay), section 4 and 3i. Details in `docs/PROGRESS.md`.

> **Update 2 Dec (edit requests on approved rows):** sections 3a, 3b.4 and 3d were updated for this change. Gate for it: typecheck pass, web build pass, API **2019/2019** (128 files), web **622/622** (78 files). The snapshot figures above are from the `e5ae1dd` run.

> **Update 3 Dec (request responses, request versions):** sections 3a, 3b.4 and 3d updated. Gate on that commit: typecheck pass, web build pass, API **2028/2028** (129 files), web **645/645** (80 files).

> **Update 3 Dec (Shoot / Edit / Design without a link):** sections 3b.2 and 3c updated. Gate on that commit: typecheck pass, web build pass, API **2033/2033** (130 files), web **660/660** (81 files).

> **Update 3 Dec (removed from `c3208c6`):** the Admin emergency reassign (route, service, Work Detail button, round `endedAt`) and the target-calendar notice on a move request are removed (sections 3a, 3b, 3d). Started steps are locked for everyone again, with no exception. Gate on that commit: typecheck pass, web build pass, API **2026/2026** (129 files), web **658/658** (81 files).

> **Update 5 Dec (report downloads R5):** sections 3a (new `GET /api/reports/v2/export`, json or csv), 3e (`/reports/print` and `/team/:id/report` are the new print views; the old ones moved to `/reports/legacy/print` and `/team/:id/report/legacy`; Download PDF / Export CSV on /reports and the profile Report tab; the old profile download buttons are gone) and 3i (the export). Details in `docs/PROGRESS.md`.

> **Update 5 Dec (profile report R4):** sections 3a (`GET /api/reports/v2` adds `quality` for one person), 3e (the profile Report tab replaces Performance and the old figure cards; the report UI is a shared kit) and 3i (the quality block). Details in `docs/PROGRESS.md`.

> **Update 5 Dec (Reports work detail R3):** section 3e (`/reports?work=<id>` opens the work detail panel). No API change. Details in `docs/PROGRESS.md`.

> **Update 5 Dec (Reports page R2):** section 3e (`/reports` is the new page on `/api/reports/v2`; the old page moved to `/reports/legacy`), 3i (works-table parameters, the people list, two ContentPiece indexes). Details in `docs/PROGRESS.md`.

> **Update 5 Dec (reports engine R1):** sections 3a (new `GET /api/reports/v2` and `GET /api/reports/v2/works/:id`) and 3i (new: the reports engine and its definitions). The old reports are unchanged. Details and gate figures in `docs/PROGRESS.md`.

> **Update 4 Dec (plan-row requests in the Review Hub):** sections 3a (new `GET /api/review-hub/requests`) and 3e (Requests section, menu badge, request and plan links, grid redirect for individual plans) updated. Details and gate figures in `docs/PROGRESS.md`.

> **Update 4 Dec (delay-reason follow-up):** sections 3c (approval uses `autoDeadlineKeys`; deadlines that can still be in the past) and 6 (item 7, "arrived late") updated. Details and gate figures in `docs/PROGRESS.md`.

> **Update 4 Dec (delay reasons):** sections 3a (new `GET /api/work-items/:id/delay-context`, also under `/api/work`), 3b.3 (`delayReasons`), 3f (WorkItem) and 6 (item 7) updated. Details and gate figures in `docs/PROGRESS.md`.

> **Update 4 Dec (calendar follow-up to `e0ed54a`):** sections 3b.4 and 3c updated for `7ec2f32` (individual plan owner rule, submitted-row lock), `7a151be` (automatic deadline rule, Design columns), `d0624ab` (Design only for every design type), `96d200a` (custom steps for "Other") and `e0ed54a` (Review Hub requests, notices). Gate on that commit: typecheck pass, web build pass, API **2044/2044** (132 files), web **658/658** (81 files), date tests 7/7 under `TZ=UTC` and `TZ=Asia/Kolkata`.

## 1. Changes since 3 Nov 2026 (`git log --since="2026-11-03 00:00 +0530"`)

177 commits, 2487 file changes, +162838 / −44491 lines in total. Newest first. Numbers come from `git log --shortstat` (`—` = merge commit with no own diff).

### 1.1 The changes that matter most for diagnosing live behaviour

| When | Commit(s) | What changed in behaviour |
|---|---|---|
| 2 Dec | `e5ae1dd` | Approved plan rows are editable (grid, row panel, Plans tab); edits sync to the steps. Deleting an approved row, or a plan with approved rows, notifies every Creative Manager, Marketing Growth Manager, Marketing Head, Production Head and Admin. `POST grid/rows`, `PATCH :id/rows/:rowId`, `GET owner-choices` now also admit `calendar.approve`. |
| 2 Dec | `155396d` | Output and submission links accept any `https` link (Zoho, Dropbox, …), not only Google Drive / Docs. |
| 1 Dec | `54ca285`, `c9aece6` | Approving plan rows creates their steps or approves nothing; a row with no steps reads "Planned", not "Approved". |
| 1 Dec | `4f2dc22`, `544ecd1`, `b88d54a`, `31f330f` | Mobile layout fixes and the mobile check script. |
| 30 Nov | `0584eb9`, `d34b711`, `aabff32`, `c74a3c2`, `5805872` | One shared plan-row validator (IST dates, deadlines never in the past), working copy for unsaved/uploaded rows, quick fixes, Print Poster type label, template detail columns. |
| 30 Nov | `61fa47b`, `95e0828` | Bunny-only uploads; one storage key per file (`backfill-file-keys`). |
| 28 Nov | `3e6cf9e`, `465fce6`, `bd0160f` | Login on Safari/iPhone: first-party cookie through the Cloudflare Pages Function proxy. |
| 28 Nov | `d0018f7` | Admin Live Status page (presence + activity feed over Socket.IO). |
| 24 Nov | `9d0cbb4` | Redis and BullMQ removed; scheduled jobs on `node-cron` inside the API process; email sent directly. |
| 24 Nov | `c789ec1` | Gmail SMTP replaced by the Resend driver (SMTP still available). |
| 24 Nov | `a16de34` | Temporary-password flow (`/set-password`, `mustChangePassword`). |
| 23 Nov | `29d8697` | Bunny.net storage adapter; the previous image host removed. |
| 23 Nov | `d6e63b5` | Viewer role (8 roles), role labels, fresh-database setup script. |
| 21–22 Nov | `72bd64c` … `4052b02` | Access Phases B–E: permission catalog v2, one resolver, per-calendar WorkflowConfig, Access & Approvals page, route-guard snapshot. |
| 18–20 Nov | `34b4139`, `b3ab683`, `37f8a6c`, `404aa81`, `1f5e07f` | Roles (Phase 12b), approval routing by calendar (Ads → Marketing Growth Manager), pause with lead approval, Review Hub redesign, workload by step counts. |
| 12 Nov | `39bfe5e` | Workspaces locked; every step submitted with links (`submit-link`); Start rework. |

### 1.2 Every commit

| Commit | Date | Subject | Diff |
|---|---|---|---|
| e5ae1dd | 2026-12-02 | feat(calendar): edit approved plan rows; notify heads when approved posts are deleted | 19 files changed, 895 insertions(+), 74 deletions(-) |
| 155396d | 2026-12-02 | feat(links): accept any https link for submissions, not only Google Drive/Docs | 24 files changed, 134 insertions(+), 87 deletions(-) |
| c9aece6 | 2026-12-01 | fix(calendar): a plan row without work steps is Planned, not Approved | 4 files changed, 38 insertions(+), 1 deletion(-) |
| 54ca285 | 2026-12-01 | fix(calendar): approving plan rows creates their steps or approves nothing | 2 files changed, 301 insertions(+), 46 deletions(-) |
| 31f330f | 2026-12-01 | docs(mobile): mobile rules, the mobile check script and the real-device check | 3 files changed, 304 insertions(+), 5 deletions(-) |
| b88d54a | 2026-12-01 | fix(mobile): page-specific fixes from the mobile audit | 8 files changed, 18 insertions(+), 11 deletions(-) |
| 544ecd1 | 2026-12-01 | fix(mobile): shared components for phones and tablets | 14 files changed, 263 insertions(+), 33 deletions(-) |
| 4f2dc22 | 2026-12-01 | fix(mobile): global foundation for phones and tablets | 5 files changed, 56 insertions(+), 4 deletions(-) |
| 565664e | 2026-11-30 | test(calendar): answer the row-save call in the working-copy test mock | 1 file changed, 1 insertion(+) |
| 5805872 | 2026-11-30 | fix(calendar): keep the working copy across a late grid load; docs for the upload workspace | 5 files changed, 325 insertions(+), 190 deletions(-) |
| c74a3c2 | 2026-11-30 | feat(calendar): Print Poster, template detail columns, individual workflow, job-role warnings | 25 files changed, 377 insertions(+), 998 deletions(-) |
| aabff32 | 2026-11-30 | feat(calendar): quick fixes for past and close posting dates, pre-submit warning | 4 files changed, 287 insertions(+) |
| d34b711 | 2026-11-30 | feat(calendar): working copy for uploads and unsaved rows, with live checks | 13 files changed, 1436 insertions(+), 53 deletions(-) |
| 0584eb9 | 2026-11-30 | feat(calendar): one shared plan-row validator, IST dates, deadlines never in the past | 17 files changed, 1702 insertions(+), 799 deletions(-) |
| adf9f20 | 2026-11-30 | docs: calendar preparation guide | 1 file changed, 538 insertions(+) |
| 95e0828 | 2026-11-30 | fix(storage): split backfill-file-keys into an importable core | 3 files changed, 131 insertions(+), 100 deletions(-) |
| c021b66 | 2026-11-30 | Merge branch 'develop' into feat/bunny-only-storage | — |
| 61fa47b | 2026-11-30 | fix(storage): Bunny-only uploads and one storage key field per file | 25 files changed, 752 insertions(+), 62 deletions(-) |
| 5e76362 | 2026-11-30 | fix(plan-grid): offer workers by job role when they have no work preferences | 6 files changed, 26 insertions(+), 6 deletions(-) |
| d0018f7 | 2026-11-28 | feat(admin): Live Status page with who is online and a recent activity feed | 21 files changed, 1236 insertions(+), 2 deletions(-) |
| 465fce6 | 2026-11-28 | fix(auth): forward /api through a Cloudflare Pages Function (iPhone login) | 7 files changed, 174 insertions(+), 7 deletions(-) |
| bd0160f | 2026-11-28 | fix(web): call the API host directly again (restore login on Cloudflare Pages) | 4 files changed, 11 insertions(+), 10 deletions(-) |
| 3e6cf9e | 2026-11-28 | fix(auth): keep users signed in on Safari/iPhone (first-party login cookie) | 15 files changed, 250 insertions(+), 24 deletions(-) |
| 9d41b43 | 2026-11-28 | fix(auth): ignore spaces at the start and end of passwords | 6 files changed, 88 insertions(+), 14 deletions(-) |
| 132ccc0 | 2026-11-27 | fix(plan-grid): download the Excel template through the API helper | 3 files changed, 122 insertions(+), 4 deletions(-) |
| d61a6b5 | 2026-11-26 | feat: implement calendar planning, team management, and dashboard modules with API and UI components | 34 files changed, 2936 insertions(+), 898 deletions(-) |
| a16de34 | 2026-11-24 | feat(auth): implement temporary password flow and fix CLI script test compatibility | 22 files changed, 958 insertions(+), 329 deletions(-) |
| 0fceec6 | 2026-11-24 | fix(auth): configure cross-site cookies consistently | 4 files changed, 127 insertions(+), 21 deletions(-) |
| 0eb4ef6 | 2026-11-24 | fix(deployment): configure production API and CI validation | 10 files changed, 165 insertions(+), 21 deletions(-) |
| c789ec1 | 2026-11-24 | feat(email): replace Gmail SMTP with Resend email driver and SDK | 9 files changed, 173 insertions(+), 34 deletions(-) |
| 9f216c3 | 2026-11-24 | fix(automation): add pause_reminders to AUTOMATION_RULE_KEYS and resolve Mongoose duplicate status index warning | 3 files changed, 6 insertions(+), 1 deletion(-) |
| 9d0cbb4 | 2026-11-24 | refactor: completely remove Redis and BullMQ; replace with direct async SMTP and node-cron scheduler | 20 files changed, 445 insertions(+), 713 deletions(-) |
| fbdc465 | 2026-11-24 | chore: cleanup dead code, old migrations, and obsolete planning docs for hosting | 28 files changed, 9 insertions(+), 4965 deletions(-) |
| 119e674 | 2026-11-23 | Dashboard KPI cards match the Tracker; dot-matrix loader; profile save fixes | 61 files changed, 1185 insertions(+), 442 deletions(-) |
| 6916348 | 2026-11-23 | Email through Gmail SMTP with branded templates; phone verification by email OTP | 36 files changed, 3209 insertions(+), 557 deletions(-) |
| 29d8697 | 2026-11-23 | feat: implement Bunny.net storage adapter, remove the previous image host, and add migration script (subject paraphrased: the repo guard forbids that name) | 72 files changed, 1864 insertions(+), 519 deletions(-) |
| 131231c | 2026-11-23 | Remove the dev quick sign-in from the login page and the profile menu | 12 files changed, 3 insertions(+), 544 deletions(-) |
| d6e63b5 | 2026-11-23 | Role labels, Viewer role, fresh-database setup script | 162 files changed, 1945 insertions(+), 802 deletions(-) |
| 80d11ca | 2026-11-23 | Fix: grid autofill, import suggestions and owner validation follow the one owner rule | 9 files changed, 168 insertions(+), 33 deletions(-) |
| bb23918 | 2026-11-23 | Fix: notification delete works, unused preferences route removed; owner suggestions follow the owner rule | 6 files changed, 154 insertions(+), 28 deletions(-) |
| 19876fb | 2026-11-23 | Review follow-ups: browser-check fixes and docs/PROGRESS.md | 5 files changed, 42 insertions(+), 4 deletions(-) |
| 4052b02 | 2026-11-22 | Review follow-up 4: tests that prove the rules | 10 files changed, 608 insertions(+), 142 deletions(-) |
| a616c59 | 2026-11-22 | Review follow-up 3: who is told, admins as final fallback, versioned restore, one write per person, own rows, stable poster | 15 files changed, 468 insertions(+), 64 deletions(-) |
| 1096b63 | 2026-11-22 | Review follow-up 2: one owner rule on every path that sets a step's owner | 16 files changed, 348 insertions(+), 33 deletions(-) |
| 84a0f1e | 2026-11-22 | Review follow-up 1: plan row batch decisions claim first, then follow up only the rows won | 7 files changed, 349 insertions(+), 53 deletions(-) |
| b0826e9 | 2026-11-21 | Final access fix: docs/ACCESS.md and docs/PROGRESS.md | 2 files changed, 55 insertions(+), 8 deletions(-) |
| 078a613 | 2026-11-21 | Final access fix 4: tests that prove the rules; test database hygiene | 21 files changed, 2324 insertions(+), 1308 deletions(-) |
| 1457b21 | 2026-11-21 | Final access fix 3 (L1-L4): help routing, 404 for workers, no role names, sign-out only when the session ends | 17 files changed, 255 insertions(+), 71 deletions(-) |
| e73cfeb | 2026-11-21 | Final access fix 2 (M1-M10): routing and races | 27 files changed, 607 insertions(+), 99 deletions(-) |
| d01572b | 2026-11-21 | Final access fix 1 (H1-H3): somebody can always act on every calendar | 11 files changed, 461 insertions(+), 76 deletions(-) |
| 01abf1b | 2026-11-21 | Phase E7: docs/ACCESS.md, CONTEXT and ROLES_AND_FEATURES updated, PROGRESS | 5 files changed, 150 insertions(+), 15 deletions(-) |
| 71f9cbf | 2026-11-21 | Phase E4/E5: cache TTL and rollback tests; local admin recovery script | 3 files changed, 242 insertions(+) |
| 32e481d | 2026-11-21 | Phase E3: one end-to-end test per fixed rule | 2 files changed, 264 insertions(+), 1 deletion(-) |
| daf76cd | 2026-11-21 | Fix: the team performance endpoint no longer lists people's scores side by side (Phase E defect 5) | 2 files changed, 7 insertions(+), 11 deletions(-) |
| 58e7b5e | 2026-11-21 | Phase E2: routing scenarios and exact notification recipients | 1 file changed, 261 insertions(+) |
| 5b52c42 | 2026-11-21 | Fix: revision-flag alerts respect calendar limits; access-request notices use the resolver (Phase E defect 4) | 2 files changed, 10 insertions(+), 8 deletions(-) |
| 433cb3b | 2026-11-21 | Fix: review, pause, help and plan notices reach the fallback when no reviewer is active (Phase E defect 3) | 2 files changed, 7 insertions(+), 4 deletions(-) |
| 2664d00 | 2026-11-21 | Fix: a poster change keeps in-progress Post steps with their owner (Phase E defect 2) | 1 file changed, 6 insertions(+), 5 deletions(-) |
| 3d9b43d | 2026-11-21 | Phase E1: end-to-end permission matrix test | 2 files changed, 266 insertions(+), 4 deletions(-) |
| 88820bc | 2026-11-21 | Fix: nobody approves their own plan (Phase E defect 1) | 8 files changed, 99 insertions(+), 7 deletions(-) |
| a79e3c0 | 2026-11-21 | Access Phase D: Access & Approvals admin page | 16 files changed, 1968 insertions(+), 11 deletions(-) |
| 03cceb9 | 2026-11-21 | PROGRESS: Access Phase C (resolver everywhere, live refresh, fixes, regression) | 1 file changed, 35 insertions(+), 1 deletion(-) |
| 80e27a8 | 2026-11-21 | Access C5: no classifying your own step; overdue escalation to every SM Manager | 8 files changed, 146 insertions(+), 25 deletions(-) |
| 2f38431 | 2026-11-21 | Access C4: live access refresh, resolver-chosen socket rooms, one access-change path | 17 files changed, 586 insertions(+), 50 deletions(-) |
| 02a0aae | 2026-11-21 | Access C3: the web decides by permission, fed by /auth/me | 35 files changed, 430 insertions(+), 252 deletions(-) |
| 909a7ee | 2026-11-21 | Access C2: route guards use catalog v2 keys through the resolver | 14 files changed, 1359 insertions(+), 107 deletions(-) |
| a8e426f | 2026-11-21 | Access C1: API services use the resolver instead of role checks | 45 files changed, 395 insertions(+), 283 deletions(-) |
| 72bd64c | 2026-11-21 | Access Phase B: catalog v2, system roles, WorkflowConfig, resolver, parity | 11 files changed, 1225 insertions(+), 2 deletions(-) |
| 9d41f72 | 2026-11-20 | Quick role sign-in and Switch account (dev only) | 13 files changed, 555 insertions(+), 184 deletions(-) |
| 9aec670 | 2026-11-20 | Quick sign-in build switch: never in a production build; build test always runs | 6 files changed, 105 insertions(+), 25 deletions(-) |
| a10bda3 | 2026-11-20 | Request help modal and help requests; app dialogs and toasts replace browser popups | 47 files changed, 2034 insertions(+), 151 deletions(-) |
| 9912690 | 2026-11-20 | Header: standard search field and one-line Team Chat; quick sign-in switch for builds | 6 files changed, 50 insertions(+), 45 deletions(-) |
| 9c16f2f | 2026-11-20 | Revision request comments carry kind 'revision_request' | 8 files changed, 104 insertions(+), 21 deletions(-) |
| 5a66509 | 2026-11-20 | Owner review: label the revision request; link to it from the bar | 5 files changed, 134 insertions(+), 5 deletions(-) |
| db615cc | 2026-11-20 | PROGRESS: Review Studio for the step owner | 1 file changed, 28 insertions(+), 1 deletion(-) |
| 34cc639 | 2026-11-20 | Owner review (web): "my review" mode in Review Studio; threaded replies | 10 files changed, 712 insertions(+), 75 deletions(-) |
| 20ab89b | 2026-11-20 | Owner review (API): owners read and reply; notifications per comment | 2 files changed, 231 insertions(+), 21 deletions(-) |
| 81b4fdf | 2026-11-20 | PROGRESS: plan grid owner select fix | 1 file changed, 1 insertion(+) |
| e931024 | 2026-11-20 | Plan grid owner select: name and band dot when closed | 2 files changed, 23 insertions(+), 8 deletions(-) |
| 487b2f8 | 2026-11-20 | PROGRESS: Simple workload (step counts) | 1 file changed, 28 insertions(+), 1 deletion(-) |
| e5e771c | 2026-11-20 | Plan grid: owner-cell chips wrap under the select | 1 file changed, 2 insertions(+), 2 deletions(-) |
| 1f5e07f | 2026-11-20 | Simple workload C: screens on step counts; old hours fields removed | 35 files changed, 770 insertions(+), 1408 deletions(-) |
| 45eb18e | 2026-11-19 | Simple workload B: API and suggestions on step counts | 21 files changed, 785 insertions(+), 364 deletions(-) |
| d1ee41a | 2026-11-19 | Simple workload A: shared workloadFor and pickOwner (step counts) | 2 files changed, 347 insertions(+) |
| b2a083e | 2026-11-19 | PROGRESS: Review Hub redesign | 1 file changed, 33 insertions(+), 1 deletion(-) |
| 404aa81 | 2026-11-19 | Review Hub: inbox and timeline; round-4 flags on every revision path | 36 files changed, 1892 insertions(+), 1323 deletions(-) |
| 807ede8 | 2026-11-19 | Published page tests: wait for lazy frames before asserting | 1 file changed, 9 insertions(+), 3 deletions(-) |
| cae88c4 | 2026-11-19 | Hourly job cancels pause requests left pending on moved steps | 3 files changed, 72 insertions(+), 3 deletions(-) |
| 82feae9 | 2026-11-19 | Submitting withdraws a pending pause request | 4 files changed, 91 insertions(+), 2 deletions(-) |
| e1e691e | 2026-11-19 | Pause work with lead approval: progress notes | 1 file changed, 80 insertions(+), 1 deletion(-) |
| 37f8a6c | 2026-11-19 | Pause work with lead approval | 31 files changed, 1929 insertions(+), 42 deletions(-) |
| 03d2f95 | 2026-11-19 | Published cards: fixed media box, equal heights, one Open original | 3 files changed, 226 insertions(+), 69 deletions(-) |
| 2ce5957 | 2026-11-19 | Generic PATCH refuses publishedUrl: use Edit live link | 2 files changed, 43 insertions(+), 18 deletions(-) |
| 0587895 | 2026-11-19 | Published page live view fixes: progress notes | 1 file changed, 49 insertions(+), 1 deletion(-) |
| 82125a6 | 2026-11-19 | Published page: Edit live link, Drive preview, final asset fallback | 12 files changed, 568 insertions(+), 59 deletions(-) |
| c32a1f4 | 2026-11-19 | Published page: progress notes | 1 file changed, 57 insertions(+), 1 deletion(-) |
| 6d58030 | 2026-11-19 | Published page: Open original on every card | 2 files changed, 15 insertions(+) |
| 8fd86bf | 2026-11-19 | Published page: live deliverables showcase | 16 files changed, 1454 insertions(+), 16 deletions(-) |
| 0b69fdc | 2026-11-18 | Phase 13: progress notes | 1 file changed, 31 insertions(+), 1 deletion(-) |
| b3ab683 | 2026-11-18 | Phase 13: approval routing by calendar; plan row Request changes | 35 files changed, 1748 insertions(+), 139 deletions(-) |
| 1760e28 | 2026-11-18 | Phase 12b: PROGRESS entry, test counts, and the role rename in two remaining files | 3 files changed, 53 insertions(+), 21 deletions(-) |
| 34b4139 | 2026-11-18 | Phase 12b: Roles. 7 roles, permission matrix, read-only heads, job-role eligibility, migration script | 209 files changed, 2834 insertions(+), 1761 deletions(-) |
| 3a121ec | 2026-11-12 | PROGRESS: correct the new API test file count (41) | 1 file changed, 1 insertion(+), 1 deletion(-) |
| b9a9cb5 | 2026-11-12 | Phase 12: PROGRESS entry (locked workspaces, link submission, Start rework) and test counts | 1 file changed, 40 insertions(+), 1 deletion(-) |
| 39bfe5e | 2026-11-12 | Lock workspaces; submit every step with Drive links; Start rework | 60 files changed, 2583 insertions(+), 1099 deletions(-) |
| b9a98ba | 2026-11-11 | Workflow cards: a submitted step shows Waiting for approval, not Changes requested | 3 files changed, 34 insertions(+), 3 deletions(-) |
| ae6f808 | 2026-11-10 | Tracker: last initial when owners shown share a first name | 5 files changed, 72 insertions(+), 3 deletions(-) |
| 506a86f | 2026-11-10 | Phase 11: PROGRESS entry (calendar picker, account menu, Tracker) and doc counts | 3 files changed, 27 insertions(+), 11 deletions(-) |
| 54dae0d | 2026-11-10 | Tracker (11c): cleaner rows, one filter bar, filters in the URL | 6 files changed, 1093 insertions(+), 541 deletions(-) |
| e63391a | 2026-11-10 | Tracker (11b): fix the Needs owner and Waiting for approval flags | 2 files changed, 25 insertions(+), 2 deletions(-) |
| 770dc5e | 2026-11-09 | Tracker (11a): shared short date format; month filter by IST publish date | 3 files changed, 110 insertions(+), 9 deletions(-) |
| 2c85e57 | 2026-11-09 | Account menu: standard neutral styles | 2 files changed, 43 insertions(+), 31 deletions(-) |
| 375955d | 2026-11-09 | Create plan: calendar picker matches the Step 2 cards | 2 files changed, 37 insertions(+), 27 deletions(-) |
| 3c7340f | 2026-11-09 | Phase 10: PROGRESS entry, CONTEXT workflow and calendar notes, doc counts | 3 files changed, 30 insertions(+), 11 deletions(-) |
| d5b2672 | 2026-11-09 | Row workflows (10b): grid, row panel, labels and "From the plan" | 12 files changed, 390 insertions(+), 92 deletions(-) |
| b9c444a | 2026-11-09 | Calendars: rename to SM Calendar, Sales Calendar, Ads Calendar, Academics & Management Calendar | 4 files changed, 15 insertions(+), 15 deletions(-) |
| 5161b7b | 2026-11-09 | Row workflows (10a): shared rules, API, Excel and "From the plan" | 15 files changed, 574 insertions(+), 44 deletions(-) |
| cba1979 | 2026-11-09 | Plan rows: delete until work starts, from the grid and the side panel | 7 files changed, 405 insertions(+), 30 deletions(-) |
| 9ab848f | 2026-11-09 | Plans tab: remove the unused posting time from the Individual Work row form | 2 files changed, 25 insertions(+), 32 deletions(-) |
| d2999d8 | 2026-11-09 | Plan grid: remove the unused Publish time field from the row panel | 2 files changed, 7 insertions(+), 10 deletions(-) |
| f4d720b | 2026-11-09 | Plan upload: unreadable Excel files return 400 instead of 500 | 2 files changed, 146 insertions(+), 21 deletions(-) |
| e382850 | 2026-11-09 | Phase 9: PROGRESS entry, CONTEXT seed notes and doc counts | 3 files changed, 33 insertions(+), 12 deletions(-) |
| 5945fc0 | 2026-11-09 | Phase 9b: password guard test no longer names a password | 1 file changed, 12 insertions(+), 2 deletions(-) |
| b556708 | 2026-11-09 | Phase 9a: reset script with safety guards, env-only seed passwords, quick sign-in by role | 9 files changed, 599 insertions(+), 388 deletions(-) |
| 003dd57 | 2026-11-09 | Phase 8: PROGRESS entry and doc counts (browser test 41/41, clean-worktree gate) | 3 files changed, 30 insertions(+), 11 deletions(-) |
| 7d76e9a | 2026-11-09 | Phase 8d: profile report print layout one chart per row; singular revision round | 2 files changed, 4 insertions(+), 4 deletions(-) |
| 39e14b4 | 2026-11-09 | Phase 8c: profile KPI cards, charts, Creative Head Reviews tab, PDF and CSV report | 8 files changed, 731 insertions(+), 4 deletions(-) |
| 8b96687 | 2026-11-08 | Phase 8b: profile KPI and report endpoints; profile figure fixes | 10 files changed, 715 insertions(+), 80 deletions(-) |
| 83f0988 | 2026-11-08 | Phase 8a: shared profile period, review, reviewer and queue helpers | 2 files changed, 251 insertions(+), 1 deletion(-) |
| 3dae1d5 | 2026-11-08 | Phase 7 close-out: overdue notice, revision flag, Normal/Urgent priority | 25 files changed, 509 insertions(+), 184 deletions(-) |
| 633703e | 2026-11-08 | Phase 7: PROGRESS entry and doc counts (browser test 49/49, clean-worktree gate) | 3 files changed, 71 insertions(+), 28 deletions(-) |
| f3ac77a | 2026-11-08 | Phase 7g: profile overdue and blocked counts; on-time rate by the new rule | 3 files changed, 161 insertions(+), 23 deletions(-) |
| 3a07bf3 | 2026-11-08 | Phase 7f: time labels and filters on Tracker, Work Items, My Work, Work Detail and the profile Work tab | 10 files changed, 337 insertions(+), 44 deletions(-) |
| 20885c6 | 2026-11-08 | Phase 7e: remove report definitions, generation, scheduling, HTML export and the automation API | 17 files changed, 125 insertions(+), 1753 deletions(-) |
| c49212f | 2026-11-08 | Phase 7d: Reports page with 5 live reports, CSV and print layout; Project KPI page | 11 files changed, 1130 insertions(+), 787 deletions(-) |
| 4afd138 | 2026-11-08 | Phase 7c: live reports API and Project KPI endpoint | 6 files changed, 818 insertions(+) |
| 745fcbd | 2026-11-08 | Phase 7b: retire the report-email jobs; startup never deletes or edits rule records | 7 files changed, 169 insertions(+), 104 deletions(-) |
| 71f6a57 | 2026-11-08 | Phase 7a: shared IST time labels and project KPI calculations | 2 files changed, 458 insertions(+), 3 deletions(-) |
| 669a271 | 2026-11-08 | Phase 6: PROGRESS entry (browser test 40/40, clean-worktree gate, real DB unchanged) | 1 file changed, 40 insertions(+), 1 deletion(-) |
| 3cd4726 | 2026-11-08 | Phase 6g: test counts and outdated statuses in CONTEXT, WORKSPACES and PROGRESS | 3 files changed, 28 insertions(+), 21 deletions(-) |
| 47dc987 | 2026-11-08 | Phase 6f: executive My Work redirect, fallback text, chat, roles, work time | 9 files changed, 277 insertions(+), 17 deletions(-) |
| b6e9096 | 2026-11-08 | Phase 6e: plan delete until work starts, validate the piece before posting | 5 files changed, 250 insertions(+), 19 deletions(-) |
| ea23f19 | 2026-11-08 | Phase 6d: content piece read, approved output on Work Detail, Shoot heading | 11 files changed, 233 insertions(+), 22 deletions(-) |
| 2cbec11 | 2026-11-08 | phase 6c: reopen a finished review step, pausing later steps until it is approved again | 8 files changed, 406 insertions(+), 4 deletions(-) |
| dd87c5f | 2026-11-08 | phase 6b: resolve blockers from My Work and Work Detail | 12 files changed, 358 insertions(+), 26 deletions(-) |
| 3d544e5 | 2026-11-08 | phase 6a: stable route test, test-only JWT secrets, anchored uploads ignore | 3 files changed, 24 insertions(+), 5 deletions(-) |
| abe658d | 2026-11-08 | phase 5d: move caption and hashtags from the script to the Post step | 22 files changed, 486 insertions(+), 401 deletions(-) |
| 23630eb | 2026-11-07 | phase 5c: show handed-over assets and accept Drive links in every workspace | 17 files changed, 682 insertions(+), 134 deletions(-) |
| ca01bd7 | 2026-11-07 | phase 5b: hand approved outputs to the next step, and notify design handover | 10 files changed, 545 insertions(+) |
| a90692d | 2026-11-07 | phase 5a: save outputs only as app uploads or Google Drive links | 16 files changed, 375 insertions(+), 63 deletions(-) |
| baf8dbd | 2026-11-07 | phase 4e: scope reports, team-only digest, safe metadata and clip file cleanup | 10 files changed, 529 insertions(+), 171 deletions(-) |
| 74598d1 | 2026-11-07 | phase 4d: check socket access and keep contact details out of live events | 12 files changed, 421 insertions(+), 81 deletions(-) |
| 69f290b | 2026-11-07 | phase 4b: keep login tokens only in httpOnly cookies | 11 files changed, 412 insertions(+), 165 deletions(-) |
| 208f884 | 2026-11-07 | phase 4a: make uploads, chat links and report HTML safe | 17 files changed, 795 insertions(+), 72 deletions(-) |
| 55b3691 | 2026-11-07 | phase 3.5 group 14: record final counts and the Sentry removal in progress notes | 1 file changed, 686 insertions(+) |
| 3acb0eb | 2026-11-07 | phase 3.5 group 13: replace hard-coded login helpers with dev-only quick sign-in | 5 files changed, 142 insertions(+), 143 deletions(-) |
| 174d7a8 | 2026-11-07 | phase 3.5 group 12: retheme chat, settings and account screens | 14 files changed, 1687 insertions(+), 1450 deletions(-) |
| aa52f41 | 2026-11-07 | phase 3.5 group 11: retheme team and reports, and restore admin account actions | 11 files changed, 1638 insertions(+), 703 deletions(-) |
| 52587e7 | 2026-11-06 | phase 3.5 group 10: retheme Writing Studio | 7 files changed, 582 insertions(+), 408 deletions(-) |
| 699c07c | 2026-11-06 | phase 3.5 group 9: retheme production workspaces | 13 files changed, 991 insertions(+), 717 deletions(-) |
| 8620857 | 2026-11-06 | phase 3.5 group 8: retheme review screens and limit root causes to the canonical 7 | 21 files changed, 1965 insertions(+), 1206 deletions(-) |
| 092fc78 | 2026-11-06 | phase 3.5 group 7: add the plan grid screens | 16 files changed, 3601 insertions(+), 589 deletions(-) |
| 3edfc8b | 2026-11-06 | phase 3.5 group 6: retheme work and planning screens | 10 files changed, 1636 insertions(+), 1502 deletions(-) |
| fe5062a | 2026-11-06 | phase 3.5 group 5: add the UI foundation | 8 files changed, 645 insertions(+), 227 deletions(-) |
| eb2b102 | 2026-11-06 | phase 3.5 group 4: add the plan grid API | 11 files changed, 2422 insertions(+), 67 deletions(-) |
| af960a2 | 2026-11-06 | phase 3.5 group 3: add step times, individual work and department data to the API | 7 files changed, 380 insertions(+), 9 deletions(-) |
| 0962ddf | 2026-11-06 | phase 3.5 group 2: hide leadership pages and team records from team members | 7 files changed, 209 insertions(+), 9 deletions(-) |
| 422cd76 | 2026-11-06 | phase 3.5 group 1: remove Sentry and handle API restarts | 14 files changed, 123 insertions(+), 117 deletions(-) |
| 0f18313 | 2026-11-06 | fix: enforce deliverable access boundaries across the API and screens | 34 files changed, 1354 insertions(+), 130 deletions(-) |
| 17f0319 | 2026-11-06 | fix: close out review decisions, send-back flow and round timing | 13 files changed, 313 insertions(+), 60 deletions(-) |
| c79dbbe | 2026-11-06 | fix: make every review decision apply to the latest submitted version | 23 files changed, 1853 insertions(+), 587 deletions(-) |
| 9c4748d | 2026-11-06 | fix(api): enforce ownership on PATCH /api/work/:id | 5 files changed, 368 insertions(+), 2 deletions(-) |
| 642a5df | 2026-11-04 | feat(web): UI retheme phases UI-1 and UI-2 (rollback point) | 31 files changed, 1203 insertions(+), 519 deletions(-) |
| 6a56d3a | 2026-11-03 | docs: remove outdated root duplicates of docs/ files | 2 files changed, 927 deletions(-) |
| 11ed385 | 2026-11-03 | chore(web): remove unrouted pages and duplicate logo asset | 3 files changed, 1827 deletions(-) |
| 6319a5e | 2026-11-03 | chore(api): remove unreferenced modules | 3 files changed, 214 deletions(-) |
| 54b194b | 2026-11-03 | feat: initial implementation of api backend application and tests(Commit before cleanup) | 252 files changed, 70491 insertions(+), 5612 deletions(-) |

---

## 2. Doc-vs-code mismatches

The four documents named in the brief were last changed on: `CONTEXT.md` 24 Nov (`9d0cbb4`), `WORKFLOW.md` 23 Nov (`d6e63b5`), `WORKSPACES.md` 24 Nov (`9d0cbb4`), `PROGRESS.md` 1 Dec (`31f330f`, mobile section only; its newest feature entry is from 23 Nov). File:line references on the doc side point at the doc; on the code side at the source.

### 2.1 `docs/CONTEXT.md`

| # | Doc says (line) | Code does | Code reference |
|---|---|---|---|
| C1 | 1765 tests in 118 files (API 1427/71, web 338/47) (L6–8) | See §0 for today's numbers. | §0 |
| C2 | "Current as of 10 November 2026 (after Phase 11)" (L3) | Phases 12–13, Access B–E, Viewer, storage, email, hosting and calendar work came later. | §1 |
| C3 | Phone verified by 6-digit **SMS** OTP (L53) | The code goes by email; `PHONE_OTP_CHANNEL=sms` is refused at startup. Verification is **switched off**: `PHONE_VERIFICATION_REQUIRED = false`, the number is saved unverified. | `apps/api/src/config/env.js:40`, `:84`; `packages/shared/src/index.ts:1285` |
| C4 | Edit only needs a Google Drive / Docs source link (L90) | Any `https` link or an app upload. | `packages/shared/src/index.ts` `isWebLink`, `isAllowedOutputUrl`, `sourceVideoLinkError` |
| C5 | 15 types = Reel + Static Post, Carousel Post, Story, Cover Image, Thumbnail, Meta Ads Creative, Class Announcement, … (L91) | The 15 types are Reel, Static Post, Carousel Post, Story, Poster (shown "Print Poster"), Brochure, Flyer, Banner, Standee, Certificate, ID Card, Presentation, Newsletter, Merchandise, Other. The older names survive only as legacy aliases. | `packages/shared/src/index.ts:1716` (`DELIVERABLE_TYPES_CONFIG`), `:1752` (legacy list) |
| C6 | Autofill: step preference, workload under 85 %, fewest revisions in 90 days, earliest availability (L100) | One owner rule: eligible (job role ∩ preferences; Post = this calendar's posters), then fewest steps due in the target week, then fewest in progress, then name. Nobody is excluded for load; an over-limit pick carries a warning. Default limit 4 active steps. | `packages/shared/src/index.ts` `pickOwner` (`:4666`), `DEFAULT_ACTIVE_STEP_LIMIT` `:4519` |
| C7 | Role workspaces (Writing Studio, Shoot clip upload, Edit/Design upload, Post workspace with required caption) described as the way work is done (L114–119) | `WORKSPACES_LOCKED = true`: workspace screens show a locked page, workspace-only writes are refused, and every non-Post step is submitted with links (`POST /api/work-items/:id/submit-link`). | `packages/shared/src/index.ts:892`; `apps/api/src/lib/workspaceLock.js:10`; `apps/api/src/modules/submissions/service.js:434` |
| C8 | (No mention) | Approved plan rows can be edited, with their steps kept in sync (since `e5ae1dd`). | §3b.4 |

### 2.2 `docs/WORKFLOW.md`

| # | Doc says (section / line) | Code does | Code reference |
|---|---|---|---|
| W1 | Owner suggestion: active `executive` with the stage in `workPreferences`; workload < 85 %; default stage hours; ranking by workload %, revisions, availability (§4.1, L110–133) | Same as C6. Post steps are owned by SM Managers who post on that calendar. Default stage hours exist but are internal only. | `pickOwner`; `effectiveStepsFor` (`packages/shared/src/index.ts:279`); `apps/api/src/modules/workItems/ownerRule.js` |
| W2 | Required fields include `forTeam` (§5.1 #1) | No `forTeam` field. A row's calendar is its plan's calendar; it cannot move alone (`ROW_CALENDAR_CHANGE`). | `packages/shared/src/planRows.ts:709` (`validatePlanRows`); `apps/api/src/modules/calendar/plan.service.js:680`, `:732` (`ROW_CALENDAR_CHANGE`) |
| W3 | Missing source video = link blank (§5.1 #6) | Blank **or** not an app upload / `https` link (`MISSING_SOURCE_VIDEO`). | `planRows.ts` (source video check in `validatePlanRows`) |
| W4 | Invalid owner = not an active `executive` or missing the work preference (§5.1 #8) | The owner rule: active, job role allows the step, preferences narrow it, Post = calendar posters. | `planRows.ts:193` `ownerProblemFor`; `apps/api/src/modules/workItems/ownerRule.js` |
| W5 | Review action "Reject Whole Plan" (§6.2 #4) | `reject` is retired (400). The whole-plan send-back is `request_changes_all`; other actions `approve_all`, `approve_selected`, `request_changes`. | `apps/api/src/modules/calendar/plan.service.js:1394` (`reviewPlan`) |
| W6 | "Approved rows remain locked and untouched" (§6.3); Topic and Type immutable after approval (§7.1) | Approved rows are editable by planners and the calendar's approvers. Topic, details, owners, deadlines and publish date sync to the steps; type/workflow can change only while no step has started (steps are then replaced). | `apps/api/src/modules/calendar/planGrid.service.js` (`approvedRowBaseline`, `checkApprovedEdit`, `applyApprovedEdit`); `plan.service.js:670` |
| W7 | Mid-flight changes alert "the affected worker and the Creative Manager" (§7.1) | Owner change → new owner (and previous owner when edited from the plan); deadline change → step owner; detail change → step owners. Heads are notified only when an approved post is deleted. **VERIFY** whether the Tracker reschedule/reassign paths notify the Creative Manager (code found none). | `apps/api/src/modules/calendar/contentPiece.service.js:430`, `:543`, `:597`; `plan.service.js` `notifyHeadsOfDeletedPosts` |
| W8 | Revision Required → "returns to In Progress with vN prefilled" (§8, §8.2) | The step stays `Feedback` with its latest version `changes_requested`; the owner must click **Start rework** (Feedback → In Progress) before resubmitting (`REWORK_NOT_STARTED`). | `apps/api/src/modules/submissions/reviewDecision.js:70`, `:83`, `:88` |
| W9 | Typed submissions from workspaces; uploads up to 500 MB (§8.1, §13.1) | Workspaces locked (C7); steps submitted with links; Design may send several links (max 20). | `packages/shared/src/index.ts:892`, `:895` `MAX_SUBMIT_LINKS`, `stepAllowsManyLinks` |
| W10 | Review Studio for `creative_lead`, `admin` (§13.1) | Decisions are routed by calendar: Marketing Growth Manager decides Ads, Creative Manager the other calendars, Admin all (backup), editable per calendar in WorkflowConfig. Nobody decides on their own work. | `packages/shared/src/index.ts:84` (`decisionCalendarsFor`); `apps/api/src/modules/accessConfig/workflowConfig.model.js:48` |
| W11 | At Risk = due within 2 days and Not Started / Pending / Blocked (§9) | `AT_RISK_DAYS = 3`; any unfinished, unlocked step not waiting for review and not already overdue, due in 0–2 days. | `packages/shared/src/index.ts:5127`, `:5161` |
| W12 | Inactivity reminder notifies the owner on day 3 and the SM Manager on day 4 (§10) | `todo_escalation` (daily 09:00 IST) notifies the **owner only**, for steps in `Not Started`, `In Progress` or `Pending` whose `updatedAt` is older than 3 days. Steps in `Feedback` are not included. | `apps/api/src/modules/automation/runner.js:275` |
| W13 | 7 root causes incl. Skill gap, Feedback inconsistency, Excessive scope change, Client/business requirement changed (§11.2) | Canonical list: Brief unclear, Creative direction unclear, Technical error, Brand guideline deviation, Scope change, Approval delay, Other (+ legacy values accepted on old records). | `packages/shared/src/index.ts:653` |
| W14 | Import template: 24 columns; owners matched by registered email (§12) | Template = the 18 grid columns + extra + detail columns (`PLAN_TEMPLATE_HEADERS`). New files match owners by exact name; older files with owner emails still work. | `packages/shared/src/index.ts:3768`; `apps/api/src/modules/calendar/planGrid.service.js` (`fileToGridRows`) |

### 2.3 `docs/WORKSPACES.md`

| # | Doc says (line) | Code does | Code reference |
|---|---|---|---|
| S1 | 1765/1765 tests, after Phase 11 (L6) | See §0. | §0 |
| S2 | "replaced by 7 roles" (L9, L16) | 8 roles (Viewer added). | `packages/shared/src/index.ts:13` (`ROLE_KEYS`), `:4840` (`SYSTEM_ROLES`) |
| S3 | Workspace features (clip upload ≤ 500 MB, master cut upload, design dimension checks, Post workspace) as live | Locked (C7). The documented behaviour stays in code behind the switch. | `packages/shared/src/index.ts:892` |
| S4 | "nodemailer-style mailer adapter" (L70) | Drivers `console` / `smtp` / `resend`. | `apps/api/src/config/env.js:30`; `apps/api/src/lib/email/drivers.js` |
| S5 | Mobile SMS OTP (§5.2, L409–420) | Email OTP, currently switched off (C3). | as C3 |
| S6 | Report-email jobs "and their queue schedules are removed at startup" (L520) | No queue at all; retired jobs are no-ops; the scheduler has 5 cron tasks. | `apps/api/src/lib/scheduler.js:13`; `apps/api/src/modules/jobs/processors.js:26`, `:31` |

### 2.4 `docs/PROGRESS.md`

| # | Doc says (line) | Code / repo does | Reference |
|---|---|---|---|
| P1 | Every entry "committed locally, not pushed" | Everything is on `origin/main` and `origin/develop` (`e5ae1dd`). | git |
| P2 | Email: `resend` "refused at startup until it is built"; `RESEND_API_KEY` gone (L35, L60) | Resend driver implemented and the default in `render.yaml`; `RESEND_API_KEY` is a setting again. | `c789ec1`; `apps/api/src/config/env.js:30–31` |
| P3 | BullMQ email jobs with 2 attempts (L37); pause reminders run "in the worker, through BullMQ or its in-memory fallback" (L438) | No BullMQ/Redis. `lib/queue.js` keeps stub exports; email sent directly with retry; reminders run in the API process via `node-cron` (`apps/api/src/worker.js` remains as an optional standalone scheduler). | `9d0cbb4`; `apps/api/src/lib/queue.js`; `apps/api/src/server.js:292` |
| P4 | No entries after 23 Nov (except the mobile notes) | Missing: Redis removal, Resend, Bunny-only storage, Cloudflare proxy / Safari login, temporary passwords, Live Status, calendar preparation (validator, working copy, quick fixes), mobile fixes, approval-creates-steps fix, any-https links, edit-after-approval. | §1 |
| P5 | Phase 12b "migration NOT run" (L641) | **VERIFY** in production whether `apps/api/scripts/migrate-roles.js` was run (code refuses `team_member` with `403 ROLE_MIGRATION_PENDING`). | — |

---

## 3a. API routes

237 route definitions (each listed once, under its main `/api` mount; aliases below). Guards: `[router]` = applied with `router.use(...)` to the whole router; others are per-route. `authenticate` = signed-in session (`apps/api/src/middleware/auth.js`). `requirePermission(k)` / `requireAnyPermission(...)` ask the shared resolver (`apps/api/src/middleware/requirePermission.js`). Routes added by `attachWorkItemSubmissionRoutes` / `attachWorkItemMediaRoutes` (defined in `submissions/routes.js` and `media/routes.js`) live on the work-items router and inherit its `[router] authenticate`. Many services check more (ownership, calendar, read-only role); those checks are in the handlers, not listed here. R6 removed ten report routes (the Phase 7 live reports and project KPIs, the profile Performance and report endpoints, the people performance endpoints); they answer 404 and their row numbers are left as gaps.

**Edit requests (2 Dec, after `072376d`).** Only the SM Manager edits plan rows: `editsPlans` = `calendar.plan` and not `calendar.approve` (`apps/api/src/lib/roleAccess.js:43`), so approvers and Admin get 403 from the services even where the route guard admits them. A change to an approved row (any route below) is stored as `ContentPiece.pendingEdit` with a required reason (`REASON_REQUIRED`, at least 10 characters) and applied only when the calendar's approver approves it (`apps/api/src/modules/calendar/editRequest.service.js`). Routes and guards changed:

| Route | Guard now | Behaviour now (file:line) |
|---|---|---|
| `POST /api/calendar-plans/grid/rows` | `requirePermission('calendar.plan')` (was `requireAnyPermission('calendar.plan','calendar.approve')`) | `saveGridRows` `apps/api/src/modules/calendar/planGrid.service.js:755`: non-editors 403; approved rows → request (202, `status: edit_requested`) |
| `PATCH /api/calendar-plans/:id/rows/:rowId` | `requirePermission('calendar.plan')` (was `requireAnyPermission(…, 'calendar.approve')`) | `updateRow` `plan.service.js:711` → `updateApprovedRow` `:668` (request) |
| `POST /api/calendar-plans/:id/rows/:rowId/edit-request/decision` (new) | `requirePermission('calendar.approve')` | `decideRowEdit` `editRequest.service.js:213`: `approve` (atomic claim, stale check `EDIT_REQUEST_STALE`, started-work lock, validator) or `request_changes` (comment required, `COMMENT_REQUIRED`) |
| `DELETE /api/calendar-plans/:id/rows/:rowId/edit-request` (new) | `requirePermission('calendar.plan')` | `withdrawRowEdit` `editRequest.service.js:321` (SM Manager only) |
| `DELETE /api/calendar-plans/:id/rows/:rowId` | unchanged (`calendar.plan`) | `deleteRow` `plan.service.js:829`: SM Manager only; approved row → delete request (reason; `EDIT_REQUEST_OPEN` while an edit request waits); approved → `performRowDelete` `:873` |
| `DELETE /api/calendar-plans/:id` | unchanged | `deletePlan` `plan.service.js:1709`: SM Manager only; `409 PLAN_HAS_APPROVED_ROWS` when the plan has approved rows |
| `PATCH /api/calendar-plans/:id/calendar` | unchanged (`calendar.plan`) | `movePlanCalendar` `plan.service.js:1843`: SM Manager only; a plan with approved rows → `CalendarPlan.pendingMove` request; approved → `performPlanMove` `:1867` |
| `POST /api/calendar-plans/:id/move-request/decision` (new) | `requirePermission('calendar.approve')` | `decidePlanMove` `editRequest.service.js:442` |
| `DELETE /api/calendar-plans/:id/move-request` (new) | `requirePermission('calendar.plan')` | `withdrawPlanMove` `editRequest.service.js:506` |
| `POST /api/calendar-plans/grid/upload`, `POST …/working-copy/save-ready` | unchanged | SM Manager only (`uploadGridFile` / `saveReadyRows`); they only add rows, never change approved ones |
| `POST /api/calendar-plans/:id/rows` | unchanged | `addRowsToPlan`: SM Manager only |
| `PATCH /api/content-pieces/:id/reassign` | `requirePermission('calendar.plan')` (was `assignment.override`) | `approvedPostFor` `apps/api/src/modules/calendar/contentPiece.controller.js:15`: non-editors 403; approved post → request (202) via `requestRowCellsEdit` `editRequest.service.js:340` |
| `PATCH /api/content-pieces/:id/reschedule`, `…/deadline` | unchanged (`calendar.plan`) | same controller gate; request (202) |
| `PATCH /api/content-pieces/:id/stages/:stageKey/skip` | unchanged (`calendar.plan`) | request (202) via `requestStepSkip` `editRequest.service.js:372`; the path also accepts the step id |
| `POST /api/content-pieces/assign`, `/confirm-assignments` | unchanged (`assignment.override`) | `assignStages` `contentPiece.service.js:355`: approved posts SM Manager only (403 otherwise); changing an existing owner → request; filling an empty owner applies at once |
| `POST /api/team/:id/reassign` | unchanged (`assignment.override`) | `reassignSteps` `apps/api/src/modules/team/service.js:987`: approved posts' steps → one request per post (reason); started steps kept (`STEP_STARTED` when chosen explicitly); approvers/Admin 403 for those steps |
| `PATCH /api/work/:id` | unchanged | `assertPlanStepPatch` `apps/api/src/modules/workItems/service.js:425`: on an approved post's step, `ownerId`/`deadline`/`dueDate`/`isSkipped`/`stageKey`/`stageOrder`/`contentPieceId` → SM Manager `409 USE_PLAN_EDIT_REQUEST` (except filling an empty owner), others 403 |

**Follow-up (3 Dec).**
- **One response shape.** Every route above that can create a request answers `{ editRequested: true, request: {...} }` when it stored one, and `{ editRequested: false, ... }` when the change applied at once (`requested()`, `editRequest.service.js:63`). `POST grid/rows` adds `editRequested`, `request` and `requests` beside its per-row results. `/assign` returns `{ editRequested, request, requests, assigned }`. Team reassign adds `editRequested` and `request`.
- **Decisions name a version.** Both decision routes validate `editRequestDecisionSchema` (`packages/shared/src/index.ts:2174`): `action`, optional `comment`, and a required integer `requestVersion`.
  - The claim matches `{ _id, status: 'pending', version: requestVersion }` (`editRequest.service.js:228` rows, `:458` moves).
  - A request changed since the approver opened it gets `409 EDIT_REQUEST_CHANGED`.
  - `pendingEdit.version` and `pendingMove.version` are bumped on every store (merge, resubmit or new request). A row's last version is kept in `ContentPiece.editRequestSeq` (and `CalendarPlan.moveRequestSeq`), so a version is never reused, even after a withdraw.
- **Move requests.** The source (current) calendar's approver decides, unchanged. The target calendar's approvers are told only when the move is applied (`performPlanMove`).
- **API-only routes.** `PATCH /api/content-pieces/:id/reassign` and `/:id/deadline` have no web caller. They are guarded and behave as described above.


Also: `GET /api/dev/emails` (email previews) is mounted by `mountDevRoutes` only when `NODE_ENV` is not `production` (`apps/api/src/modules/dev/routes.js:19`; `apps/api/src/server.js:270`). The root 404 handler is at `apps/api/src/server.js:276`, the error handler at `:286`. Static `/uploads` and `/api/uploads/files` serve local files only when `STORAGE_DRIVER=local` (`apps/api/src/server.js:232–237`).

| # | Method | Path | Guards (router-level first) | Route defined | Handler |
|---|---|---|---|---|---|
| 1 | GET | `/api/access-admin/people` | [router] authenticate; [router] requirePermission('settings.access.manage') | apps/api/src/modules/accessConfig/accessAdmin.routes.js:14 | inline at apps/api/src/modules/accessConfig/accessAdmin.routes.js:14 |
| 2 | POST | `/api/access-admin/people/:id/preview` | [router] authenticate; [router] requirePermission('settings.access.manage') | apps/api/src/modules/accessConfig/accessAdmin.routes.js:17 | inline at apps/api/src/modules/accessConfig/accessAdmin.routes.js:17 |
| 3 | PATCH | `/api/access-admin/people/:id` | [router] authenticate; [router] requirePermission('settings.access.manage') | apps/api/src/modules/accessConfig/accessAdmin.routes.js:20 | inline at apps/api/src/modules/accessConfig/accessAdmin.routes.js:20 |
| 4 | GET | `/api/access-admin/calendars` | [router] authenticate; [router] requirePermission('settings.access.manage') | apps/api/src/modules/accessConfig/accessAdmin.routes.js:24 | inline at apps/api/src/modules/accessConfig/accessAdmin.routes.js:24 |
| 5 | POST | `/api/access-admin/calendars/:calendar/preview` | [router] authenticate; [router] requirePermission('settings.access.manage') | apps/api/src/modules/accessConfig/accessAdmin.routes.js:27 | inline at apps/api/src/modules/accessConfig/accessAdmin.routes.js:27 |
| 6 | PUT | `/api/access-admin/calendars/:calendar` | [router] authenticate; [router] requirePermission('settings.access.manage') | apps/api/src/modules/accessConfig/accessAdmin.routes.js:30 | inline at apps/api/src/modules/accessConfig/accessAdmin.routes.js:30 |
| 7 | GET | `/api/access-admin/history` | [router] authenticate; [router] requirePermission('settings.access.manage') | apps/api/src/modules/accessConfig/accessAdmin.routes.js:34 | inline at apps/api/src/modules/accessConfig/accessAdmin.routes.js:34 |
| 8 | POST | `/api/access-admin/history/:id/restore` | [router] authenticate; [router] requirePermission('settings.access.manage') | apps/api/src/modules/accessConfig/accessAdmin.routes.js:37 | inline at apps/api/src/modules/accessConfig/accessAdmin.routes.js:37 |
| 9 | GET | `/api/access-admin/role-guide` | [router] authenticate; [router] requirePermission('settings.access.manage') | apps/api/src/modules/accessConfig/accessAdmin.routes.js:41 | inline at apps/api/src/modules/accessConfig/accessAdmin.routes.js:41 |
| 10 | GET | `/api/admin/access-requests` | [router] authenticate; [router] requirePermission('user.approve') | apps/api/src/modules/access/routes.js:13 | apps/api/src/modules/access/controller.js:16 `listRequests` |
| 11 | PATCH | `/api/admin/access-requests/:id/approve` | [router] authenticate; [router] requirePermission('user.approve'); validate(accessRequestReviewSchema) | apps/api/src/modules/access/routes.js:14 | apps/api/src/modules/access/controller.js:25 `approveRequest` |
| 12 | POST | `/api/admin/access-requests/:id/approve` | [router] authenticate; [router] requirePermission('user.approve'); validate(accessRequestReviewSchema) | apps/api/src/modules/access/routes.js:15 | apps/api/src/modules/access/controller.js:25 `approveRequest` |
| 13 | PATCH | `/api/admin/access-requests/:id/reject` | [router] authenticate; [router] requirePermission('user.approve') | apps/api/src/modules/access/routes.js:16 | apps/api/src/modules/access/controller.js:47 `rejectRequest` |
| 14 | POST | `/api/admin/access-requests/:id/reject` | [router] authenticate; [router] requirePermission('user.approve') | apps/api/src/modules/access/routes.js:17 | apps/api/src/modules/access/controller.js:47 `rejectRequest` |
| 15 | PATCH | `/api/admin/access-requests/:id/info` | [router] authenticate; [router] requirePermission('user.approve') | apps/api/src/modules/access/routes.js:18 | apps/api/src/modules/access/controller.js:65 `requestInfo` |
| 16 | POST | `/api/admin/access-requests/bulk-approve` | [router] authenticate; [router] requirePermission('user.approve') | apps/api/src/modules/access/routes.js:19 | apps/api/src/modules/access/controller.js:83 `bulkApproveRequests` |
| 17 | POST | `/api/assignment/recommend` | [router] authenticate; requireAnyPermission('work.create', 'work.request'); validate(assignmentRecommendSchema) | apps/api/src/modules/assignment/routes.js:13 | apps/api/src/modules/assignment/controller.js:3 `getRecommendation` |
| 18 | POST | `/api/assignment/override` | [router] authenticate; requirePermission('assignment.override'); validate(assignmentOverrideSchema) | apps/api/src/modules/assignment/routes.js:21 | apps/api/src/modules/assignment/controller.js:15 `recordOverride` |
| 19 | GET | `/api/assignment/overrides` | [router] authenticate; requireAnyPermission('assignment.override', 'assignment.view') | apps/api/src/modules/assignment/routes.js:28 | apps/api/src/modules/assignment/controller.js:28 `listOverrides` |
| 20 | POST | `/api/auth/login` | authLimiter; validate(loginSchema) | apps/api/src/modules/auth/routes.js:61 | apps/api/src/modules/auth/controller.js:30 `login` |
| 21 | POST | `/api/auth/refresh` | — | apps/api/src/modules/auth/routes.js:62 | apps/api/src/modules/auth/controller.js:60 `refresh` |
| 22 | POST | `/api/auth/logout` | authenticate | apps/api/src/modules/auth/routes.js:63 | apps/api/src/modules/auth/controller.js:87 `logout` |
| 23 | GET | `/api/auth/me` | authenticate | apps/api/src/modules/auth/routes.js:64 | apps/api/src/modules/auth/controller.js:110 `me` |
| 24 | GET | `/api/auth/direct-token` | authenticate | apps/api/src/modules/auth/routes.js:66 | apps/api/src/modules/auth/controller.js:14 `directToken` |
| 25 | POST | `/api/auth/request-access` | requestAccessLimiter; validate(requestAccessSchema) | apps/api/src/modules/auth/routes.js:67 | apps/api/src/modules/access/controller.js:3 `submitRequest` |
| 26 | GET | `/api/auth/verify-token` | — | apps/api/src/modules/auth/routes.js:73 | apps/api/src/modules/auth/controller.js:162 `verifyToken` |
| 27 | POST | `/api/auth/set-password` | validate(setPasswordSchema) | apps/api/src/modules/auth/routes.js:77 | apps/api/src/modules/auth/controller.js:172 `setPassword` |
| 28 | POST | `/api/auth/change-password` | authenticate; validate(changePasswordSchema) | apps/api/src/modules/auth/routes.js:82 | apps/api/src/modules/auth/controller.js:195 `changePassword` |
| 29 | POST | `/api/auth/forgot-password` | forgotPasswordLimiter | apps/api/src/modules/auth/routes.js:88 | apps/api/src/modules/auth/controller.js:186 `forgotPassword` |
| 30 | POST | `/api/blockers` | [router] authenticate; requireAnyPermission('work.request', 'work.update.own') | apps/api/src/modules/blockers/routes.js:11 | apps/api/src/modules/blockers/controller.js:4 `createBlocker` |
| 31 | GET | `/api/blockers` | [router] authenticate; requireAnyPermission('work.request', 'work.update.own', 'work.view_all') | apps/api/src/modules/blockers/routes.js:12 | apps/api/src/modules/blockers/controller.js:35 `listBlockers` |
| 32 | PATCH | `/api/blockers/:id/resolve` | [router] authenticate; requireAnyPermission('work.request', 'work.update.own'); requireBlockerAccess | apps/api/src/modules/blockers/routes.js:13 | apps/api/src/modules/blockers/controller.js:14 `resolveBlocker` |
| 33 | POST | `/api/blockers/:id/notify` | [router] authenticate; requireAnyPermission('work.request', 'work.update.own'); requireBlockerAccess | apps/api/src/modules/blockers/routes.js:14 | apps/api/src/modules/blockers/controller.js:25 `notifyDependencyOwner` |
| 34 | GET | `/api/content-pieces` | [router] authenticate; requireAnyPermission('calendar.plan', 'calendar.approve', 'calendar.view') | apps/api/src/modules/calendar/contentPiece.routes.js:10 | apps/api/src/modules/calendar/contentPiece.controller.js:31 `listPieces` |
| 35 | GET | `/api/content-pieces/:id` | [router] authenticate | apps/api/src/modules/calendar/contentPiece.routes.js:17 | apps/api/src/modules/calendar/contentPiece.controller.js:162 `getPiece` |
| 36 | POST | `/api/content-pieces/recommend-owners` | [router] authenticate; requireAnyPermission('calendar.plan', 'assignment.override') | apps/api/src/modules/calendar/contentPiece.routes.js:19 | apps/api/src/modules/calendar/contentPiece.controller.js:40 `recommendOwners` |
| 37 | POST | `/api/content-pieces/assign` | [router] authenticate; requirePermission('assignment.override') | apps/api/src/modules/calendar/contentPiece.routes.js:25 | apps/api/src/modules/calendar/contentPiece.controller.js:59 `assignStages` |
| 38 | POST | `/api/content-pieces/confirm-assignments` | [router] authenticate; requirePermission('assignment.override') | apps/api/src/modules/calendar/contentPiece.routes.js:31 | apps/api/src/modules/calendar/contentPiece.controller.js:59 `assignStages` |
| 39 | PATCH | `/api/content-pieces/:id/reschedule` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/contentPiece.routes.js:37 | apps/api/src/modules/calendar/contentPiece.controller.js:74 `reschedulePiece` |
| 40 | PATCH | `/api/content-pieces/:id/stages/:stageKey/skip` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/contentPiece.routes.js:43 | apps/api/src/modules/calendar/contentPiece.controller.js:103 `skipStage` |
| 41 | PATCH | `/api/content-pieces/:id/reassign` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/contentPiece.routes.js:51 | apps/api/src/modules/calendar/contentPiece.controller.js:123 `reassignStage` |
| 42 | PATCH | `/api/content-pieces/:id/deadline` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/contentPiece.routes.js:57 | apps/api/src/modules/calendar/contentPiece.controller.js:143 `changeDeadline` |
| 43 | GET | `/api/calendar-plans/template` | [router] authenticate; requireAnyPermission('calendar.plan', 'calendar.approve', 'calendar.view') | apps/api/src/modules/calendar/plan.routes.js:25 | apps/api/src/modules/calendar/plan.controller.js:209 `downloadTemplate` |
| 44 | POST | `/api/calendar-plans/autofill` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:31 | apps/api/src/modules/calendar/plan.controller.js:227 `autofillRow` |
| 45 | GET | `/api/calendar-plans/grid` | [router] authenticate; requireAnyPermission('calendar.plan', 'calendar.approve', 'calendar.view') | apps/api/src/modules/calendar/plan.routes.js:46 | apps/api/src/modules/calendar/plan.controller.js:24 `getGrid` |
| 46 | POST | `/api/calendar-plans/grid/rows` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:54 | apps/api/src/modules/calendar/plan.controller.js:55 `saveGridRows` |
| 47 | POST | `/api/calendar-plans/grid/upload` | [router] authenticate; requirePermission('calendar.plan'); upload.single('file') | apps/api/src/modules/calendar/plan.routes.js:60 | apps/api/src/modules/calendar/plan.controller.js:36 `uploadGridFile` |
| 48 | GET | `/api/calendar-plans/owner-choices` | [router] authenticate; requireAnyPermission('calendar.plan', 'calendar.approve') | apps/api/src/modules/calendar/plan.routes.js:69 | apps/api/src/modules/calendar/plan.controller.js:12 `getOwnerChoices` |
| 49 | GET | `/api/calendar-plans/working-copy` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:72 | apps/api/src/modules/calendar/plan.controller.js:281 `getWorkingCopy` |
| 50 | PUT | `/api/calendar-plans/working-copy` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:73 | apps/api/src/modules/calendar/plan.controller.js:290 `putWorkingCopy` |
| 51 | DELETE | `/api/calendar-plans/working-copy` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:74 | apps/api/src/modules/calendar/plan.controller.js:299 `discardWorkingCopy` |
| 52 | POST | `/api/calendar-plans/working-copy/upload` | [router] authenticate; requirePermission('calendar.plan'); upload.single('file') | apps/api/src/modules/calendar/plan.routes.js:75 | apps/api/src/modules/calendar/plan.controller.js:307 `uploadToWorkingCopy` |
| 53 | POST | `/api/calendar-plans/working-copy/save-ready` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:76 | apps/api/src/modules/calendar/plan.controller.js:319 `saveReadyRows` |
| 54 | GET | `/api/calendar-plans` | [router] authenticate; requireAnyPermission('calendar.plan', 'calendar.approve', 'calendar.view') | apps/api/src/modules/calendar/plan.routes.js:79 | apps/api/src/modules/calendar/plan.controller.js:70 `listPlans` |
| 55 | POST | `/api/calendar-plans` | [router] authenticate; requirePermission('calendar.plan'); validate(calendarPlanCreateSchema) | apps/api/src/modules/calendar/plan.routes.js:85 | apps/api/src/modules/calendar/plan.controller.js:88 `createPlan` |
| 56 | GET | `/api/calendar-plans/:id` | [router] authenticate; requireAnyPermission('calendar.plan', 'calendar.approve', 'calendar.view') | apps/api/src/modules/calendar/plan.routes.js:92 | apps/api/src/modules/calendar/plan.controller.js:79 `getPlan` |
| 57 | PATCH | `/api/calendar-plans/:id/calendar` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:99 | apps/api/src/modules/calendar/plan.controller.js:268 `moveCalendar` |
| 58 | POST | `/api/calendar-plans/:id/move-request/decision` | [router] authenticate; requirePermission('calendar.approve'); validate(editRequestDecisionSchema) | apps/api/src/modules/calendar/plan.routes.js:106 | apps/api/src/modules/calendar/plan.controller.js:346 `decidePlanMove` |
| 59 | DELETE | `/api/calendar-plans/:id/move-request` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:107 | apps/api/src/modules/calendar/plan.controller.js:354 `withdrawPlanMove` |
| 60 | PATCH | `/api/calendar-plans/:id` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:109 | apps/api/src/modules/calendar/plan.controller.js:97 `updatePlan` |
| 61 | DELETE | `/api/calendar-plans/:id` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:115 | apps/api/src/modules/calendar/plan.controller.js:106 `deletePlan` |
| 62 | POST | `/api/calendar-plans/:id/rows` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:121 | apps/api/src/modules/calendar/plan.controller.js:115 `addRows` |
| 63 | PATCH | `/api/calendar-plans/:id/rows/:rowId` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:128 | apps/api/src/modules/calendar/plan.controller.js:130 `updateRow` |
| 64 | POST | `/api/calendar-plans/:id/rows/:rowId/edit-request/decision` | [router] authenticate; requirePermission('calendar.approve'); validate(editRequestDecisionSchema) | apps/api/src/modules/calendar/plan.routes.js:136 | apps/api/src/modules/calendar/plan.controller.js:330 `decideRowEdit` |
| 65 | DELETE | `/api/calendar-plans/:id/rows/:rowId/edit-request` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:137 | apps/api/src/modules/calendar/plan.controller.js:338 `withdrawRowEdit` |
| 66 | DELETE | `/api/calendar-plans/:id/rows/:rowId` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:140 | apps/api/src/modules/calendar/plan.controller.js:144 `deleteRow` |
| 67 | POST | `/api/calendar-plans/:id/rows/:rowId/submit` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:146 | apps/api/src/modules/calendar/plan.controller.js:155 `submitRow` |
| 68 | POST | `/api/calendar-plans/:id/rows/:rowId/apply-suggestion` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:153 | apps/api/src/modules/calendar/plan.controller.js:168 `applyRowSuggestion` |
| 69 | GET | `/api/calendar-plans/:id/rows/:rowId/history` | [router] authenticate; requireAnyPermission('calendar.plan', 'calendar.approve', 'calendar.view') | apps/api/src/modules/calendar/plan.routes.js:159 | apps/api/src/modules/calendar/plan.controller.js:177 `getRowHistory` |
| 70 | POST | `/api/calendar-plans/:id/rows/autofill` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:165 | apps/api/src/modules/calendar/plan.controller.js:227 `autofillRow` |
| 71 | POST | `/api/calendar-plans/:id/validate` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:171 | apps/api/src/modules/calendar/plan.controller.js:252 `validatePlan` |
| 72 | POST | `/api/calendar-plans/:id/submit` | [router] authenticate; requirePermission('calendar.plan') | apps/api/src/modules/calendar/plan.routes.js:177 | apps/api/src/modules/calendar/plan.controller.js:186 `submitPlan` |
| 73 | POST | `/api/calendar-plans/:id/review` | [router] authenticate; requirePermission('calendar.approve'); validate(calendarPlanReviewSchema) | apps/api/src/modules/calendar/plan.routes.js:190 | apps/api/src/modules/calendar/plan.controller.js:204 `reviewPlan` |
| 73a | GET | `/api/calendar-plans/:id/review` | [router] authenticate; requireAnyPermission('calendar.plan', 'calendar.approve', 'calendar.view'); 403 without `calendar.view` in the service (as `GET /:id`) | apps/api/src/modules/calendar/plan.routes.js:184 | apps/api/src/modules/calendar/plan.controller.js:89 `getPlanReview` → `planReview.service.js`. H3 review mode, read only: `plan` (code, title, kind, calendar and its name, month, requester, link), `viewer` (`readOnly`, `deciderRole`, `canDecideAny`), `items` (move first, then rows by posting date: `kind` new / edit / delete / move, who and when, reason, `version`, the edit's before → after `changes`, the move's from → to calendars, `canDecide` and `blockedReason`), every grid row of the plan with `steps` (owner, deadline, state in plain words) and `hubLink`. `canDecide` is the decision routes' own check (`assertDecidesOn` via `decisionBlock`, plus "not a row I added or submitted" for new rows); `blockedReason`: "Only the <role> can decide this." or, for one's own request, "…only another <role>…"; none for read-only roles. |
| 74 | GET | `/api/chat/channels` | [router] authenticate; requireAnyPermission(['chat.use', 'chat.read']) | apps/api/src/modules/chat/routes.js:76 | apps/api/src/modules/chat/controller.js:17 `listChannels` |
| 75 | POST | `/api/chat/channels/groups` | [router] authenticate; requirePermission('chat.group.create') | apps/api/src/modules/chat/routes.js:77 | apps/api/src/modules/chat/controller.js:35 `createGroup` |
| 76 | POST | `/api/chat/channels/dm` | [router] authenticate; requirePermission('chat.use') | apps/api/src/modules/chat/routes.js:78 | apps/api/src/modules/chat/controller.js:96 `getOrCreateDM` |
| 77 | GET | `/api/chat/channels/:channelId` | [router] authenticate; requireAnyPermission(['chat.use', 'chat.read']) | apps/api/src/modules/chat/routes.js:79 | apps/api/src/modules/chat/controller.js:26 `getChannel` |
| 78 | PATCH | `/api/chat/channels/:channelId` | [router] authenticate; requirePermission('chat.group.create') | apps/api/src/modules/chat/routes.js:80 | apps/api/src/modules/chat/controller.js:45 `updateGroup` |
| 79 | POST | `/api/chat/channels/:channelId/archive` | [router] authenticate; requirePermission('chat.group.create') | apps/api/src/modules/chat/routes.js:81 | apps/api/src/modules/chat/controller.js:55 `archiveGroup` |
| 80 | POST | `/api/chat/channels/:channelId/unarchive` | [router] authenticate; requirePermission('chat.moderate') | apps/api/src/modules/chat/routes.js:82 | apps/api/src/modules/chat/controller.js:64 `unarchiveGroup` |
| 81 | POST | `/api/chat/channels/:channelId/members` | [router] authenticate; requirePermission('chat.group.create') | apps/api/src/modules/chat/routes.js:83 | apps/api/src/modules/chat/controller.js:73 `addGroupMembers` |
| 82 | DELETE | `/api/chat/channels/:channelId/members/:memberId` | [router] authenticate; requirePermission('chat.use') | apps/api/src/modules/chat/routes.js:84 | apps/api/src/modules/chat/controller.js:83 `removeGroupMember` |
| 83 | POST | `/api/chat/channels/:channelId/mute` | [router] authenticate; requireAnyPermission(['chat.use', 'chat.read']) | apps/api/src/modules/chat/routes.js:85 | apps/api/src/modules/chat/controller.js:243 `muteChannel` |
| 84 | GET | `/api/chat/channels/:channelId/messages` | [router] authenticate; requireAnyPermission(['chat.use', 'chat.read']) | apps/api/src/modules/chat/routes.js:88 | apps/api/src/modules/chat/controller.js:109 `listMessages` |
| 85 | POST | `/api/chat/channels/:channelId/messages` | [router] authenticate; requirePermission('chat.use') | apps/api/src/modules/chat/routes.js:89 | apps/api/src/modules/chat/controller.js:122 `sendMessage` |
| 86 | PATCH | `/api/chat/channels/:channelId/messages/:messageId` | [router] authenticate; requirePermission('chat.use') | apps/api/src/modules/chat/routes.js:90 | apps/api/src/modules/chat/controller.js:137 `editMessage` |
| 87 | DELETE | `/api/chat/channels/:channelId/messages/:messageId` | [router] authenticate; requirePermission('chat.use') | apps/api/src/modules/chat/routes.js:91 | apps/api/src/modules/chat/controller.js:156 `deleteMessage` |
| 88 | POST | `/api/chat/channels/:channelId/messages/:messageId/reactions` | [router] authenticate; requirePermission('chat.use') | apps/api/src/modules/chat/routes.js:92 | apps/api/src/modules/chat/controller.js:178 `toggleReaction` |
| 89 | POST | `/api/chat/channels/:channelId/messages/:messageId/pin` | [router] authenticate; requirePermission('chat.use') | apps/api/src/modules/chat/routes.js:93 | apps/api/src/modules/chat/controller.js:201 `togglePin` |
| 90 | POST | `/api/chat/channels/:channelId/read` | [router] authenticate; requireAnyPermission(['chat.use', 'chat.read']) | apps/api/src/modules/chat/routes.js:94 | apps/api/src/modules/chat/controller.js:222 `markRead` |
| 91 | POST | `/api/chat/share` | [router] authenticate; requirePermission('chat.use') | apps/api/src/modules/chat/routes.js:97 | apps/api/src/modules/chat/controller.js:256 `shareAsset` |
| 92 | POST | `/api/chat/share/:grantId/revoke` | [router] authenticate; requirePermission('chat.use') | apps/api/src/modules/chat/routes.js:98 | apps/api/src/modules/chat/controller.js:272 `revokeShare` |
| 93 | GET | `/api/chat/shared-asset/:grantId` | [router] authenticate; requireAnyPermission(['chat.use', 'chat.read']) | apps/api/src/modules/chat/routes.js:99 | apps/api/src/modules/chat/controller.js:281 `getSharedAsset` |
| 94 | GET | `/api/chat/search` | [router] authenticate; requireAnyPermission(['chat.use', 'chat.read']) | apps/api/src/modules/chat/routes.js:102 | apps/api/src/modules/chat/controller.js:299 `searchMessages` |
| 95 | POST | `/api/chat/upload` | [router] authenticate; requirePermission('chat.use'); requireChatUploadChannel; upload.array('files', 5) | apps/api/src/modules/chat/routes.js:105 | inline at apps/api/src/modules/chat/routes.js:105 |
| 96 | GET | `/api/departments` | [router] authenticate | apps/api/src/modules/departments/routes.js:13 | apps/api/src/modules/departments/controller.js:3 `list` |
| 97 | POST | `/api/departments` | [router] authenticate; requirePermission('settings.manage'); validate(departmentSchema) | apps/api/src/modules/departments/routes.js:16 | apps/api/src/modules/departments/controller.js:12 `create` |
| 98 | PATCH | `/api/departments/:id` | [router] authenticate; requirePermission('settings.manage') | apps/api/src/modules/departments/routes.js:17 | apps/api/src/modules/departments/controller.js:21 `update` |
| 99 | DELETE | `/api/departments/:id` | [router] authenticate; requirePermission('settings.manage') | apps/api/src/modules/departments/routes.js:18 | apps/api/src/modules/departments/controller.js:33 `remove` |
| 100 | GET | `(VERIFY mount)/emails` | — | apps/api/src/modules/dev/routes.js:19 | inline at apps/api/src/modules/dev/routes.js:19 |
| 101 | GET | `/api/docs/openapi.json` | [router] guardDocs | apps/api/src/modules/docs/routes.js:22 | inline at apps/api/src/modules/docs/routes.js:22 |
| 102 | GET | `/api/docs` | [router] guardDocs | apps/api/src/modules/docs/routes.js:28 | inline at apps/api/src/modules/docs/routes.js:28 |
| 103 | GET | `/api/feedback/threads` | [router] authenticate; requireAnyPermission('feedback.view_all', 'review.read_all') | apps/api/src/modules/feedback/routes.js:13 | apps/api/src/modules/feedback/controller.js:47 `listFeedbackThreads` |
| 104 | GET | `/api/feedback/work-item/:workItemId` | [router] authenticate; requireAnyPermission('feedback.respond', 'feedback.give', 'feedback.view_all') | apps/api/src/modules/feedback/routes.js:20 | apps/api/src/modules/feedback/controller.js:4 `getFeedbackForWorkItem` |
| 105 | POST | `/api/feedback/work-item/:workItemId` | [router] authenticate; requireAnyPermission('feedback.give', 'feedback.respond') | apps/api/src/modules/feedback/routes.js:27 | apps/api/src/modules/feedback/controller.js:57 `retiredFeedbackWrite` |
| 106 | POST | `/api/feedback` | [router] authenticate; requireAnyPermission('feedback.give', 'feedback.respond'); requireBodyWorkItemAccess | apps/api/src/modules/feedback/routes.js:32 | apps/api/src/modules/feedback/controller.js:57 `retiredFeedbackWrite` |
| 107 | GET | `/api/revisions/flags` | [router] authenticate; requireAnyPermission('feedback.view_all', 'review.read_all') | apps/api/src/modules/feedback/routes.js:44 | apps/api/src/modules/feedback/controller.js:38 `listRevisionFlags` |
| 108 | POST | `/api/revisions/flags/:id/classify` | [router] authenticate; requirePermission('revision.classify') | apps/api/src/modules/feedback/routes.js:49 | apps/api/src/modules/feedback/controller.js:27 `classifyRevisionFlag` |
| 109 | PATCH | `/api/clips/:id` | [router] authenticate; locked; validate(mediaItemUpdateSchema) | apps/api/src/modules/media/routes.js:22 | apps/api/src/modules/media/controller.js:23 `updateClipHandler` |
| 110 | POST | `/api/clips/:id/replace` | [router] authenticate; locked | apps/api/src/modules/media/routes.js:23 | apps/api/src/modules/media/controller.js:33 `replaceClipHandler` |
| 111 | DELETE | `/api/clips/:id` | [router] authenticate; locked | apps/api/src/modules/media/routes.js:24 | apps/api/src/modules/media/controller.js:43 `deleteClipHandler` |
| 112 | POST | `/api/clips/:id/review` | [router] authenticate; validate(mediaItemReviewSchema) | apps/api/src/modules/media/routes.js:25 | apps/api/src/modules/media/controller.js:105 `reviewClipHandler` |
| 113 | GET | `/api/clips/:id/messages` | [router] authenticate | apps/api/src/modules/media/routes.js:28 | apps/api/src/modules/media/controller.js:74 `listMessagesHandler` |
| 114 | POST | `/api/clips/:id/messages` | [router] authenticate; validate(mediaMessageCreateSchema) | apps/api/src/modules/media/routes.js:29 | apps/api/src/modules/media/controller.js:64 `postMessageHandler` |
| 115 | POST | `/api/clips/:id/messages/seen` | [router] authenticate | apps/api/src/modules/media/routes.js:30 | apps/api/src/modules/media/controller.js:84 `markMessagesSeenHandler` |
| 116 | PATCH | `/api/clips/:id/messages/:messageId/toggle-done` | [router] authenticate | apps/api/src/modules/media/routes.js:31 | apps/api/src/modules/media/controller.js:94 `toggleMessageDoneHandler` |
| 117 | POST | `/api/work-items/:stageItemId/clips` | locked; validate(mediaItemCreateSchema) | apps/api/src/modules/media/routes.js:35 | apps/api/src/modules/media/controller.js:3 `createClipHandler` |
| 118 | GET | `/api/work-items/:stageItemId/clips` | — | apps/api/src/modules/media/routes.js:36 | apps/api/src/modules/media/controller.js:13 `listClipsHandler` |
| 119 | PUT | `/api/work-items/:stageItemId/clips/reorder` | locked; validate(reorderClipsSchema) | apps/api/src/modules/media/routes.js:37 | apps/api/src/modules/media/controller.js:53 `reorderClipsHandler` |
| 120 | POST | `/api/work-items/:stageItemId/submit-clips` | locked | apps/api/src/modules/media/routes.js:38 | apps/api/src/modules/media/controller.js:115 `submitClipsHandler` |
| 121 | POST | `/api/work-items/:stageItemId/shoot-review` | validate(shootStepFinishReviewSchema) | apps/api/src/modules/media/routes.js:39 | apps/api/src/modules/media/controller.js:125 `finishShootReviewHandler` | Clips flagged (send back): `rootCause` (one of the 7 canonical causes) required, else 400 `ROOT_CAUSE_REQUIRED`; saved on the version (`changeRequest`). One send back = one rework; clip reshoot flags are never counted.
| 122 | GET | `/api/notifications` | [router] authenticate | apps/api/src/modules/notifications/routes.js:10 | inline at apps/api/src/modules/notifications/routes.js:10 |
| 123 | PUT | `/api/notifications/preferences` | [router] authenticate | apps/api/src/modules/notifications/routes.js:29 | inline at apps/api/src/modules/notifications/routes.js:29 |
| 124 | PATCH | `/api/notifications/:id/read` | [router] authenticate | apps/api/src/modules/notifications/routes.js:46 | inline at apps/api/src/modules/notifications/routes.js:46 |
| 125 | PATCH | `/api/notifications/read-all` | [router] authenticate | apps/api/src/modules/notifications/routes.js:59 | inline at apps/api/src/modules/notifications/routes.js:59 |
| 126 | DELETE | `/api/notifications/:id` | [router] authenticate | apps/api/src/modules/notifications/routes.js:69 | inline at apps/api/src/modules/notifications/routes.js:69 |
| 127 | GET | `/api/people` | [router] authenticate; requireAnyPermission('user.manage', 'people.assign', 'people.view') | apps/api/src/modules/people/routes.js:16 | apps/api/src/modules/people/controller.js:4 `listPeople` |
| 128 | GET | `/api/people/assignment-candidates` | [router] authenticate; requireAnyPermission('people.assign', 'work.create', 'people.view') | apps/api/src/modules/people/routes.js:17 | apps/api/src/modules/people/controller.js:82 `getAssignmentCandidates` |
| 131 | GET | `/api/people/:id/ratings` | [router] authenticate | apps/api/src/modules/people/routes.js:20 | apps/api/src/modules/submissions/controller.js:133 `ratingsSummaryHandler` |
| 132 | GET | `/api/people/:id/profile` | [router] authenticate | apps/api/src/modules/people/routes.js:21 | apps/api/src/modules/people/controller.js:120 `getPersonProfileHandler` |
| 133 | GET | `/api/people/:id/work-history` | [router] authenticate | apps/api/src/modules/people/routes.js:22 | apps/api/src/modules/people/controller.js:151 `getPersonWorkHistoryHandler` |
| 134 | GET | `/api/people/:id` | [router] authenticate; requireAnyPermission('user.manage', 'people.assign', 'people.view') | apps/api/src/modules/people/routes.js:23 | apps/api/src/modules/people/controller.js:25 `getPersonById` |
| 135 | POST | `/api/people` | [router] authenticate; requirePermission('user.manage') | apps/api/src/modules/people/routes.js:26 | apps/api/src/modules/people/controller.js:34 `createPerson` |
| 136 | PATCH | `/api/people/:id/basic-info` | [router] authenticate; requirePermission('user.manage'); validate(adminUpdatePersonBasicSchema) | apps/api/src/modules/people/routes.js:27 | apps/api/src/modules/people/controller.js:129 `adminUpdateBasicInfoHandler` |
| 137 | DELETE | `/api/people/:id/avatar` | [router] authenticate; requirePermission('user.manage') | apps/api/src/modules/people/routes.js:28 | apps/api/src/modules/people/controller.js:142 `adminRemoveAvatarHandler` |
| 138 | PATCH | `/api/people/:id` | [router] authenticate; requireAnyPermission('user.manage', 'people.assign') | apps/api/src/modules/people/routes.js:31 | apps/api/src/modules/people/controller.js:46 `updatePerson` |
| 139 | PUT | `/api/people/:id` | [router] authenticate; requireAnyPermission('user.manage', 'people.assign') | apps/api/src/modules/people/routes.js:32 | apps/api/src/modules/people/controller.js:46 `updatePerson` |
| 140 | POST | `/api/people/:id/suspend` | [router] authenticate; requirePermission('user.manage') | apps/api/src/modules/people/routes.js:35 | apps/api/src/modules/people/controller.js:58 `suspendPerson` |
| 141 | POST | `/api/people/:id/reactivate` | [router] authenticate; requirePermission('user.manage') | apps/api/src/modules/people/routes.js:36 | apps/api/src/modules/people/controller.js:70 `reactivatePerson` |
| 142 | GET | `/api/me/profile` | [router] authenticate | apps/api/src/modules/profile/routes.js:68 | apps/api/src/modules/profile/controller.js:6 `getProfileHandler` |
| 143 | PATCH | `/api/me/profile` | [router] authenticate; validate(profileUpdateSchema) | apps/api/src/modules/profile/routes.js:69 | apps/api/src/modules/profile/controller.js:15 `updateProfileHandler` |
| 144 | POST | `/api/me/phone-otp/send` | [router] authenticate; validate(sendPhoneOtpSchema) | apps/api/src/modules/profile/routes.js:72 | apps/api/src/modules/profile/controller.js:28 `sendPhoneOtpHandler` |
| 145 | POST | `/api/me/phone-otp/verify` | [router] authenticate; validate(verifyPhoneOtpSchema) | apps/api/src/modules/profile/routes.js:73 | apps/api/src/modules/profile/controller.js:37 `verifyPhoneOtpHandler` |
| 146 | POST | `/api/me/avatar` | [router] authenticate; upload.fields([{ name: 'file', maxCount: 1 }, { name: 'avatar', maxCount: 1 }]) | apps/api/src/modules/profile/routes.js:76 | apps/api/src/modules/profile/controller.js:46 `uploadAvatarHandler` |
| 147 | DELETE | `/api/me/avatar` | [router] authenticate | apps/api/src/modules/profile/routes.js:81 | apps/api/src/modules/profile/controller.js:66 `deleteAvatarHandler` |
| 148 | GET | `/api/me/settings` | [router] authenticate | apps/api/src/modules/profile/routes.js:84 | apps/api/src/modules/profile/controller.js:75 `getSettingsHandler` |
| 149 | PATCH | `/api/me/settings` | [router] authenticate; validate(settingsUpdateSchema) | apps/api/src/modules/profile/routes.js:85 | apps/api/src/modules/profile/controller.js:84 `updateSettingsHandler` |
| 150 | POST | `/api/me/password` | [router] authenticate; passwordLimiter; validate(changePasswordStrictSchema) | apps/api/src/modules/profile/routes.js:88 | apps/api/src/modules/profile/controller.js:97 `changePasswordHandler` |
| 151 | GET | `/api/me/sessions` | [router] authenticate | apps/api/src/modules/profile/routes.js:91 | apps/api/src/modules/profile/controller.js:106 `listSessionsHandler` |
| 152 | DELETE | `/api/me/sessions/:id` | [router] authenticate | apps/api/src/modules/profile/routes.js:92 | apps/api/src/modules/profile/controller.js:116 `revokeSessionHandler` |
| 153 | POST | `/api/me/sessions/revoke-others` | [router] authenticate | apps/api/src/modules/profile/routes.js:93 | apps/api/src/modules/profile/controller.js:133 `revokeOthersHandler` |
| 154 | POST | `/api/me/change-request` | [router] authenticate; validate(changeRequestSchema) | apps/api/src/modules/profile/routes.js:96 | apps/api/src/modules/profile/controller.js:143 `submitChangeRequestHandler` |
| 155 | POST | `/api/me/welcome` | [router] authenticate; validate(welcomeCompleteSchema) | apps/api/src/modules/profile/routes.js:99 | apps/api/src/modules/profile/controller.js:152 `completeWelcomeHandler` |
| 156 | GET | `/api/published` | [router] authenticate | apps/api/src/modules/published/routes.js:9 | inline at apps/api/src/modules/published/routes.js:9 → `listPublished` (service.js). `?tab=posted\|handed_over&month=YYYY-MM\|all&calendar=<key>\|none&type=&q=&page=&limit=` (24, max 60). Membership by the report engine's Completed rule: Posted = a live Post step that is Published (date: its `postedAt`, else the piece's `publishedAt`); Handed over = no live Post step and the last live step Approved/Published (date: its `approvedAt`). Filter, search, counts and paging in MongoDB (two aggregations; a worker adds the scope query and one query for their own steps on the page). Items: `id, title, type, typeLabel, calendar ('' = no calendar), calendarName, date, plannedDate, onTime, liveUrl, platform, thumbnailUrl (YouTube only), canEditLiveLink, workId`; plus `total, page, pages, counts {posted, handedOver}, typeBreakdown, types`. Executives: only pieces where they owned a step. 400 `INVALID_FILTER` for a bad tab, month or calendar. |
| 156a | GET | `/api/published/:pieceId` | [router] authenticate | apps/api/src/modules/published/routes.js:17 | inline → `getPublished` (service.js): the side panel. The list fields plus `tab, caption, hashtags` (Post step), `credits` (finished live steps in order, owner names), `preview` (live embed, else the approved final Drive output when the viewer may see it, else a link), `finalOutput` (same visibility rule), `liveLinkChanges`. 404 when not posted or handed over, or outside a worker's scope. |
| 157 | PUT | `/api/published/:pieceId/live-link` | [router] authenticate | apps/api/src/modules/published/routes.js:26 | inline at apps/api/src/modules/published/routes.js:26 |
| 158 | GET | `/api/reference-data` | [router] authenticate | apps/api/src/modules/referenceData/routes.js:10 | apps/api/src/modules/referenceData/controller.js:3 `getAll` |
| 159 | GET | `/api/reference-data/departments` | [router] authenticate | apps/api/src/modules/referenceData/routes.js:11 | apps/api/src/modules/referenceData/controller.js:12 `getDepartments` |
| 163a | GET | `/api/dashboard/v2` | [router] authenticate; dashboardLeadership (analytics.team or report.view, else 404: the Executive) | apps/api/src/modules/reports/dashboardV2.routes.js | apps/api/src/modules/reports/dashboardV2.service.js `dashboardV2` (section 3i, Dashboard v2) |
| 163b | GET | `/api/dashboard/v2/list` | [router] authenticate; dashboardLeadership | apps/api/src/modules/reports/dashboardV2.routes.js | apps/api/src/modules/reports/dashboardV2.service.js `dashboardList` |
| 163c | GET | `/api/dashboard/v2/me` | [router] authenticate; dashboardSelf (a role that takes steps, or admin, else 404); only the caller's own data | apps/api/src/modules/reports/dashboardV2.routes.js | apps/api/src/modules/reports/dashboardV2.service.js `dashboardMe` |
| 169a | GET | `/api/reports/v2` | [router] authenticate; reportAccess (report.view: any calendar and person; own-scope roles only `person=<self>`, else 404) | apps/api/src/modules/reports/v2.routes.js:15 | apps/api/src/modules/reports/v2.service.js `reportV2` (section 3i); with `person=<id>` (never `all`) also `quality` (R4) |; `summary.rework` (rework card), `works.items[].reworks`, `rework=all|has`, `sort=reworks`; with one person also `reworkDetails` and, for `team.profile.view` viewers on someone else, `coaching` (section 3i, Rework)
| 169b | GET | `/api/reports/v2/works/:id` | [router] authenticate; reportAccess (own-scope roles: only a work where they own a step, checked in `workDetailV2`, else 404) | apps/api/src/modules/reports/v2.routes.js:24 | apps/api/src/modules/reports/v2.service.js `workDetailV2` (section 3i) |; each step `reworks` and `reworkRounds`, the work `totalReworks`
| 169c | GET | `/api/reports/v2/export` | [router] authenticate; reportAccess (the same rules as 169a: own-scope roles only `person=<self>`, else 404); one person's export (person other than all) also needs `team.profile.report`, else 403 (the own-scope self export unchanged) | apps/api/src/modules/reports/v2.routes.js | apps/api/src/modules/reports/v2.service.js `exportV2`, CSV in `v2.csv.js` (section 3i) |; CSV column Reworks; `coaching` is never exported
| 170b | GET | `/api/review-hub/v2?tab=&calendar=&q=&page=` | [router] authenticate; [router] requireAnyPermission('feedback.respond', 'feedback.view_all', 'review.read_all') (the Viewer: 403) | apps/api/src/modules/reviewHub/routes.js | `reviewHubV2`, apps/api/src/modules/reviewHub/v2.service.js |
| 170c | GET | `/api/review-hub/v2/counts?calendar=&q=` | same as 170b | apps/api/src/modules/reviewHub/routes.js | `reviewHubV2Counts`, apps/api/src/modules/reviewHub/v2.service.js |
| 171 | GET | `/api/review-hub/steps/:workItemId/timeline` (kept: the hub's ▸ timeline and Review Studio's owner view) | [router] authenticate; [router] requireAnyPermission('feedback.respond', 'feedback.view_all', 'review.read_all') | apps/api/src/modules/reviewHub/routes.js:20 | inline at apps/api/src/modules/reviewHub/routes.js:20 |
| 172 | GET | `/api/status` | — | apps/api/src/modules/status/routes.js:7 | inline at apps/api/src/modules/status/routes.js:7 |
| 173 | GET | `/api/health` | — | apps/api/src/modules/status/routes.js:18 | inline at apps/api/src/modules/status/routes.js:18 |
| 174 | GET | `/api/ready` | — | apps/api/src/modules/status/routes.js:27 | inline at apps/api/src/modules/status/routes.js:27 |
| 175 | GET | `/api/submissions/review-queue` | [router] authenticate | apps/api/src/modules/submissions/routes.js:23 | apps/api/src/modules/submissions/controller.js:124 `reviewQueueHandler` |
| 176 | GET | `/api/submissions/queue` | [router] authenticate | apps/api/src/modules/submissions/routes.js:24 | apps/api/src/modules/submissions/controller.js:124 `reviewQueueHandler` |
| 177 | POST | `/api/submissions/ratings/:id/seen` | [router] authenticate; requireRatingAccess | apps/api/src/modules/submissions/routes.js:28 | apps/api/src/modules/submissions/controller.js:106 `markRatingSeenHandler` |
| 178 | PATCH | `/api/submissions/ratings/:id` | [router] authenticate; requireRatingAccess; validate(ratingEditSchema) | apps/api/src/modules/submissions/routes.js:29 | apps/api/src/modules/submissions/controller.js:115 `editRatingHandler` |
| 179 | GET | `/api/submissions/ratings/summary/:personId` | [router] authenticate | apps/api/src/modules/submissions/routes.js:30 | apps/api/src/modules/submissions/controller.js:133 `ratingsSummaryHandler` |
| 180 | PATCH | `/api/submissions/comments/:id/resolve` | [router] authenticate; requireCommentAccess | apps/api/src/modules/submissions/routes.js:33 | apps/api/src/modules/submissions/controller.js:78 `resolveCommentHandler` |
| 181 | POST | `/api/submissions/comments/:id/resolve` | [router] authenticate; requireCommentAccess | apps/api/src/modules/submissions/routes.js:34 | apps/api/src/modules/submissions/controller.js:78 `resolveCommentHandler` |
| 182 | GET | `/api/submissions` | [router] authenticate | apps/api/src/modules/submissions/routes.js:37 | apps/api/src/modules/submissions/controller.js:188 `listSubmissionsQueryHandler` |
| 183 | POST | `/api/submissions` | [router] authenticate | apps/api/src/modules/submissions/routes.js:38 | apps/api/src/modules/submissions/controller.js:216 `createOrSubmitHandler` |
| 184 | GET | `/api/submissions/:id` | [router] authenticate; requireSubmissionAccess | apps/api/src/modules/submissions/routes.js:41 | apps/api/src/modules/submissions/controller.js:51 `getSubmissionHandler` |
| 185 | POST | `/api/submissions/:id/comments` | [router] authenticate; requireSubmissionAccess; validate(submissionCommentCreateSchema) | apps/api/src/modules/submissions/routes.js:42 | apps/api/src/modules/submissions/controller.js:60 `addCommentHandler` |
| 186 | GET | `/api/submissions/:id/comments` | [router] authenticate; requireSubmissionAccess | apps/api/src/modules/submissions/routes.js:43 | apps/api/src/modules/submissions/controller.js:69 `listCommentsHandler` |
| 187 | POST | `/api/submissions/:id/approve` | [router] authenticate; requireSubmissionAccess; validate(submissionReviewApproveSchema) | apps/api/src/modules/submissions/routes.js:44 | apps/api/src/modules/submissions/controller.js:88 `approveHandler` |
| 188 | POST | `/api/submissions/:id/request-revision` | [router] authenticate; requireSubmissionAccess; validate(submissionReviewRevisionSchema) | apps/api/src/modules/submissions/routes.js:45 | apps/api/src/modules/submissions/controller.js:97 `requestRevisionHandler` | `rootCause` required (400 `ROOT_CAUSE_REQUIRED` before any write; a non-canonical value fails validation); `{ rootCause, comment, ownerId }` saved on the version as `changeRequest` in the same atomic claim.
| 189 | GET | `/api/work-items/:id/draft` | — | apps/api/src/modules/submissions/routes.js:51 | apps/api/src/modules/submissions/controller.js:6 `getDraftHandler` |
| 190 | PUT | `/api/work-items/:id/draft` | refuseWhenWorkspacesLocked; validate(submissionDraftSaveSchema) | apps/api/src/modules/submissions/routes.js:52 | apps/api/src/modules/submissions/controller.js:15 `saveDraftHandler` |
| 191 | POST | `/api/work-items/:id/submit` | validate(submissionSubmitSchema) | apps/api/src/modules/submissions/routes.js:53 | apps/api/src/modules/submissions/controller.js:24 `submitHandler` |
| 192 | POST | `/api/work-items/:id/submit-link` | validate(stepLinkSubmitSchema) | apps/api/src/modules/submissions/routes.js:55 | apps/api/src/modules/submissions/controller.js:33 `submitLinkHandler` |
| 193 | GET | `/api/work-items/:id/submissions` | — | apps/api/src/modules/submissions/routes.js:56 | apps/api/src/modules/submissions/controller.js:42 `listVersionsHandler` |
| 194 | POST | `/api/work-items/:id/editor-lock` | — | apps/api/src/modules/submissions/routes.js:57 | apps/api/src/modules/submissions/controller.js:143 `claimEditorLockHandler` |
| 195 | DELETE | `/api/work-items/:id/editor-lock` | — | apps/api/src/modules/submissions/routes.js:58 | apps/api/src/modules/submissions/controller.js:152 `releaseEditorLockHandler` |
| 196 | GET | `/api/work-items/:id/editor-lock` | — | apps/api/src/modules/submissions/routes.js:59 | apps/api/src/modules/submissions/controller.js:161 `getEditorLockHandler` |
| 197 | GET | `/api/work-items/:id/comments` | — | apps/api/src/modules/submissions/routes.js:60 | apps/api/src/modules/submissions/controller.js:170 `listWorkItemCommentsHandler` |
| 198 | POST | `/api/work-items/:id/comments` | validate(submissionCommentCreateSchema) | apps/api/src/modules/submissions/routes.js:61 | apps/api/src/modules/submissions/controller.js:179 `addWorkItemCommentHandler` |
| 199 | PATCH | `/api/work-items/:id/comments/:commentId/resolve` | — | apps/api/src/modules/submissions/routes.js:62 | apps/api/src/modules/submissions/controller.js:78 `resolveCommentHandler` |
| 200 | POST | `/api/work-items/:id/comments/:commentId/resolve` | — | apps/api/src/modules/submissions/routes.js:63 | apps/api/src/modules/submissions/controller.js:78 `resolveCommentHandler` |
| 201 | GET | `/api/team/presence` | [router] authenticate; requirePermission('user.manage') | apps/api/src/modules/team/routes.js:31 | apps/api/src/modules/team/controller.js:6 `getPresence` |
| 202 | GET | `/api/team/activity-feed` | [router] authenticate; requirePermission('user.manage') | apps/api/src/modules/team/routes.js:32 | apps/api/src/modules/team/controller.js:15 `getActivityFeed` |
| 203 | GET | `/api/team` | [router] authenticate; notFoundForWorkers; requirePermission('team.profile.view') | apps/api/src/modules/team/routes.js:34 | apps/api/src/modules/team/controller.js:25 `getDirectory` |
| 204 | GET | `/api/team/:id` | [router] authenticate; requireProfileAccess | apps/api/src/modules/team/routes.js:37 | apps/api/src/modules/team/controller.js:34 `getBaseProfile` |
| 205 | GET | `/api/team/:id/overview` | [router] authenticate; requireProfileAccess | apps/api/src/modules/team/routes.js:38 | apps/api/src/modules/team/controller.js:43 `getOverview` |
| 206 | GET | `/api/team/:id/work` | [router] authenticate; requireProfileAccess | apps/api/src/modules/team/routes.js:39 | apps/api/src/modules/team/controller.js:52 `getWork` |
| 208 | GET | `/api/team/:id/kpis` | [router] authenticate; requireProfileAccess | apps/api/src/modules/team/routes.js:43 | apps/api/src/modules/team/controller.js:154 `getKpis` |
| 210 | GET | `/api/team/:id/ratings` | [router] authenticate; requireProfileAccess | apps/api/src/modules/team/routes.js:45 | apps/api/src/modules/team/controller.js:70 `getRatings` |
| 211 | GET | `/api/team/:id/activity` | [router] authenticate; requireProfileAccess | apps/api/src/modules/team/routes.js:46 | apps/api/src/modules/team/controller.js:79 `getActivity` |
| 212 | GET | `/api/team/:id/changes` | [router] authenticate; notFoundForWorkers; requirePermission('team.profile.view') | apps/api/src/modules/team/routes.js:47 | apps/api/src/modules/team/controller.js:88 `getChanges` |
| 213 | PATCH | `/api/team/:id` | [router] authenticate; requireAnyPermission('user.manage', 'people.manage_operational') | apps/api/src/modules/team/routes.js:52 | apps/api/src/modules/team/controller.js:97 `updateDetails` |
| 214 | POST | `/api/team/:id/reassign` | [router] authenticate; requirePermission('assignment.override') | apps/api/src/modules/team/routes.js:53 | apps/api/src/modules/team/controller.js:106 `reassign` |
| 215 | POST | `/api/team/:id/status` | [router] authenticate; requirePermission('user.manage') | apps/api/src/modules/team/routes.js:54 | apps/api/src/modules/team/controller.js:115 `toggleStatusHandler` |
| 216 | POST | `/api/team/:id/reset-password` | [router] authenticate; requirePermission('user.manage') | apps/api/src/modules/team/routes.js:55 | apps/api/src/modules/team/controller.js:124 `resetPasswordHandler` |
| 217 | POST | `/api/team/:id/regenerate-password` | [router] authenticate; requirePermission('user.manage') | apps/api/src/modules/team/routes.js:56 | apps/api/src/modules/team/controller.js:133 `regeneratePasswordHandler` |
| 218 | POST | `/api/team/:id/force-logout` | [router] authenticate; requirePermission('user.manage') | apps/api/src/modules/team/routes.js:57 | apps/api/src/modules/team/controller.js:144 `forceLogoutHandler` |
| 219 | POST | `/api/files/refresh` | [router] authenticate | apps/api/src/modules/uploads/files.routes.js:15 | inline at apps/api/src/modules/uploads/files.routes.js:15 |
| 220 | POST | `/api/uploads/file` | [router] (req, _res, next) => { const uploadToken = req.get('x-upload-token'); if (uploadToken && !req.cookies?.accessToken && !req.headers.authorization) { try { const userId = verifyDirectToken(uploadToken, 'upload'); req.headers.authorization = `Bearer ${jwt.sign({ userId }, env.JWT_SECRET, { expiresIn: 120 })}`; } catch { } } next(); }; [router] authenticate; requireAnyPermission('work.create', 'work.request', 'work.update.own'); upload.single('file') | apps/api/src/modules/uploads/routes.js:60 | apps/api/src/modules/uploads/controller.js:12 `localUploadHandler` |
| 221 | POST | `/api/uploads` | [router] (req, _res, next) => { const uploadToken = req.get('x-upload-token'); if (uploadToken && !req.cookies?.accessToken && !req.headers.authorization) { try { const userId = verifyDirectToken(uploadToken, 'upload'); req.headers.authorization = `Bearer ${jwt.sign({ userId }, env.JWT_SECRET, { expiresIn: 120 })}`; } catch { } } next(); }; [router] authenticate; requireAnyPermission('work.create', 'work.request', 'work.update.own'); upload.single('file') | apps/api/src/modules/uploads/routes.js:67 | apps/api/src/modules/uploads/controller.js:12 `localUploadHandler` |
| 222 | POST | `/api/uploads/metadata` | [router] (req, _res, next) => { const uploadToken = req.get('x-upload-token'); if (uploadToken && !req.cookies?.accessToken && !req.headers.authorization) { try { const userId = verifyDirectToken(uploadToken, 'upload'); req.headers.authorization = `Bearer ${jwt.sign({ userId }, env.JWT_SECRET, { expiresIn: 120 })}`; } catch { } } next(); }; [router] authenticate; requireAnyPermission('work.create', 'work.request', 'work.update.own') | apps/api/src/modules/uploads/routes.js:74 | apps/api/src/modules/uploads/controller.js:3 `recordMetadataHandler` |
| 223 | GET | `/api/work-items/my-work` | [router] authenticate; requirePermission('work.update.own') | apps/api/src/modules/workItems/routes.js:22 | apps/api/src/modules/workItems/controller.js:84 `getMyWork` |
| 224 | GET | `/api/work-items/calendar` | [router] authenticate; requireAnyPermission('work.request', 'work.update.own', 'work.view_all') | apps/api/src/modules/workItems/routes.js:23 | apps/api/src/modules/workItems/controller.js:93 `getCalendarWorkItems` |
| 225 | GET | `/api/work-items/todo` | [router] authenticate; requireAnyPermission('work.request', 'work.update.own', 'work.view_all') | apps/api/src/modules/workItems/routes.js:24 | apps/api/src/modules/workItems/controller.js:102 `getTodoItems` |
| 226 | GET | `/api/work-items/pause-requests` | [router] authenticate | apps/api/src/modules/workItems/routes.js:26 | apps/api/src/modules/workItems/controller.js:140 `listPauseRequests` |
| 227 | GET | `/api/work-items` | [router] authenticate; requireAnyPermission('work.request', 'work.update.own', 'work.view_all') | apps/api/src/modules/workItems/routes.js:29 | apps/api/src/modules/workItems/controller.js:21 `listWorkItems` |
| 228 | GET | `/api/work-items/:id/delay-context` | [router] authenticate; requireAnyPermission('work.request', 'work.update.own', 'work.view_all') | apps/api/src/modules/workItems/routes.js:31 | apps/api/src/modules/workItems/controller.js:111 `getDelayContext` |
| 229 | GET | `/api/work-items/:id/activity` | [router] authenticate; requireAnyPermission('work.request', 'work.update.own', 'work.view_all') | apps/api/src/modules/workItems/routes.js:32 | apps/api/src/modules/workItems/controller.js:119 `getWorkItemActivities` |
| 230 | GET | `/api/work-items/:id` | [router] authenticate; requireAnyPermission('work.request', 'work.update.own', 'work.view_all') | apps/api/src/modules/workItems/routes.js:33 | apps/api/src/modules/workItems/controller.js:30 `getWorkItem` |
| 231 | POST | `/api/work-items` | [router] authenticate; requirePermission('work.create'); validate(workItemCreateSchema) | apps/api/src/modules/workItems/routes.js:35 | apps/api/src/modules/workItems/controller.js:8 `createWorkItem` |
| 232 | PATCH | `/api/work-items/:id` | [router] authenticate; requirePermission('work.update.own'); workItemController.guardWorkItemPatch; validate(workItemUpdateSchema) | apps/api/src/modules/workItems/routes.js:42 | apps/api/src/modules/workItems/controller.js:49 `updateWorkItem` |
| 233 | POST | `/api/work-items/:id/transition` | [router] authenticate; requirePermission('work.update.own'); validate(workItemTransitionSchema) | apps/api/src/modules/workItems/routes.js:51 | apps/api/src/modules/workItems/controller.js:71 `transitionWorkItem` |
| 234 | DELETE | `/api/work-items/:id` | [router] authenticate; requirePermission('work.create') | apps/api/src/modules/workItems/routes.js:58 | apps/api/src/modules/workItems/controller.js:62 `deleteWorkItem` |
| 235 | POST | `/api/work-items/:id/pause-request` | [router] authenticate | apps/api/src/modules/workItems/routes.js:62 | apps/api/src/modules/workItems/controller.js:136 `requestPause` |
| 236 | POST | `/api/work-items/:id/pause-request/cancel` | [router] authenticate | apps/api/src/modules/workItems/routes.js:63 | apps/api/src/modules/workItems/controller.js:137 `cancelPauseRequest` |
| 237 | POST | `/api/work-items/:id/pause-request/decide` | [router] authenticate | apps/api/src/modules/workItems/routes.js:64 | apps/api/src/modules/workItems/controller.js:138 `decidePauseRequest` |
| 238 | POST | `/api/work-items/:id/resume` | [router] authenticate | apps/api/src/modules/workItems/routes.js:65 | apps/api/src/modules/workItems/controller.js:139 `resumeStep` |
| 239 | GET | `/api/work-items/:id/help-requests` | [router] authenticate | apps/api/src/modules/workItems/routes.js:70 | apps/api/src/modules/workItems/controller.js:143 `listHelpRequests` |
| 240 | POST | `/api/work-items/:id/help-requests` | [router] authenticate | apps/api/src/modules/workItems/routes.js:71 | apps/api/src/modules/workItems/controller.js:144 `createHelpRequest` |
| 241 | POST | `/api/work-items/:id/help-requests/:helpId/replies` | [router] authenticate | apps/api/src/modules/workItems/routes.js:72 | apps/api/src/modules/workItems/controller.js:145 `replyToHelpRequest` |
| 242 | POST | `/api/work-items/:id/help-requests/:helpId/resolve` | [router] authenticate | apps/api/src/modules/workItems/routes.js:73 | apps/api/src/modules/workItems/controller.js:146 `resolveHelpRequest` |
| 243 | GET | `/api/workload` | [router] authenticate; seesWorkload | apps/api/src/modules/workload/routes.js:15 | inline at apps/api/src/modules/workload/routes.js:15 |
| 244 | GET | `/api/workload/:personId/steps` | [router] authenticate; seesWorkload | apps/api/src/modules/workload/routes.js:23 | inline at apps/api/src/modules/workload/routes.js:23 |
| 245 | PUT | `/api/workload/:personId/limit` | [router] authenticate; requirePermission('people.manage_operational') | apps/api/src/modules/workload/routes.js:31 | inline at apps/api/src/modules/workload/routes.js:31 |

Mount aliases (same router served at several prefixes):

- modules/profile/routes.js: `/api/me`, `/me`
- modules/people/routes.js: `/api/people`, `/api/users`, `/users`
- modules/referenceData/routes.js: `/api/reference-data`, `/api/reference`
- modules/calendar/plan.routes.js: `/api/calendar`, `/api/calendar-plans`, `/calendar-plans`
- modules/calendar/contentPiece.routes.js: `/api/content-pieces`, `/content-pieces`
- modules/media/routes.js: `/api/clips`, `/clips`
- modules/workItems/routes.js: `/api/work`, `/api/work-items`
- modules/submissions/routes.js: `/api/submissions`, `/submissions`
- modules/chat/routes.js (chatRouter): `/api/chat`, `/chat`

---

## 3b. Step (deliverable) state machine

### 3b.1 Step statuses and the allowed moves

Statuses (`WorkItem.status`, `apps/api/src/modules/workItems/model.js`): `Not Started`, `In Progress`, `Feedback`, `Pending`, `Blocked`, `Approved`, `Published`.

Allowed moves, `ALLOWED_TRANSITIONS` (`apps/api/src/modules/workItems/transition.service.js:21–29`), enforced in `transitionWorkItem` (`:39`, invalid move → `400 INVALID_TRANSITION`, `:85`):

| From | To | Action name (`:94–110`) | Who | Extra rules (file:line) |
|---|---|---|---|---|
| Not Started | In Progress | `start` | Step owner | Step must be unlocked and not manually paused (`assertNotManuallyPaused`, `:90`). |
| Not Started | Blocked | `mark_blocked` | Owner | Reason from `BLOCKER_REASONS` required (`:271–277`, `BLOCKER_REASON_REQUIRED`). Also via `POST /api/blockers` (`apps/api/src/modules/blockers/service.js:18`, sets status at `:91`). |
| In Progress | Feedback / Pending | `submit_for_approval` | Owner | Must have started (`MUST_START_BEFORE_SUBMIT`, `:248`). While workspaces are locked this route refuses it (`USE_SUBMIT_LINK`, `:235`): use **submit-link** (§3b.2). |
| In Progress | Blocked | `mark_blocked` | Owner | As above. |
| In Progress | Approved | (review) | Reviewer only through the review flow | Review steps refuse it here (`USE_REVIEW_FLOW`, `:189`); self-approval refused (`FORBIDDEN_SELF_APPROVAL`, `:119`); reviewer must decide on the step's calendar (`assertDecidesOn`, `:122`). |
| In Progress | Published | `mark_as_posted` | Post step: someone with `publish.post` on the calendar (`:206`) | Needs a valid live post URL (`isLivePostUrl`). Posting effects at `:361`, `:382`. |
| Feedback | In Progress | `start` (= **Start rework** by the owner) | Owner; a reviewer with `review.decide` who is not the owner may also move it (`:197`) | |
| Feedback | Pending / Approved / Blocked | as above | | Approve only via review flow. |
| Pending | Approved | `approve` | Reviewer (review flow) | `apps/api/src/modules/submissions/reviewDecision.js:224` → `transitionWorkItem(..., 'Approved', { reviewDecision: true })` (`:253`). Refused while a later-step reopen pause holds the step (`:143`). |
| Pending | Feedback | `request_revision` | Reviewer (review flow) | `apps/api/src/modules/submissions/service.js:812` → `applyChangesRequested` (`reviewDecision.js:70`). |
| Pending | In Progress / Blocked / Published | | Owner (own step) | An owner cannot pull a step out of review while its version waits (`assertOwnerCanLeaveReview`, `reviewDecision.js:56`, `SUBMISSION_AWAITING_REVIEW`). |
| Blocked | In Progress | `resolve_blocker` | Owner, or `blocker.resolve.any` (`:257–263`) | Also `apps/api/src/modules/blockers/service.js:167` (`resolveBlocker`). Closes open blocked/pending intervals. |
| Blocked | Not Started | | | |
| Approved | Published | `mark_as_posted` | `publish.post` | |
| Approved / Published | Feedback / In Progress | **reopen** | `review.decide`, not the owner, on the step's calendar (`:126–141`, `FORBIDDEN_REOPEN`) | Only a finished review step, never once posted or handed over (`assertCanReopen`, `apps/api/src/modules/workItems/reopen.js:34`). Later steps are paused (`pauseLaterSteps`, `reopen.js:92`) and resume when it is approved again (`resumePausedSteps`, `reopen.js:117`). |

Global guards in `transitionWorkItem`: read-only roles refused (`:58–63`, `FORBIDDEN_ACTION`); own-scope users (executives) only on their own steps (`:65–70`, `FORBIDDEN_OWNERSHIP`); worker actions only by the owner (`:209–215`).

### 3b.2 "Waiting for approval" vs "Changes requested" (important for bugs)

A step submitted with links is saved as **`Feedback`**, not `Pending`: `submitStepLinks` (`apps/api/src/modules/submissions/service.js:442`) → `saveSubmittedVersion` (`:316`, sets `workItem.status = toStatus` with default `'Feedback'`, `:340`). The two meanings of `Feedback` are told apart by the latest version's status (`apps/api/src/modules/workItems/reviewState.js`, shared `stepReviewState`):

| Step status | Latest version (`Submission.status`) | Shown as |
|---|---|---|
| `Feedback` or `Pending` | `submitted` (sent after the last decision) | Waiting for approval (`isAwaitingDecision`, `reviewDecision.js:44`; `AWAITING_STATUSES = ['Pending','Feedback']`, `:24`) |
| `Feedback` | `changes_requested` | Changes requested; owner must Start rework (`REWORK_NOT_STARTED`, `reviewDecision.js:88`) |

**One label (H1, 6 Dec).** `stepStatusLabel` (`@mmp/shared`) is the one step label, built on `stepReviewState` and the latest version (or `awaitingReview`): Skipped, Locked, Waiting for approval, Changes requested (rework not started), Rework in progress, then the plain words (Not started, In progress, Blocked, Approved, Published). The Review Hub (list and step panel, `reviewHub/service.js`), Review Studio (owner header `ownerStatus`, version list via `submissionStatusLabel` with IST short dates), Work Detail and My Work use it. Before H1 the hub mapped the raw `Feedback` status to "Changes requested", so a waiting v1 showed "Changes requested" (B1). The Tracker, Calendar, work list and plan grid already used `awaitingReview` / `withDisplayStatus` and are unchanged.

**Never overdue while waiting (H1).** A step whose latest version is waiting for review is never overdue: the wait is the approver's. One rule everywhere: the shared time labels (`stepTimeLabels` takes the `reviewState`; `evaluateSteps` reads each open step's latest version), the engine's `stepOverdueDays` (3i), Dashboard v2 `overdueNow` and the board, Reports (overdue bucket, overdue steps, days overdue), the Tracker, My Work (its Overdue group: a waiting step past due sits under Upcoming), Work Detail, the Calendar's `isOverdue` (now also by IST day and never for a locked step), the Team directory's current step, the pipeline stepper, the profile KPIs and the overdue reminder job. A step sent back and still in rework past its due day is overdue, labelled "Rework overdue N days". The Review Studio queue's `waitingDays` is in IST calendar days.

**Review Hub v2 API (H1; UI in H2).** `GET /api/review-hub/v2?tab=&calendar=&q=&page=` and `/v2/counts` (`reviewHub/v2.service.js`) build every list and every count with the same code. One item shape: `kind` (`work_review`, `plan_rows`, `row_edit`, `row_delete`, `plan_move`, `pause`, `flag`, `sent_back`, `history`, `my_request`), `id`, `title`, `shortTitle` (≤ 90), `calendar`, `step`, `type`, `owner` / `requester` (names), `reason`, `comment`, `dueDate` (IST key) and `dueLabel`, `priority`, `statusLabel`, `submittedState` (`on_time` / `late`, the latest version against the due day: the delay-reason rule) with `daysLate`, `waitingDays` (IST days), `overdue` / `overdueDays` / `overdueLabel` (only a worker who has not submitted: rework past due), `subState` (`not_started` / `rework`), `requestType`, `plan` {id, code, title, kind}, `canAct`, `link`, plus plain-word labels. Added for H2: `stepId` (the step behind every step-based item, pause and flag included; their `id` stays the request or flag id), `version` and `submittedAt` (the step's latest version), `rowCount` (plan-row items, the SM Manager's own included); null where they do not apply. Tabs: approvers (Creative Manager, Growth Manager by the resolver; admin every calendar; never their own work, plan or request) and the read-only heads (`canAct` false, total 0): Work reviews, Calendar approvals (plan rows per plan, edit / delete / move requests, kept together per plan), Pause requests, Flagged (round 4) to do; Sent back and History (last 30 days, 20 a page) to follow. SM Manager: Sent back to me (rows and requests, with the approver's comment), Waiting for the approver, My steps sent back, History. Executive: Needs my action, Waiting for approval, History. To-do order: overdue or Urgent first, then longest waiting, then due soonest. `total` = the items this person must act on. Links: a work review → Review Studio for that version; plan items → monthly `/calendar/plan-grid?calendar=&month=&plan=&review=<rowId|move>`, individual `/calendar?tab=plans&planId=&review=<rowId|move>` (`review=` is read from H2/H3); pause and flag: decided in the hub (null); sent back → Work Detail (steps) or the grid row (plan rows and requests). Bad `calendar` or `page` → 400 `INVALID_PARAMS`.

`Pending` is still written by the Shoot clip flow (`submitClipsForApproval`, `apps/api/src/modules/media/service.js:762` → `:870`) and legacy paths. Any query that filters on `status: 'Pending'` alone misses link-submitted steps waiting for review; lists use `markAwaitingReview` / `awaitingReviewIds` (`reviewState.js`).

`submit-link` refusals (`submissions/service.js:442–475`): not the owner (`FORBIDDEN_OWNERSHIP`), Post step (`POST_STEP_NOT_SUBMITTED`), skipped (`STEP_SKIPPED`), locked (`STEP_LOCKED`), manually paused, `Not Started` (`MUST_START_BEFORE_SUBMIT`), `Blocked` (`STEP_BLOCKED`), already `Approved`/`Published` (`ALREADY_DECIDED`), already waiting (`SUBMISSION_AWAITING_REVIEW`), rework not started, invalid link (`INVALID_OUTPUT_URL`; any `https` link, Design up to 20, others 1).

**Submitting without a link (3 Dec).**
- **Which steps.** Shoot, Edit and Design may be submitted with no link: `stepRequiresLink` and `LINK_OPTIONAL_STAGES` (`packages/shared/src/index.ts:923-924`). The schema `stepLinkSubmitSchema` (`:929`) allows 0 to 20 links. `cleanSubmitLinks` (`apps/api/src/modules/submissions/service.js:407`) still answers `LINK_REQUIRED` for Script and Content. Shoot and Edit take 0 or 1 link (`ONE_LINK_ONLY` above that); Design takes 0 to 20.
- **Status and other checks.** The status is `Feedback` with a `submitted` version, exactly as with a link, and every other refusal above is unchanged.
- **What is stored.** A no-link version is `kind: 'link'` with `files: []`, `fileUrl: ''` and `linkUrl: ''`. No new kind or status was added, and `deliverableUrl` is not set.
- **Owner's button.** "Shoot done – Submit" / "Edit done – Submit" / "Design done – Submit" (`apps/web/src/lib/stepLinks.tsx`), also after rework. The link field is marked optional.
- **Approver's screens.** Review Studio and Work Detail show the in-person warning for these three steps above Approve / Request changes. Approve still needs a 1–5 rating, and Request changes still needs a comment.
- **Missing link on screen.** Where the link would be, the screens say "Submitted without a link — verify in person", or "No link — verified in person" once approved. That covers Review Studio, Review Hub history (`noLink` on the `submitted` event), Work Detail (deliverable, approved output, earlier steps, previous step, design handover). The Published page falls back to the live post, and a chat share has no preview.

### 3b.3 Flags beside the status

| Flag | Meaning | Set / cleared |
|---|---|---|
| `isLocked` / `unlockedAt` | Waiting for the previous step | Created locked except the first step (`apps/api/src/modules/calendar/plan.service.js:1247`); unlocked when the previous step is approved (`unlockNextStage`, `transition.service.js:665`; owner notified `stage_unlocked`, unowned → `step.needs_owner` recipients). |
| `isSkipped` | Step not needed | `PATCH /api/content-pieces/:id/stages/:stageKey/skip`, only while `Not Started` (`apps/api/src/modules/calendar/contentPiece.service.js:484`). |
| `pauseState` (`requested` / `paused`) | Owner-requested pause, lead approves | `apps/api/src/modules/workItems/pause.service.js:98` (request), `:212` (decide), `:298` (resume), hourly cleanup `:471`, reminders `:505`. |
| `pausedBy` | Held because an earlier step was reopened | `reopen.js:92` / `:117`. |
| `awaitingReview` | Computed on read, not stored | `reviewState.js`. |
| `delayReasons` (display only) | Why a step was submitted, or a Post step posted, after its deadline | Late = today's IST date after the deadline's (shared `isLateSubmission`). Every submit path checks before saving (`checkDelayReason`, `apps/api/src/modules/workItems/delayReason.js`): `submit-link`, `/submit`, `submit-clips`, the owner's transition submit, and Post `mark_as_posted`; resubmits too. Late with no reason, or a note under 10 characters → `400 DELAY_REASON_REQUIRED`; a category not in `DELAY_REASONS` → `400 DELAY_REASON_INVALID`. On time, a reason sent is ignored. After the save, one entry is pushed (`recordDelayReason`) plus ActivityEvent `delay_reason_given`; no notification. The upstream delay (previous step approved after its own deadline, shared `upstreamDelay`) is worked out by the server. Not a status and not used in ratings, rankings or measures. |

### 3b.4 Plan rows, plans and other state

| Entity | States | Moves (file:line) |
|---|---|---|
| Plan row (`ContentPiece.rowStatus`) | `draft` → `submitted` → `changes_requested` / `approved` | Save (SM Manager only, `editsPlans`): `POST /api/calendar-plans/grid/rows` (`apps/api/src/modules/calendar/planGrid.service.js:755` `saveGridRows`) or `PATCH /api/calendar-plans/:id/rows/:rowId` (`plan.service.js:711`). Submit: `plan.service.js:938` (row), plan submit. Decide: `reviewPlan` `plan.service.js:1415` (`approve_all`, `approve_selected`, `request_changes`, `request_changes_all`; `reject` retired). Approval generates steps all-or-nothing (`generateStagesForApprovedRow`, `:1307`). Delete row `:829` (approved: by request) / plan `:1709` (refused while it has approved rows). |
| Edit request on an approved row (`ContentPiece.pendingEdit.status`, `apps/api/src/modules/calendar/contentPiece.model.js:127`) | none → `pending` → `changes_requested` → `pending` (resubmit) …; `pending` → `applying` → cleared (approved); `pending`/`changes_requested` → cleared (withdrawn) | Store / resubmit: `storeRowEditRequest` `editRequest.service.js:109` (reason required; cells merged with the open request; approvers told `row_edit_requested`). Decide: `decideRowEdit` `:213` (approve: atomic claim to `applying`, `rowFingerprint` stale check `planGrid.service.js:603`, then the grid apply path with `applyEditRequest` → `checkApprovedEdit` `:498` and `applyApprovedEdit` `:615`; failure puts it back to `pending`. request_changes: comment, SM Manager told `row_edit_changes_requested`). Withdraw: `:295`. `kind: delete` applies `performRowDelete` `plan.service.js:873`. Row history: `row.edit_requested`, `row.edit_resubmitted`, `row.edit_changes_requested`, `row.edit_approved`, `row.edit_withdrawn` (`rowHistory.js`). Started-work lock (`isStepStarted`, `packages/shared/src/index.ts:778`: `startedAt` set or status not `Not Started`): a started step's owner and deadline never change, the workflow never changes once any step started, and the publish date cannot move before a started step's deadline (checked when sent and when approved). |
| Edit request screens and counts (7 Dec) | as the row above | Same path for monthly and individual plans: the plan grid (cells and row details) and the Plans tab row form both end in `saveGridRows`; an approved row answers 202 `edit_requested` (grid) or 200 `editRequested: true` (`PATCH …/rows/:rowId`). The web no longer applies new-row date rules to an approved row's started or untouched steps before sending (`approvedEditErrors`, `apps/web/src/pages/calendar/planRowSteps.ts`); the server rules are unchanged. Started steps (`startedStages` = `isStepStarted` or a submitted version) show "Started — can't change"; delete of a started row is switched off with "Work has started — can't delete" (server: `409 ROW_HAS_STARTED_WORK`). Counts come from the row history through one shared helper (`packages/shared/src/planEdits.ts`; API `apps/api/src/modules/calendar/planEditHistory.js`): per row `editsApproved`, `editsSentBack`, `editsWithdrawn`, `editPending`, `pending`, `deletesRequested`; per plan the same plus `rowsEdited`; per calendar and month over its monthly and individual plans. Each send is one request; a send while one is waiting replaces it; a send after a send-back is a new one. Plan moves are listed in the history, not counted. No ranking and no per-person figures. |
| Individual plan rows (`CalendarPlan.kind = 'individual'`, `7ec2f32`) | as plan rows | Submitting needs an owner on every step (the Post owner too when the calendar has a poster), checked by the shared validator (`MISSING_REQUIRED_FIELDS` / `MISSING_POSTING_OWNER` on `stages.<step>.ownerId`). Individual plans keep their planned dates as saved at submit (no re-spread). |
| Submitted row lock (`7ec2f32`) | `submitted` | `PATCH /api/calendar-plans/:id/rows/:rowId` on a submitted row answers `409 ROW_SUBMITTED_LOCKED` ("owners and dates cannot be changed while awaiting review"); the approver decides first, then the SM Manager edits a sent-back row. |
| Review Hub plan requests (`e0ed54a`) | — | The Review Hub's Calendar approvals tab (since H2; the old Plans approval tab, `PlansApprovalTab.tsx`, was removed in H4) lists approved rows with a pending edit or delete request and plans with a pending move request, with Approve / Request changes; plan summaries carry `pendingEditRowCount`. After an approved edit each person is told once (see the edit-request row above): a deadline-only change sends `stage_deadline_changed`, details send `post_details_changed` (naming any new deadline), a new owner gets `stage_assigned`, and on a workflow change the new flow's owners get one `stage_assigned` each. |
| Plan move request (`CalendarPlan.pendingMove.status`, `apps/api/src/modules/calendar/plan.model.js:27`) | `pending` → `changes_requested` / `applying` → cleared | `requestPlanMove` `editRequest.service.js:413`, `decidePlanMove` `:442`, `withdrawPlanMove` `:506`. Only for plans with approved rows. |
| Request version (`pendingEdit.version`, `pendingMove.version`) | 1, 2, 3, … per row or plan (never reused) | Set on every store (`storeRowEditRequest` / `requestPlanMove`). A decision names the version it saw; anything else is `409 EDIT_REQUEST_CHANGED`, and the web reloads with "This request was updated, review it again". |
| Plan (`CalendarPlan`) | Derived: `Draft`, `Submitted`, `Changes requested`, `Approved`, `Approved with pending rows` | `derivePlanStatus` (`packages/shared/src/index.ts:2027`; `CALENDAR_PLAN_KINDS` `:1981`). `kind`: `monthly`, `individual` (`project` still in the enum, unused). |
| Version (`Submission.status`) | `draft`, `submitted`, `approved`, `changes_requested` | `submissions/service.js:315`, `reviewDecision.js:183` (`claimSubmission`). |
| Clip (`MediaItem.status`) | `uploading`, `uploaded`, `waiting_review`, `approved`, `reshoot_needed` | `apps/api/src/modules/media/service.js:707`, `:723`. |
| Pause request | `pending`, `cancelled`, `rejected`, `approved`, `resumed` | `pause.service.js`. |
| Help request | `open`, `resolved` | `apps/api/src/modules/workItems/helpRequest.model.js`; routes `/api/work-items/:id/help-requests…`. |
| Blocker | `Active`, `Resolved` | `blockers/service.js:18`, `:167`. |
| Access request | `pending`, `approved`, `rejected`, `info_needed` | `apps/api/src/modules/access/service.js:259`, `:321`, `:361`. |

---

## 3c. Deliverable types → steps → deadlines (`@mmp/shared`)

Types: `DELIVERABLE_TYPES_CONFIG` (`packages/shared/src/index.ts:1716`). Steps: `getPipelineForContent` (`:1783`). Row workflows: `ROW_WORKFLOWS` / `workflowOptionsFor` (`:1835–1863`). Offsets: `STAGE_DUE_OFFSETS` (`:1940`), counted back in calendar days from the posting date F. Review steps: `REVIEW_STAGES` = Content, Script, Shoot, Design, Edit (`:1711`); Post is not reviewed.

| Type(s) | Postable | Workflow (flags) | Pipeline key | Steps | Deadlines (F − days) |
|---|---|---|---|---|---|
| Reel | yes | Full (`needsScript`, `needsShoot`) — default | `reel_a` | Script → Shoot → Edit → Post | Script 8, Shoot 5, Edit 2, Post 0 |
| Reel | yes | Shoot + Edit | `reel_b` | Shoot → Edit → Post | Shoot 5, Edit 2, Post 0 |
| Reel | yes | Edit only (needs a source video: app upload or `https` link) | `reel_c` | Edit → Post | Edit 2, Post 0 |
| Static Post, Carousel Post | yes | With content — default | `design` (`design_postable`) | Content → Design → Post | Content 5, Design 2, Post 0 |
| Static Post, Carousel Post, Story | yes | Design only (`needsContent=false`) | `design` | Design → Post | Design 2, Post 0 |
| Story | yes | With content — default | `design` | Content → Design → Post | Content 5, Design 2, Post 0 |
| Poster ("Print Poster"), Brochure, Flyer, Banner, Standee, Certificate, ID Card, Presentation, Newsletter, Merchandise, Other | no | With content — default, or Design only (`needsContent=false`) | `design` (`design_non_postable`) | Content → Design (handover), or Design only | Content 5, Design 2 |
| Other, with chosen steps (`ContentPiece.customStages`) | when Post is chosen | the steps the SM Manager ticks (any of Content, Script, Shoot, Design, Edit, Post, kept in that order) | `design` | the chosen steps | each step's usual offset (`USUAL_STAGE_OFFSETS`): Script 8, Shoot 5, Content 5, Edit 2, Design 2, Post 0 |

Every deliverable type now has a workflow choice (`workflowOptionsFor`; `d0624ab` added Design only to all design types, Story and Other included), so the grid's quick fixes can offer "Use Design only" for any design row. "Other" can also take an explicit list of steps (`customStages`, `96d200a`): the grid row, row panel and Plans tab show step toggles for it, and the steps come from that list in the order above. The grid has Design owner and Design deadline columns (`7a151be`).

Submit links: Script and Content need one https link. Shoot and Edit take 0 or 1 link, and Design 0 to 20 (`stepRequiresLink`, `packages/shared/src/index.ts:924`); with no link, the calendar's approver verifies the work in person (§3b.2). Post is marked posted with its live link.

Deadline rules:
- One IST calendar date (`'YYYY-MM-DD'`): `istDateKeyToDate(key)` / `dateToIstDateKey(date)` (`packages/shared/src/planRows.ts`) convert between IST date keys and stored `Date`s (00:00 UTC) independently of the server or browser time zone.
- Automatic deadlines (`autoDeadlineKeys`, `packages/shared/src/planRows.ts`, rule from `7a151be`): each step keeps its usual offset before the publish day F, clamped to today when that would be in the past; when fewer than 2 days are left before F, every step is due on F. A publish date already in the past keeps the usual offsets. Steps a pipeline has no offset for (an "Other" row's chosen steps) use `USUAL_STAGE_OFFSETS`, in the planner and in the approval fallback `calculateStageDueDate` alike.
- Grid / validator: `normalDeadlineKeys` + `autoDeadlineKeys` (`packages/shared/src/planRows.ts`). Automatic deadlines are never before today when saved; at approval, `prepareStagesForRow` copies the row's planned deadlines (`stagePlan`) as-is without recalculating them (even if now in the past, so the step shows as overdue).
- Step generation fills a step with no planned deadline from the same `autoDeadlineKeys` the planner uses (`prepareStagesForRow`, `apps/api/src/modules/calendar/plan.service.js`; follow-up to `bf3dd21`): usual offsets, never before today IST, every step on the publish day when fewer than 2 days are left. It used to call `calculateStageDueDate`, which had no clamp, so a reel approved 7 days before its publish date got a Script deadline of yesterday. `calculateStageDueDate` (`packages/shared/src/index.ts`) is kept for the raw offsets but no longer used at approval.
- Deadlines that can still be in the past when a step is created or moved: a planned deadline copied at approval (manual, or an automatic one saved at submit when approval comes days later), individual plans (dates kept as saved), the Tracker reschedule of a post that is not approved (unstarted steps shift with no clamp), and standalone work items. Approved posts change dates only through edit requests, which the shared validator checks (`PAST_DATE`).
- `WorkItem.deadline` is the one source of truth for step deadlines, and `WorkItem.dueDate` is kept in sync with it via the `pre('validate')` hook (`apps/api/src/modules/workItems/model.js`) and all write paths (`plan.service.js`, `contentPiece.service.js`, `editRequest.service.js`). Overdue (`isPastDueDay`) and At Risk (`stepIsAtRisk`) both evaluate against IST calendar days.
- "Poster" typed in the grid or an upload means Static Post; the stored print type is `Poster` (label "Print Poster").
- Legacy work types (Cover Image, Thumbnail, Meta Ad Creative, …) are kept for old records (`:1752`, `WorkItem.workType` enum).

---

## 3d. Role permissions

Source: `PERMISSION_CATALOG` (`packages/shared/src/index.ts:4730`) and `SYSTEM_ROLES` (`:4840`). The CASL ability (`apps/api/src/lib/permissions.js:8`) is built from the same list: the locked `admin` role gets `manage all`, every other role `can(key, 'all')` for each of its keys. Route guards call the shared resolver (`apps/api/src/lib/accessResolver.js`, `apps/api/src/lib/roleAccess.js`), which also applies per-calendar WorkflowConfig (`apps/api/src/modules/accessConfig/workflowConfig.model.js:48`: `reviewers`, `planApprovers`, `posters`, `fallbackApprovers` per calendar) and a person's calendar limit.

Catalog keys (39): `calendar.view`, `calendar.plan`, `calendar.approve`, `assignment.view`, `assignment.override`, `people.assign`, `work.view_all`, `work.create`, `work.request`, `work.update.own`, `work.manage_steps`, `blocker.resolve.any`, `review.decide`, `review.read_all`, `feedback.view_all`, `feedback.give`, `feedback.respond`, `revision.classify`, `publish.post`, `publish.edit_live_link`, `people.view`, `people.manage_operational`, `team.profile.view`, `team.profile.report`, `analytics.team`, `report.view`, `chat.use`, `chat.read`, `chat.group.create`, `chat.moderate`, `chat.mention_all`, `chat.share_asset`, `chat.revoke_share`, `chat.manage_groups`, `user.approve`, `user.manage`, `automation.manage`, `settings.manage`, `settings.access.manage`.

| Role key (label) | Data scope | Read-only | Takes steps | Permissions |
|---|---|---|---|---|
| `admin` (Admin) | all | no | no | every key (locked role; CASL `manage all`) |
| `creative_head` (Marketing Head) | all | **yes** | no | `calendar.view`, `work.view_all`, `feedback.view_all`, `assignment.view`, `people.view`, `analytics.team`, `report.view`, `chat.read`, `team.profile.view`, `review.read_all`, `team.profile.report` |
| `production_head` (Production Head) | all | **yes** | no | same as Marketing Head |
| `creative_lead` (Creative Manager) | all | no | no | `calendar.view`, `work.view_all`, `feedback.view_all`, `assignment.view`, `people.view`, `people.assign`, `calendar.approve`, `feedback.give`, `feedback.respond`, `revision.classify`, `assignment.override`, `work.update.own`, `analytics.team`, `report.view`, `chat.use`, `chat.group.create`, `chat.moderate`, `team.profile.view`, `review.decide`, `review.read_all`, `people.manage_operational`, `team.profile.report`, `chat.mention_all`, `chat.share_asset`, `chat.revoke_share` |
| `growth_lead` (Marketing Growth Manager) | all | no | no | same as Creative Manager |
| `sm_manager` (SM Manager) | all | no | **yes** | `calendar.view`, `calendar.plan`, `work.create`, `assignment.override`, `work.update.own`, `feedback.respond`, `analytics.team`, `report.view`, `people.view`, `chat.use`, `chat.group.create`, `chat.moderate`, `team.profile.view`, `work.manage_steps`, `blocker.resolve.any`, `publish.post`, `publish.edit_live_link`, `review.read_all`, `chat.mention_all`, `chat.share_asset` |
| `executive` (Executive = production worker) | **own** | no | **yes** | `work.update.own`, `work.request`, `feedback.respond`, `chat.use` |
| `viewer` (Viewer) | all, no contact details | **yes** | no | `calendar.view`, `work.view_all`, `analytics.team`, `report.view` |

Rules applied on top (from code):
- Decisions by calendar: `decisionCalendarsFor` (`packages/shared/src/index.ts:84`): `growth_lead` → Ads; `creative_lead` → every calendar except Ads; `admin` → all. Overridable per calendar in WorkflowConfig. **VERIFY** the live WorkflowConfig records in production (the defaults apply when none exist).
- Plan rows are edited by the SM Manager only: `editsPlans` (`apps/api/src/lib/roleAccess.js:43`) = holds `calendar.plan` and not `calendar.approve`. Admin holds every key, so Admin (like the Creative Manager and Marketing Growth Manager) approves or requests changes but gets 403 on row writes, Tracker owner/deadline/skip/reschedule of approved posts, team reassign of approved posts' steps, and plan delete/move. Approved rows change only by an edit request the calendar's approver (`calendar.approve` on that calendar, fallback per WorkflowConfig, Admin as backup) decides. The web follows the same rule (`canEdit` from `GET /grid`; Plans tab `editsPlanRows`).
- Never on your own work: `SELF_FORBIDDEN_PERMISSIONS` = `review.decide`, `revision.classify`, `calendar.approve` (`packages/shared/src/index.ts:4807`).
- Read-only roles: every write refused (`403 READ_ONLY_ROLE`, `apps/api/src/middleware/auth.js:122`) except their own account.
- Own-scope (`executive`): other people's profiles and team pages answer 404 (`notFoundForWorkers`, `apps/api/src/modules/team/routes.js:14`).
- Step eligibility by job role (`effectiveStepsFor`): Writer → Script, Content; Cinematographer → Shoot; Graphic Designer → Design; Video Editor → Edit; All Rounder → all five; Post → SM Managers who are posters on that calendar.

---

## 3e. Frontend routes and navigation

Routes: `apps/web/src/App.tsx`. All except `/login`, `/set-password`, `/unauthorized` are wrapped in `ProtectedRoute` (signed in). Extra guard props as written in the route:

| Line | Path | Extra guard | Page |
|---|---|---|---|
| 180 | `/login` | — | LoginPage |
| 181 | `/set-password` | — | SetPasswordPage |
| 182 | `/unauthorized` | — | UnauthorizedPage |
| 185 | `/` | — |  |
| 191 | `/dashboard` | — | DashboardPage (D2: the leadership dashboard on `/api/dashboard/v2`; an own-scope user is sent to `/my-work`) |
| 201 | `/dashboard/legacy` | — | Navigate → `/dashboard` (D4: the old dashboard page was removed) |
| 205 | `/my-work` | `readOnlyRedirect="/dashboard"` | MyWorkPage (D3: for roles that take steps, "Your day" on `/api/dashboard/v2/me` sits above the unchanged list, `MyDaySection.tsx`; `?calendar=` filters it) |
| 214 | `/calendar` | — | CalendarPage |
| 226 | `/published` | — | PublishedPage (14 Dec rework: header and subtitle like Reports; Posted / Handed over tabs with counts; one filter row from 640 px (month ‹ › and All, Calendar incl. "No calendar", Type of the current tab, Search), a Filters bottom sheet below it, removable filter chips; type summary line; Grid (4/3/2/1 columns, equal cards with a 4:5 picture: YouTube thumbnail or a type placeholder with platform badge and calendar dot, never a live frame) or List (`?view=list`); ⋯ menu with Copy link, Edit live link (`canEditLiveLink`), Open work; side panel on `?item=<id>` with the embed only on "Load preview", live link and caption with Copy, planned vs posted date, credits, final output when allowed; react-query with the previous page kept; skeleton, error with Retry, empty states by cause. All filters in the URL.) |
| 238 | `/calendar/plan-grid` | `permission="calendar.view"` | PlanGridPage |
| 252 | `/work` | — | WorkListPage |
| 264 | `/work/:id` | — | WorkDetailPage |
| 276 | `/work/:id/writing-studio` | — | WritingStudioPage |
| 284 | `/work/:id/write` | — | WritingStudioPage |
| 294 | `/work/:id/workspace` | — | MediaWorkspacePage |
| 302 | `/work/:id/shoot` | — | MediaWorkspacePage |
| 310 | `/work/:id/edit` | — | MediaWorkspacePage |
| 318 | `/work/:id/design` | — | MediaWorkspacePage |
| 326 | `/work/:id/post` | — | MediaWorkspacePage |
| 334 | `/work/:id/review` | — | ReviewStudioPage |
| 346 | `/feedback/review-studio` | — | ReviewStudioPage |
| 356 | `/feedback/review` | — | ReviewStudioPage |
| 375 | `/feedback` | `RoleBoundary anyOf feedback.respond, feedback.view_all, review.read_all` | ReviewHubPage (H2: the Review Hub on `/api/review-hub/v2`; see "Review Hub (H2)" below) |
| 388 | `/feedback/legacy` | — | Navigate → `/feedback` (H4; the old hub page was removed) |
| 382 | `/workload` | `permission="people.view"` | TeamWorkloadPage |
| 396 | `/team` | `permission="people.view"` | TeamDirectoryPage |
| 413 | `/team/:id/report` | `permission="team.profile.report"` | ProfileReportPrintPage (R5: the person's print view on `/api/reports/v2/export`, person from the route; quality block and coaching note) |
| 423 | `/team/:id/report/legacy` | — | Navigate → `/team/:id/report` (R6; the Phase 8 print layout was removed) |
| 419 | `/team/:id` | — | WorkerProfilePage (R4: tabs Overview, Work, **Report** (replaces Performance; `?tab=report`, `ProfileReportTab` on the shared report kit with the person fixed), Ratings, Activity, Changes Log / Reviews; the KPI strip, the Work figures cards and the time summary are removed, the old PDF/CSV download stays on Overview until R5) |
| 431 | `/team/members/:id/work` | — | Navigate |
| 441 | `/todo` | — | Navigate |
| 451 | `/issues` | `permission="people.view"` | IssuesBlockersPage |
| 471 | `/reports` | `permission="report.view"` | ReportsOverviewPage (R2: the reports engine page; R3: `?work=<contentPieceId>` opens the work detail panel, ReportWorkPanel); rework card, sortable Reworks column, "Has rework" filter (`rework=has`); the work panel shows "Total reworks N" and per step "Rework N rounds", expandable) |
| 483 | `/reports/legacy` | — | Navigate → `/reports` (R6; the Phase 7 page was removed) |
| 488 | `/reports/print` | `permission="report.view"` | ReportsPrintPage (R5: the report's print view on `/api/reports/v2/export` with the URL filters) |
| 484 | `/reports/legacy/print` | — | Navigate → `/reports` (R6) |
| 485 | `/reports/projects/:id` | — | Navigate → `/reports?work=<id>` (R6: opens that work in the Reports work panel; the Project KPI page was removed) |
| 513 | `/people` | — | Navigate |
| 523 | `/admin/users` | — | Navigate |
| 533 | `/admin/live` | `requiredPermission="user.manage"` | LiveStatusPage |
| 545 | `/admin/access-requests` | `requiredPermission="user.approve"` | AccessRequestsPage |
| 557 | `/settings/access` | `requiredPermission="settings.access.manage"` | AccessApprovalsPage |
| 569 | `/welcome` | — | Navigate |
| 579 | `/profile` | — | WorkerProfilePage (own profile; the Report tab asks `/api/reports/v2?person=<self>`, the only report an Executive can open) |
| 591 | `/settings` | — | SettingsPage |
| 603 | `/chat` | — | ChatPage |
| 615 | `/chat/:channelId` | — | ChatPage |
| 629 | `/account` | — | Navigate |
| 637 | `/my-account` | — | Navigate |
| 647 | `/notifications` | — | NotificationsPage |
| 658 | `*` | — | Navigate |

Navigation (`apps/web/src/components/Layout.tsx:220–506`) picks one of three menus:

| Menu | Who (flag, line) | Items |
|---|---|---|
| Worker | `access.isOwnScope` (`:184`) = `executive` | My Work (landing), Creative Calendar, Published, Review Hub, Notifications |
| Planner | `calendar.plan` and not the locked admin (`:186`) = `sm_manager` | My Work, Creative Calendar, Published, Work · Review Hub (H4), Team Workload, Issues and Blockers, Reports · Team Directory |
| Leadership | everyone else (`admin`, `creative_lead`, `growth_lead`, `creative_head`, `production_head`, `viewer`) | Creative Calendar, Published, Work, Review Hub (if `feedback.view_all` or `review.read_all`, `:197`) · Team Workload, Issues and Blockers (if `people.view`, `:198`), Reports · Team Directory (if `people.view`), Access Requests (if `user.approve`, with pending badge), Live Status (if `user.manage`), Access & Approvals (if `settings.access.manage`) |

**Review Hub (H2, 6 Dec).** `/feedback` renders `ReviewHubPage.tsx` on `GET /api/review-hub/v2?tab=&calendar=&q=&page=` and `/v2/counts`. Header "Review Hub" and one line per role: approvers "Things waiting for your decision", read-only heads "What is waiting across the team", SM Manager "Your requests and what came back to you", Executive "Your work in review"; "Open Review Studio" only with `review.decide`. One toolbar row: TO DO and TO FOLLOW pill groups with counts (from `/v2/counts`), search (debounced) and a calendar select; `tab`, `q`, `calendar` and `page` live in the URL. There is no Requests box: plan-row requests are the Calendar approvals tab. One card per item: kind icon, `shortTitle` (2 lines, full title on hover), chips (step, type, calendar, Urgent), one status line (who, version, on time / late, waiting N days, due date or "Rework overdue N days"; IST short dates) and the reason or comment. Primary button by kind: work review "Review →" (Review Studio), calendar items "Review in calendar →", pause Approve / Reject inline (reject needs a message), flag Classify inline (`POST /api/revisions/flags/:id/classify`), sent back and history "Open", the Executive's own steps Start rework / Resubmit (the existing transition and submit dialog). ▸ History opens the step timeline inline (`/api/review-hub/steps/:id/timeline`); there is no side panel. Calendar approvals are grouped per plan (code, title, calendar, requester; one line per item: New rows N / Edit / Delete / Move with reason and age; one "Review in calendar →" per plan). Sent back is split into "Not started" and "Rework in progress". Read-only roles see no action buttons. Loading skeletons, empty states per tab and an error with Retry. After any action the list and `/v2/counts` are reloaded (and the menu badge, see H4 below). History pages 20 at a time. Old links keep working: `?tab=` values of the old page map to the new tabs (`stages` and `waiting` → Work reviews, `flagged` → Flagged), `?request=` and `?workItemId=` as in H4 below, and `?step=` opens that card. At 360 px the pills scroll sideways, cards are full width and every control is at least 44 px.

**Approved row edits, edit counts and history (7 Dec).** Monthly and individual plans use the same components (`apps/web/src/pages/calendar/planEdits.tsx`). Plan grid: an approved row's cells open row details for the SM Manager; row details send the change with a reason ("Send edit for approval" → "Sent to the approver for approval", row badge "Edit waiting for approval"); started steps are locked with "Started — can't change" and the type and workflow lock once any step has started; Delete opens the reason dialog ("Delete waiting for approval") or is switched off with "Work has started — can't delete". Plans tab: approved rows of a monthly plan now have the same Edit and Delete actions as an individual plan's row, with the same locks. "Edited N×" badge on a row (grid, phone card, Plans tab) opens that row's history. The open plan shows "Edit history" (date in IST, row topic, Edit / Delete / Move, requested by, reason, before → after, outcome, decided at; filters by outcome and type) for admin, the heads, the leads, the SM Manager and the viewer; read-only roles get no actions. The Plans tab header shows "This month: N edits approved · N sent back · N pending" for the chosen calendar (else the open plan's) and the current IST month. Approvers and admin still never edit rows; executives get 404 on both new routes. Review mode (`?review=`) is unchanged. At 360 px the row panel, the Edit history and the open plan fit without sideways scrolling (the plan header's calendar select now shrinks).

**Plan review mode (H3, 6 Dec).** `review=<rowId|move>` on the plan grid (with `plan=`) or on the Plans tab (with `planId=`) shows `apps/web/src/pages/calendar/plan-review/PlanReviewMode.tsx` instead of the grid or plan view, on `GET /api/calendar-plans/:id/review` (3a row 73a). Banner: "Reviewing <code> · N items to decide" (read-only and other roles: "N items waiting"), ‹ Prev / Next › through the items this person can decide, "Back to Review Hub" (`/feedback?tab=calendar_approvals`) and "Open the plan grid" / "Open the plan view" (drops `review=`). The plan's rows, pending ones highlighted with "New", "Edit waiting" or "Delete waiting" (a move request is its own line, "Move waiting"); the selected row is outlined and scrolled into view. Panel (right side from `lg`, a bottom sheet below it): who asked and when (IST), the reason or "Submitted for approval"; edit: before → after table; delete: the post and each step with owner, deadline and state; move: from → to calendar; new rows: the row's details and the plan's new rows to tick, each with its own comment, with Approve selected / Approve all / Request changes; row history (collapsible). Approve and Request changes (comment required) use the existing routes with the version shown. After a decision: a message, the list reloads and the next item opens; none left: "All done" with Back to Review Hub. 409 `EDIT_REQUEST_CHANGED`: the item reloads with "This request was updated, review it again". No buttons for read-only roles; others who do not decide see "Only the <role> can decide this." A grid link to an individual plan goes to its Plans tab view with `review=` kept.

**Review Hub finish (H4, 6 Dec).**
- *Menu badge.* The Review Hub item shows the person's `/v2/counts` total (what they must act on), from one React Query key (`REVIEW_HUB_COUNTS_KEY`, `apps/web/src/lib/reviewHubCounts.ts`). It is hidden at 0 and for read-only roles (`readOnly` from the counts); the icon rail (collapsed sidebar) carries the number on the icon, and the item is now in the Worker and Planner menus too. Read again on a socket `notification:new`, every 60 s, on window focus and after any decision: `apiFetch` fires `review-counts-changed` after a successful write to a review, work or calendar route (`apps/web/src/lib/reviewCountsEvents.ts`), so decisions in the hub, Review Studio, plan review mode and Work Detail all count; `PLAN_REQUESTS_CHANGED` (`lib/planRequests.ts`) is now the same event. Signals in a burst give one read.
- *Old links.* `/feedback/legacy` → `/feedback`. `/feedback?request=row-<id>|move-<id>` opens review mode on that request while it waits (found in the person's list, every page); otherwise the hub says "This request has already been decided." `/feedback?tab=stages&workItemId=<id>` and `/feedback?workItemId=<id>` (older work-review and clip notices) open Review Studio on that step.
- *Review Studio order.* `GET /api/submissions/review-queue` sorts with the hub's Work reviews order (`compareTodo`, `apps/api/src/modules/reviewHub/order.js`, used by both): overdue or Urgent first, then longest waiting, then due soonest, then time sent and the step id. `?workItemId=` opens that step; a step no longer waiting shows its latest version.
- *Toolbar.* From 1280 px (`xl`) the TO DO and TO FOLLOW pills stay on one line at their full width (tighter pill padding, `xl:flex-nowrap xl:flex-none`); search and the calendar select sit beside them when there is room and on the row below otherwise (approvers' six pills at 1280–1440 px). Below 1280 px unchanged; phones scroll the pills sideways. From 1536 px the page is `max-w-7xl`.

**Request and plan links.** Since H3, approver notices open review mode on the item (`planReviewLink`, `apps/api/src/modules/calendar/reviewLink.js`, also used by the Review Hub): edit and delete requests (`row_edit_requested`) on that row, a move request on `review=move`, "plan submitted" on the plan's first waiting row and "row resubmitted" on that row; monthly plans go to `/calendar/plan-grid?calendar=&month=&plan=<id>&review=…`, individual plans to `/calendar?tab=plans&planId=<id>&review=…`. Older notices still work (`/feedback?request=…`, H4 above). Since H4, notices back to the SM Manager (changes requested or approved on a row, an edit or delete request, a move request) use `planOwnerLink` (`reviewLink.js`): a monthly plan opens the plan grid on that row (`/calendar/plan-grid?calendar=&month=&plan=<id>&row=<rowId>`; the grid opens the row's panel, with the feedback; no row for a move, a deleted row or several rows sent back at once), an individual plan its Plans tab view (`/calendar?tab=plans&planId=<id>`). Other notices since H4: a submitted version → Review Studio on it (`/feedback/review-studio?submissionId=`, or `?workItemId=` where the version is not at hand); a step sent back → Work Detail (`/work/<id>`) for the owner; a round-4 flag → `/feedback?tab=flags&step=<id>`; the 48-hour flag escalation → `/feedback?tab=flags`; "plan submitted" with no waiting row → the plan's review link. `/calendar/plan-grid?plan=<id>` with an individual plan's id (old notices) redirects to the plan's Plans tab view instead of showing "That plan is not a monthly plan…" (`PlanGridPage.tsx` reads the plan's kind first; no data migration).

Landing page: `/my-work` for own-scope users, `/dashboard` for everyone else (`Layout.tsx:213`). Note: the `/my-work` route comment in `App.tsx` says "Executives have no work queue"; that wording predates the Phase 12b rename (the redirect applies to read-only roles via `readOnlyRedirect`). Workspace routes (`/work/:id/shoot|edit|design|post|write|writing-studio|workspace`) show a locked screen while `WORKSPACES_LOCKED` is true.

---

## 3f. Mongoose models

Read from the live schemas (each model file imported, `schema.eachPath()` and `schema.indexes()`; no database opened). `Embedded` = sub-document; `[X]` = array. Field-level `index`/`unique` are repeated in the index list.

#### AccessChange

- Defined: apps/api/src/modules/accessConfig/accessChange.model.js:26; collection `accesschanges`; timestamps: no
- Fields: `actorId` ObjectId, →Person; `at` Date, index; `entityType` String, required, enum: person / workflow_config; `entityId` String, required, index; `field` String, required; `before` Mixed; `after` Mixed; `note` String; `configBefore` Mixed; `configAfter` Mixed; `version` Number; `_id` ObjectId
- Indexes (schema-level): {"at":1} {"background":true}; {"entityId":1} {"background":true}

#### WorkflowConfig

- Defined: apps/api/src/modules/accessConfig/workflowConfig.model.js:48; collection `workflowconfigs`; timestamps: yes
- Fields: `calendar` String, required, unique, enum: sm / sales / ads / academics_management / other; `reviewers` Embedded; `planApprovers` Embedded; `posters` Embedded; `fallbackApprovers` Embedded; `version` Number; `updatedBy` ObjectId, →Person; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"calendar":1} {"unique":true,"background":true}

#### AccessRequest

- Defined: apps/api/src/modules/access/model.js:108; collection `accessrequests`; timestamps: yes
- Fields: `name` String, required; `email` String, required, index; `phone` String, required; `department` String, required; `departmentId` ObjectId, →Department; `jobRole` String, required; `requestedRole` String, required, enum: executive / sm_manager; `reason` String, required; `status` String, index, enum: pending / approved / rejected / info_needed; `reviewedBy` ObjectId, →Person; `reviewedAt` Date; `assignedRole` String, enum: admin / creative_head / production_head / creative_lead / growth_lead / sm_manager / executive / viewer; `assignedJobRole` String; `assignedDepartmentId` ObjectId, →Department; `assignedReportsToIds` [ObjectId], →Person; `assignedCapacity` Number; `rejectReason` String; `infoQuestion` String; `inviteTokenHash` String; `inviteExpiresAt` Date; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"email":1} {"background":true}; {"status":1} {"background":true}; {"email":1,"status":1} {"background":true}; {"status":1,"department":1} {"background":true}

#### ActivityEvent

- Defined: apps/api/src/modules/activity/model.js:59; collection `activityevents`; timestamps: yes
- Fields: `entityType` String, required, index; `entityId` Mixed, required, index; `actorId` ObjectId, →Person, required, index; `actingAs` String; `action` String, required, index; `fromStatus` String; `toStatus` String; `metadata` Mixed; `timestamp` Date, index; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"entityType":1} {"background":true}; {"entityId":1} {"background":true}; {"actorId":1} {"background":true}; {"action":1} {"background":true}; {"timestamp":1} {"background":true}; {"timestamp":-1} {"background":true}; {"entityType":1,"entityId":1,"timestamp":-1} {"background":true}; {"actorId":1,"timestamp":-1} {"background":true}

#### AssignmentOverride

- Defined: apps/api/src/modules/assignment/model.js:52; collection `assignment_overrides`; timestamps: yes
- Fields: `workItemId` ObjectId, →WorkItem, required, index; `recommendedPersonId` ObjectId, →Person, required, index; `chosenPersonId` ObjectId, →Person, required, index; `overriddenById` ObjectId, →Person, required, index; `reason` String, required; `metadata` Mixed; `_id` ObjectId; `createdAt` Date
- Indexes (schema-level): {"workItemId":1} {"background":true}; {"recommendedPersonId":1} {"background":true}; {"chosenPersonId":1} {"background":true}; {"overriddenById":1} {"background":true}; {"workItemId":1,"createdAt":-1} {"background":true}; {"recommendedPersonId":1,"createdAt":-1} {"background":true}; {"chosenPersonId":1,"createdAt":-1} {"background":true}

#### Session

- Defined: apps/api/src/modules/auth/session.model.js:50; collection `sessions`; timestamps: yes
- Fields: `userId` ObjectId, →Person, required, index; `deviceLabel` String, required; `ipHash` String, required, index; `refreshTokenHash` String, required, index; `refreshTokenFamily` String, required, index; `lastUsedAt` Date, index; `revokedAt` Date, index; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"userId":1} {"background":true}; {"ipHash":1} {"background":true}; {"refreshTokenHash":1} {"background":true}; {"refreshTokenFamily":1} {"background":true}; {"lastUsedAt":1} {"background":true}; {"revokedAt":1} {"background":true}; {"userId":1,"revokedAt":1} {"background":true}

#### AutomationRule

- Defined: apps/api/src/modules/automation/model.js:70; collection `automationrules`; timestamps: yes
- Fields: `ruleKey` String, required, unique, index, enum: month_end_report / overdue_escalation / todo_escalation / blocker_dependency_alert / revision_pattern_flag / pause_reminders / weekly_report; `name` String, required; `description` String, required; `trigger` String, enum: cron / event / scheduled; `schedule` String, required; `cronExpression` String; `action` String, required; `active` Boolean, index; `lastRunAt` Date; `lastRunStatus` String, enum: idle / success / failed / running; `lastRunSummary` String; `lastRunDetails` Mixed; `config` Mixed; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"ruleKey":1} {"unique":true,"background":true}; {"active":1} {"background":true}

#### Blocker

- Defined: apps/api/src/modules/blockers/model.js:81; collection `blockers`; timestamps: yes
- Fields: `workItemId` ObjectId, →WorkItem, required, index; `blockedById` ObjectId, →Person, required, index; `reason` String, required, index, enum: Waiting for feedback / Waiting for content / Waiting for data / Technical issue / Dependency / Client/business approval / Resource issue / Unclear requirement / Other / Asset delay / Brief clarification / Dependency on external team / Resource unavailable / Scope change / Client asset delay / Software or tool failure; `notes` String; `dependencyOwnerId` ObjectId, →Person, index; `status` String, index, enum: Active / Resolved; `blockedAt` Date, index; `resolvedAt` Date; `resolvedById` ObjectId, →Person; `statusBefore` String; `resolutionNotes` String; `lastNotifiedAt` Date; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"workItemId":1} {"background":true}; {"blockedById":1} {"background":true}; {"reason":1} {"background":true}; {"dependencyOwnerId":1} {"background":true}; {"status":1} {"background":true}; {"blockedAt":1} {"background":true}; {"workItemId":1,"status":1} {"background":true}; {"dependencyOwnerId":1,"status":1} {"background":true}

#### ContentPiece

- Defined: apps/api/src/modules/calendar/contentPiece.model.js:224; collection `contentpieces`; timestamps: yes
- Fields: `planId` ObjectId, →CalendarPlan, required, index; `postingDate` Date, required, index; `postingTime` String; `topic` String, required; `contentType` String, required, index; `calendar` String, index, enum: sm / sales / ads / academics_management / other; `programOrEvent` String; `brief` String; `referenceLink` String; `priority` String, enum: Normal / Urgent / High / Medium / Low; `postingOwnerId` ObjectId, →Person; `sourceVideoLink` String; `needsScript` Boolean; `needsShoot` Boolean; `needsContent` Boolean; `contentLink` String; `remarks` String; `rowStatus` String, index, enum: draft / submitted / changes_requested / approved; `reviewComment` String; `changeRequest` Embedded; `stagePlan` [Mixed]; `pipeline` String, required, index, enum: design / reel_a / reel_b / reel_c; `hasPostStage` Boolean; `stagesGenerated` Boolean, index; `stageRepairClaimedAt` Date; `publishedAt` Date; `liveUrl` String; `turnaroundDays` Number; `createdById` ObjectId, →Person; `submittedById` ObjectId, →Person; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"planId":1} {"background":true}; {"postingDate":1} {"background":true}; {"contentType":1} {"background":true}; {"calendar":1} {"background":true}; {"rowStatus":1} {"background":true}; {"pipeline":1} {"background":true}; {"stagesGenerated":1} {"background":true}; {"planId":1,"rowStatus":1} {"background":true}; {"postingDate":1,"contentType":1} {"background":true}

#### ImportDraft

- Defined: apps/api/src/modules/calendar/importDraft.model.js:37; collection `importdrafts`; timestamps: yes
- Fields: `userId` ObjectId, →Person, required; `calendar` String, required; `month` String, required; `planId` ObjectId, →CalendarPlan; `fileName` String; `rows` [Mixed]; `version` Number; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"userId":1,"calendar":1,"month":1} {"unique":true,"background":true}

#### CalendarPlan

- Defined: apps/api/src/modules/calendar/plan.model.js:87; collection `calendarplans`; timestamps: yes
- Fields: `code` String, required, unique, index; `title` String, required; `calendar` String, required, index, enum: sm / sales / ads / academics_management / other; `kind` String, index, enum: monthly / individual / project; `periodStart` Date, required; `periodEnd` Date, required; `createdById` ObjectId, →Person, required, index; `submittedAt` Date; `approvedById` ObjectId, →Person; `approvedAt` Date; `comment` String; `rejectionConcern` String; `submissionWarnings` [Mixed]; `status` String; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"code":1} {"unique":true,"background":true}; {"calendar":1} {"background":true}; {"kind":1} {"background":true}; {"createdById":1} {"background":true}; {"periodStart":1,"periodEnd":1} {"background":true}; {"calendar":1,"periodStart":1,"periodEnd":1} {"background":true}

#### Channel

- Defined: apps/api/src/modules/chat/channel.model.js:75; collection `channels`; timestamps: yes
- Fields: `type` String, required, index, enum: team / group / dm; `name` String; `description` String; `systemSlug` String, index; `createdById` ObjectId, →Person; `isArchived` Boolean, index; `archivedAt` Date; `archivedById` ObjectId, →Person; `lastMessageAt` Date, index; `lastMessageSnippet` String; `lastMessageId` ObjectId, →ChatMessage; `profileId` ObjectId, →Profile; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"type":1} {"background":true}; {"systemSlug":1} {"sparse":true,"background":true}; {"isArchived":1} {"background":true}; {"lastMessageAt":1} {"background":true}; {"type":1,"isArchived":1,"lastMessageAt":-1} {"background":true}

#### ChannelMember

- Defined: apps/api/src/modules/chat/channelMember.model.js:48; collection `channelmembers`; timestamps: yes
- Fields: `channelId` ObjectId, →Channel, required, index; `userId` ObjectId, →Person, required, index; `role` String, enum: owner / member; `joinedAt` Date; `lastReadMessageId` ObjectId, →ChatMessage; `lastReadAt` Date; `isMuted` Boolean; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"channelId":1} {"background":true}; {"userId":1} {"background":true}; {"channelId":1,"userId":1} {"unique":true,"background":true}; {"userId":1,"isMuted":1} {"background":true}

#### ChatMessage

- Defined: apps/api/src/modules/chat/chatMessage.model.js:156; collection `chatmessages`; timestamps: yes
- Fields: `channelId` ObjectId, →Channel, required, index; `authorId` ObjectId, →Person, required, index; `kind` String, index, enum: text / media_share; `content` String; `replyToId` ObjectId, →ChatMessage, index; `attachments` [Mixed]; `reactions` [Mixed]; `isPinned` Boolean, index; `pinnedAt` Date; `pinnedById` ObjectId, →Person; `isEdited` Boolean; `editedAt` Date; `isDeleted` Boolean; `deletedAt` Date; `deletedById` ObjectId, →Person; `sharedMedia` Embedded; `seenBy` [Mixed]; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"channelId":1} {"background":true}; {"authorId":1} {"background":true}; {"kind":1} {"background":true}; {"replyToId":1} {"background":true}; {"isPinned":1} {"background":true}; {"channelId":1,"createdAt":-1} {"background":true}

#### ShareGrant

- Defined: apps/api/src/modules/chat/shareGrant.model.js:82; collection `sharegrants`; timestamps: yes
- Fields: `channelId` ObjectId, →Channel, required, index; `channel` ObjectId, →Channel; `assetId` String, required, index; `mediaItem` ObjectId, →MediaItem; `message` ObjectId, →ChatMessage; `assetType` String, required, enum: clip / finalCut / designImages / designPdf / document / submission; `contentPieceId` ObjectId, →ContentPiece, required, index; `stageKey` String, required; `sharedById` ObjectId, →Person, required; `grantedBy` ObjectId, →Person; `sharedAt` Date; `isRevoked` Boolean, index; `revokedAt` Date; `revokedById` ObjectId, →Person; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"channelId":1} {"background":true}; {"assetId":1} {"background":true}; {"contentPieceId":1} {"background":true}; {"isRevoked":1} {"background":true}; {"channelId":1,"assetId":1} {"background":true}

#### Department

- Defined: apps/api/src/modules/departments/model.js:53; collection `departments`; timestamps: yes
- Fields: `name` String, required, unique; `code` String, unique, index; `type` String, index; `lead` ObjectId, →Person; `description` String; `isActive` Boolean, index; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"name":1} {"unique":true,"background":true}; {"code":1} {"unique":true,"sparse":true,"background":true}; {"type":1} {"background":true}; {"isActive":1} {"background":true}

#### FeedbackEntry

- Defined: apps/api/src/modules/feedback/model.js:60; collection `feedbackentries`; timestamps: yes
- Fields: `workItemId` ObjectId, →WorkItem, required, index; `round` Number, required; `fromPersonId` ObjectId, →Person, required, index; `roundStatus` String, required, enum: Revision Required / Approved; `text` String, required; `isResponse` Boolean, index; `attachments` [Mixed]; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"workItemId":1} {"background":true}; {"fromPersonId":1} {"background":true}; {"isResponse":1} {"background":true}; {"workItemId":1,"round":1,"isResponse":1} {"background":true}; {"workItemId":1,"createdAt":-1} {"background":true}

#### RevisionFlag

- Defined: apps/api/src/modules/feedback/model.js:158; collection `revisionflags`; timestamps: yes
- Fields: `workItemId` ObjectId, →WorkItem, required, unique, index; `ownerId` ObjectId, →Person, required, index; `revisionsCount` Number, required; `baselineAvg` Number; `isFlagged` Boolean, index; `flaggedAt` Date, index; `rootCause` String, index, enum: Brief unclear / Creative direction unclear / Technical error / Brand guideline deviation / Scope change / Approval delay / Other / Brief ambiguity / Script change / Visual defect / Audio issue / TL approval delay / null; `rootCauseNotes` String; `classifiedBy` ObjectId, →Person; `classifiedAt` Date; `isEscalated` Boolean, index; `cycle` Number; `previousCrossings` [Mixed]; `escalatedAt` Date; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"workItemId":1} {"unique":true,"background":true}; {"ownerId":1} {"background":true}; {"isFlagged":1} {"background":true}; {"flaggedAt":1} {"background":true}; {"rootCause":1} {"background":true}; {"isEscalated":1} {"background":true}

#### MediaItem

- Defined: apps/api/src/modules/media/model.js:168; collection `mediaitems`; timestamps: yes
- Fields: `stageItemId` ObjectId, →WorkItem, required, index; `contentPieceId` ObjectId, →ContentPiece, index; `submissionId` ObjectId, →Submission, index; `uploadedBy` ObjectId, →Person, index; `kind` String, index, enum: video / image; `url` String, required; `storageKey` String; `cdnUrl` String; `storageId` String; `thumbnailUrl` String; `title` String, required; `shotRef` String; `take` Number; `tags` [String]; `notes` String; `favourite` Boolean; `order` Number, index; `version` Number; `replacesId` ObjectId, →MediaItem, index; `durationSeconds` Number; `width` Number; `height` Number; `orientationOk` Boolean; `sizeBytes` Number; `status` String, index, enum: uploading / uploaded / waiting_review / approved / reshoot_needed; `decidedById` ObjectId, →Person; `decidedAt` Date; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"stageItemId":1} {"background":true}; {"contentPieceId":1} {"background":true}; {"submissionId":1} {"background":true}; {"uploadedBy":1} {"background":true}; {"kind":1} {"background":true}; {"order":1} {"background":true}; {"replacesId":1} {"background":true}; {"status":1} {"background":true}; {"stageItemId":1,"status":1} {"background":true}; {"stageItemId":1,"order":1} {"background":true}

#### MediaMessage

- Defined: apps/api/src/modules/media/model.js:237; collection `mediamessages`; timestamps: yes
- Fields: `mediaItemId` ObjectId, →MediaItem, required, index; `authorId` ObjectId, →Person, required, index; `text` String, required; `timeSeconds` Number; `replyToId` ObjectId, →MediaMessage; `seenBy` [Mixed]; `doneAt` Date; `doneById` ObjectId, →Person; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"mediaItemId":1} {"background":true}; {"authorId":1} {"background":true}; {"mediaItemId":1,"createdAt":1} {"background":true}

#### Notification

- Defined: apps/api/src/modules/notifications/model.js:51; collection `notifications`; timestamps: yes
- Fields: `recipient` ObjectId, →User, required, index; `type` String, required, index; `title` String, required; `message` String, required; `link` String; `read` Boolean, index; `metadata` Mixed; `createdAt` Date, index; `_id` ObjectId; `updatedAt` Date
- Indexes (schema-level): {"recipient":1} {"background":true}; {"type":1} {"background":true}; {"read":1} {"background":true}; {"createdAt":1} {"background":true}; {"recipient":1,"read":1,"createdAt":-1} {"background":true}

#### Person

- Defined: apps/api/src/modules/people/model.js:339; collection `users`; timestamps: yes
- Fields: `name` String, required; `email` String, required, unique, index; `passwordHash` String; `role` String, required, index, enum: admin / creative_head / production_head / creative_lead / growth_lead / sm_manager / executive / viewer; `jobRole` String, enum: Writer / Cinematographer / Graphic Designer / Video Editor / All Rounder / Creative Manager (TL) / Social Media Manager / ; `departmentId` ObjectId, →Department, index; `reportsToIds` [ObjectId], →Person; `weeklyCapacityHours` Number; `activeStepLimit` Number; `workPreferences` [String], enum: Content / Script / Design / Shoot / Edit / Post; `status` String, index, enum: invited / active / suspended; `calendarScope` [String], enum: sm / sales / ads / academics_management / other; `mustSetPassword` Boolean; `mustChangePassword` Boolean; `lastLogin` Date; `lastLoginAt` Date; `lastSeenAt` Date; `avatarUrl` String; `avatarStorageKey` String; `avatarCdnUrl` String; `avatarStorageId` String; `preferredName` String; `phone` String; `phoneVerified` Boolean; `phoneVerifiedAt` Date; `phoneVerifiedVia` String, enum: email / sms / null; `whatsappNumber` String; `languages` [String]; `about` String; `preferences.startPage` String, enum: Home / My Work / Calendar; `preferences.dateFormat` String, enum: DD/MM/YYYY / MM/DD/YYYY / YYYY-MM-DD; `preferences.timeFormat` String, enum: 12h / 24h; `preferences.weekStart` String, enum: monday / sunday; `notificationPrefs.mySteps.inApp` Boolean; `notificationPrefs.mySteps.email` Boolean; `notificationPrefs.approvalsRevisions.inApp` Boolean; `notificationPrefs.approvalsRevisions.email` Boolean; `notificationPrefs.messagesComments.inApp` Boolean; `notificationPrefs.messagesComments.email` Boolean; `notificationPrefs.deadlinesOverdue.inApp` Boolean; `notificationPrefs.deadlinesOverdue.email` Boolean; `notificationPrefs.planUpdates.inApp` Boolean; `notificationPrefs.planUpdates.email` Boolean; `notificationPrefs.system.inApp` Boolean; `notificationPrefs.system.email` Boolean; `profileCompletedAt` Date; `refreshTokenHash` String; `resetPasswordTokenHash` String; `resetPasswordExpiresAt` Date; `skills` [String]; `notificationPreferences.email.requestUpdates` Boolean; `notificationPreferences.email.taskAssigned` Boolean; `notificationPreferences.email.taskBlocked` Boolean; `notificationPreferences.email.reviewDecisions` Boolean; `notificationPreferences.email.deadlineReminders` Boolean; `notificationPreferences.email.dailyDigest` Boolean; `notificationPreferences.inApp.requestUpdates` Boolean; `notificationPreferences.inApp.taskAssigned` Boolean; `notificationPreferences.inApp.taskBlocked` Boolean; `notificationPreferences.inApp.reviewDecisions` Boolean; `notificationPreferences.inApp.deadlineReminders` Boolean; `notificationPreferences.inApp.mentions` Boolean; `notificationPreferences.dailyDigest` Boolean; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"email":1} {"unique":true,"background":true}; {"role":1} {"background":true}; {"departmentId":1} {"background":true}; {"reportsToIds":1} {"background":true}; {"status":1} {"background":true}

#### PhoneVerification

- Defined: apps/api/src/modules/profile/phoneVerification.model.js:49; collection `phoneverifications`; timestamps: yes
- Fields: `userId` ObjectId, →Person, required, index; `phone` String, required, index; `otp` String, required; `channel` String, enum: email / sms; `token` String, index; `verified` Boolean; `attempts` Number; `expiresAt` Date, required, index; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"userId":1} {"background":true}; {"phone":1} {"background":true}; {"token":1} {"background":true}; {"expiresAt":1} {"expireAfterSeconds":600,"background":true}

#### ReportDefinition, ScheduledReport (model code removed in R6)

- The Mongoose models (`apps/api/src/modules/reports/model.js`) were removed with the old reports; nothing reads or writes them. The collections `reportdefinitions` and `scheduledreports` are **not** dropped: any stored records stay in the database untouched.

#### Submission

- Defined: apps/api/src/modules/submissions/model.js:140; collection `submissions`; timestamps: yes
- Fields: `workItemId` ObjectId, →WorkItem, required, index; `contentPieceId` ObjectId, →ContentPiece, index; `stageKey` String, index, enum: Content / Script / Design / Shoot / Edit / Post; `version` Number, required, index; `kind` String, required, index, enum: document / video / image / pdf / link; `document.json` Mixed; `document.htmlSnapshot` String; `document.metadata` Mixed; `files` [Mixed]; `fileUrl` String; `linkUrl` String; `notes` String; `submittedById` ObjectId, →Person, index; `submittedAt` Date, index; `status` String, index, enum: draft / submitted / approved / changes_requested; `reviewedById` ObjectId, →Person; `reviewedAt` Date; `versionToken` String, index; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"workItemId":1} {"background":true}; {"contentPieceId":1} {"background":true}; {"stageKey":1} {"background":true}; {"version":1} {"background":true}; {"kind":1} {"background":true}; {"submittedById":1} {"background":true}; {"submittedAt":1} {"background":true}; {"status":1} {"background":true}; {"versionToken":1} {"background":true}; {"workItemId":1,"version":1} {"unique":true,"background":true}; {"contentPieceId":1,"stageKey":1} {"background":true}; {"status":1,"submittedAt":1} {"background":true}

#### SubmissionComment

- Defined: apps/api/src/modules/submissions/model.js:243; collection `submissioncomments`; timestamps: yes
- Fields: `submissionId` ObjectId, →Submission, required, index; `workItemId` ObjectId, →WorkItem, required, index; `authorId` ObjectId, →Person, required, index; `anchor` Embedded; `text` String, required; `parentId` ObjectId, →SubmissionComment, index; `kind` String, enum: revision_request; `resolved` Boolean, index; `resolvedById` ObjectId, →Person; `resolvedAt` Date; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"submissionId":1} {"background":true}; {"workItemId":1} {"background":true}; {"authorId":1} {"background":true}; {"parentId":1} {"background":true}; {"resolved":1} {"background":true}; {"submissionId":1,"createdAt":1} {"background":true}; {"workItemId":1,"resolved":1} {"background":true}

#### Rating

- Defined: apps/api/src/modules/submissions/model.js:346; collection `ratings`; timestamps: yes
- Fields: `submissionId` ObjectId, →Submission, required, unique, index; `workItemId` ObjectId, →WorkItem, required, index; `contentPieceId` ObjectId, →ContentPiece, index; `stageKey` String, required, index, enum: Content / Script / Design / Shoot / Edit / Post; `workerId` ObjectId, →Person, required, index; `raterId` ObjectId, →Person, required, index; `score` Number, required; `feedback` String; `tags` [String], enum: Great hook / Clear message / Needs polish / Off brief; `seenAt` Date, index; `editedLog` [Mixed]; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"submissionId":1} {"unique":true,"background":true}; {"workItemId":1} {"background":true}; {"contentPieceId":1} {"background":true}; {"stageKey":1} {"background":true}; {"workerId":1} {"background":true}; {"raterId":1} {"background":true}; {"seenAt":1} {"background":true}; {"workerId":1,"createdAt":-1} {"background":true}; {"raterId":1,"createdAt":-1} {"background":true}; {"stageKey":1,"score":1} {"background":true}

#### EditorLock

- Defined: apps/api/src/modules/submissions/model.js:381; collection `editorlocks`; timestamps: yes
- Fields: `workItemId` ObjectId, →WorkItem, required, unique, index; `userId` ObjectId, →Person, required; `userName` String, required; `lastHeartbeat` Date, index; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"workItemId":1} {"unique":true,"background":true}; {"lastHeartbeat":1} {"background":true}

#### PersonChangeAudit

- Defined: apps/api/src/modules/team/audit.model.js:44; collection `personchangeaudits`; timestamps: yes
- Fields: `personId` ObjectId, →Person, required, index; `actorId` ObjectId, →Person, required, index; `field` String, required, enum: jobRole / departmentId / workPreferences / weeklyCapacityHours / activeStepLimit; `oldValue` Mixed; `newValue` Mixed; `reason` String; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"personId":1} {"background":true}; {"actorId":1} {"background":true}; {"personId":1,"createdAt":-1} {"background":true}

#### HelpRequest

- Defined: apps/api/src/modules/workItems/helpRequest.model.js:39; collection `helprequests`; timestamps: yes
- Fields: `workItemId` ObjectId, →WorkItem, required, index; `contentPieceId` ObjectId, →ContentPiece; `askerId` ObjectId, →Person, required, index; `helperId` ObjectId, →Person, required, index; `helperKind` String, required, enum: lead / sm_manager / step_owner; `topic` String, required, enum: brief_unclear / need_files / technical_issue / other; `message` String, required; `link` String; `status` String, index, enum: open / resolved; `replies` [Mixed]; `resolvedById` ObjectId, →Person; `resolvedAt` Date; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"workItemId":1} {"background":true}; {"askerId":1} {"background":true}; {"helperId":1} {"background":true}; {"status":1} {"background":true}; {"workItemId":1,"status":1} {"background":true}

#### WorkItem

- Defined: apps/api/src/modules/workItems/model.js:391; collection `workitems`; timestamps: yes
- `delayReasons` [Embedded], `select: false` (read only where shown, with `+delayReasons`): `version` Number (null for a post), `kind` String, enum: submission / post; `category` String, required, enum: `DELAY_REASONS` (Delayed by previous step / Brief unclear / Technical issue / Leave / personal / Other urgent work / Other); `note` String, required; `daysLate` Number; `upstream` Embedded {`stageKey`, `ownerName`, `daysLate`} or null; `submittedById` ObjectId, →Person; `at` Date. One entry per late version, or per post.
- Fields: `title` String, required; `workType` String, required, index, enum: Reel / Ad Creative / Landing Page / Carousel / Post / Blog / Email / WhatsApp Blast / Ad Set / YouTube Short/Video / SEO Audit / Copy / Video Ad / Internal Report / Static Post / Carousel Post / Story / Cover Image / Thumbnail / Meta Ad Creative / Class Announcement / Orientation Creative / Graduation Creative / Brochure / Certificate / Offer Creative / Custom Request / Placement Poster / Poster / Flyer / Banner / Standee / ID Card / Presentation / Newsletter / Merchandise / Other; `departmentId` ObjectId, →Department, required, index; `ownerId` ObjectId, →Person, index; `recommendedOwnerId` ObjectId, →Person; `deadline` Date, required, index; `estimatedEffortHrs` Number; `status` String, enum: Not Started / In Progress / Feedback / Pending / Blocked / Approved / Published; `priority` String, index, enum: Normal / Urgent / Low / Medium / High; `blockerReason` String, enum: Waiting for feedback / Waiting for content / Waiting for data / Technical issue / Dependency / Client/business approval / Resource issue / Unclear requirement / Other / Asset delay / Brief clarification / Dependency on external team / Resource unavailable / Scope change / Client asset delay / Software or tool failure; `blockerNote` String; `pausedBy` [ObjectId], →WorkItem; `postCaption` String; `postHashtags` String; `deliverableUrl` String; `publishedUrl` String; `revisions` Number; `description` String; `contentPieceId` ObjectId, →ContentPiece, index; `stageKey` String, index; `stageOrder` Number; `reviewRequired` Boolean; `assignedAt` Date; `unlockedAt` Date; `startedAt` Date; `submittedAt` Date; `decisionAt` Date; `changesRequestedAt` Date; `resubmittedAt` Date; `approvedAt` Date; `postedAt` Date; `pauseState` String, index, enum: requested / paused / null; `intervals` [Mixed]; `rounds` [Mixed]; `isSkipped` Boolean; `isLocked` Boolean, index; `calendar` String, index, enum: sm / sales / ads / academics_management / other; `calendarPlanId` ObjectId, →CalendarPlan, index; `dueDate` Date, index; `dueDateSource` String, enum: auto / manual / null; `contentLink` String; `assetsLink` String; `brief.description` String; `brief.contentLink` String; `brief.assetsLink` String; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"workType":1} {"background":true}; {"departmentId":1} {"background":true}; {"ownerId":1} {"background":true}; {"deadline":1} {"background":true}; {"priority":1} {"background":true}; {"contentPieceId":1} {"background":true}; {"stageKey":1} {"background":true}; {"pauseState":1} {"background":true}; {"isLocked":1} {"background":true}; {"calendar":1} {"background":true}; {"calendarPlanId":1} {"background":true}; {"dueDate":1} {"background":true}; {"status":1} {"background":true}; {"ownerId":1,"status":1} {"background":true}; {"departmentId":1,"status":1} {"background":true}; {"deadline":1,"status":1} {"background":true}; {"isBlocked":1} {"background":true}; {"blocker.dependencyOwnerId":1} {"background":true}; {"workType":1,"status":1} {"background":true}; {"departmentId":1,"status":1,"deadline":1} {"background":true}; {"contentPieceId":1,"stageOrder":1} {"background":true}; {"contentPieceId":1,"stageKey":1} {"background":true}

#### PauseRequest

- Defined: apps/api/src/modules/workItems/pauseRequest.model.js:36; collection `pauserequests`; timestamps: yes
- Fields: `workItemId` ObjectId, →WorkItem, required, index; `ownerId` ObjectId, →Person, required, index; `reason` String, required, enum: urgent_task / other; `note` String, required; `urgentStepId` ObjectId, →WorkItem; `pauseUntil` String; `status` String, index, enum: pending / cancelled / rejected / approved / resumed; `requestedAt` Date; `cancelledAt` Date; `cancelReason` String; `decidedById` ObjectId, →Person; `decidedAt` Date; `decisionMessage` String; `resumedById` ObjectId, →Person; `resumedAt` Date; `leadRemindedAt` Date; `untilRemindedAt` Date; `_id` ObjectId; `createdAt` Date; `updatedAt` Date
- Indexes (schema-level): {"workItemId":1} {"background":true}; {"ownerId":1} {"background":true}; {"status":1} {"background":true}; {"workItemId":1} {"unique":true,"partialFilterExpression":{"status":"pending"},"name":"one_pending_per_step","background":true}

---

## 3g. Scheduled jobs and automation (no BullMQ)

BullMQ and Redis were removed in `9d0cbb4`. `apps/api/src/lib/queue.js` keeps stub exports (`emailQueue = null`, `initQueues()` returns true) and sends email directly. Jobs run on `node-cron` **inside the API process**: started at `apps/api/src/server.js:292` (`startScheduler`), after which `verifyEmailOnStartup` (`:294`), `ensureAutomationRules` (`:295`) and `initDomainEventListeners` (`:296`) run. `apps/api/src/worker.js` can run the same scheduler standalone (not used by `render.yaml`).

Scheduler: `apps/api/src/lib/scheduler.js` (`SCHEDULED_TASKS` `:13`, time zone `Asia/Kolkata` `:11`). Each run is guarded against overlap **within one process** (`executeGuardedJob`); a non-blocking sweep of every job runs right after start-up. Each job calls `executeAutomationRule` (`apps/api/src/modules/automation/runner.js:94`), which skips a rule whose `AutomationRule.active` is false.

| Job | Cron (IST) | Rule / handler | What it does |
|---|---|---|---|
| `overdue_escalation` | `*/15 * * * *` | `runner.js:195` | Steps past deadline, not done, unlocked, not skipped, with the shared "overdue" label: owner notified once, plus SM Manager(s) from `access.recipientsFor('step.overdue_manager')`, once each. |
| `todo_escalation` | `0 9 * * *` | `runner.js:275` | Steps in `Not Started` / `In Progress` / `Pending` with `updatedAt` older than `config.daysInactive` (3): reminds the owner. |
| `blocker_dependency_alert` | `0 10 * * *` | `runner.js:327` | Reminds dependency owners of unresolved blockers (`reminderIntervalHours` 24). |
| `revision_pattern_flag` | `0 * * * *` | `runner.js:391` | Steps with `revisions ≥ thresholdRound − 1` (4): creates/updates `RevisionFlag` via `checkAndCreateRevisionFlag`. |
| `pause_reminders` | `0 * * * *` | `pause.service.js:505` (+ `:471` cleanup) | Working days 09:00+: reminds the lead about undecided pause requests and the worker on their "pause until" day; cancels requests still pending on steps no longer In Progress. |

Retired (no-ops that log "retired"): `weekly_report`, `month_end_report` (`apps/api/src/modules/jobs/processors.js:26`, `:31`); legacy stubs `runDeadlineRemindersJob`, `runDailyDigestJob`, `runRecurringRequestsJob`, `runCapacityGapJob` (`:41–55`). `AUTOMATION_RULE_KEYS` (`packages/shared/src/index.ts:1644`) still lists both report keys.

In-process domain events: `apps/api/src/lib/events.js` (EventEmitter); listeners registered by `initDomainEventListeners` (`apps/api/src/modules/notifications/service.js`). Only `EVENTS.ACCESS_REQUESTED` is emitted through it in `apps/api/src/modules`; most notifications are created directly with `createNotification`.

---

## 3h. Socket.IO events

Connection (`apps/api/src/server.js:153–196`): the handshake must carry the `accessToken` cookie, an `auth.token`, a Bearer header, or an `auth.socketToken` direct token (`apps/api/src/lib/directTokens.js`). The user is reloaded from the database; suspended users and users who must change their password are refused. Each socket joins `user:<id>`; holders of `user.manage` also join the presence room. No role rooms.

Server → client:

| Event | Emitted at | Room | Client listener |
|---|---|---|---|
| `notification:new` | `apps/api/src/modules/notifications/service.js:70` | `user:<recipient>` | `apps/web/src/components/NotificationCenter.tsx:106`, `NotificationToast.tsx:20` |
| `comment:new` | `apps/api/src/modules/submissions/service.js:679`, `:883` | user rooms of the step's people | `apps/web/src/pages/feedback/review-studio/ReviewStudioPage.tsx:389`, `apps/web/src/pages/work/workspaces/EditWorkspace.tsx:254` |
| `access:changed` | `apps/api/src/modules/accessConfig/personAccess.service.js:43` | `user:<id>` | `apps/web/src/lib/accessEvents.ts:25` (reloads `/auth/me`) |
| `presence:changed` | `apps/api/src/lib/presence.js:49` | presence room | `apps/web/src/pages/admin/LiveStatusPage.tsx:138` |
| `activity:new` | `apps/api/src/modules/activity/service.js:32` | `presence:watchers` | `apps/web/src/pages/admin/ActivityFeed.tsx:114` |
| `chat:message:new` / `:edited` / `:deleted` | `apps/api/src/modules/chat/socket.js:89`, `:94`, `:99` | channel room | `apps/web/src/pages/chat/ChatPage.tsx:341`, `:371`, `:377` |
| `chat:reaction:toggled`, `chat:pin:toggled` | `chat/socket.js:104`, `:109` | channel room | `ChatPage.tsx:385`, `:389` |
| `chat:read` | `chat/socket.js:77`, `:114` | channel room | — (**VERIFY** a web listener; none found by name) |
| `chat:typing` | `chat/socket.js:60` | channel room | `ChatPage.tsx:397` |

Client → server:

| Event | Handled at | Sent from |
|---|---|---|
| `chat:join` (ack) | `apps/api/src/modules/chat/socket.js:34` | `apps/web/src/hooks/useSocket.ts:125` |
| `chat:leave` | `chat/socket.js:50` | `useSocket.ts:131` |
| `chat:typing:start` / `chat:typing:stop` | `chat/socket.js:70`, `:71` | `useSocket.ts:137` |
| `chat:read` | `chat/socket.js:74` | `useSocket.ts:143` |
| `presence:state` | `apps/api/src/server.js:192` | `apps/web/src/lib/presenceReporter.ts:15` |
| `disconnect` | `apps/api/src/server.js:193` | (built-in) |

Several API instances: there is no shared Socket.IO adapter, so events reach only sockets on the instance that emitted them (`render.yaml` runs one `starter` instance; **VERIFY** the live instance count).

---

## 3i. Reports engine (R1, 5 Dec 2026)

One set of report definitions for every report: the Reports page, the calendar filter, the individual/profile report and the PDF (UI in R2 to R5). Pure functions in `packages/shared/src/reports.ts` (no database), used by the API and available to the web. R6 removed the old reports (`reports/live.service.js` and `/api/reports/*`, the profile Performance tab and report endpoints, the people performance endpoints). Still separate: the profile KPIs (`team/profileKpis.js`, `GET /api/team/:id/kpis`: the profile Work cards and the Creative Manager's Reviews tab).

**Definitions** (all dates are IST calendar days, compared as `YYYY-MM-DD`, with `dateKeyOf`, `istDayDiff`, `isPastDueDay`, `lateDays`, `upstreamDelay`, `arrivedLateDelay`):

| Term | Rule |
|---|---|
| Period | `periodRange(type, day)`: week = Monday to Sunday, month, or year, with a label (week: ISO week number), `prevKey` / `nextKey`, and trend buckets (week → 7 days, month → Mon–Sun weeks cut at the month's edges, year → 12 months). A work belongs to the period by its **publish date**. |
| Planned | Plan rows with `rowStatus` submitted, changes_requested or approved (drafts never), publish date in the period. |
| Approved | Planned rows with `rowStatus` approved. |
| Completed | A live (not skipped) Post step: it is Published; completed date = `postedAt` (else the row's `publishedAt`). No live Post step (non-postable): the final live step is Approved; completed date = its `approvedAt`. |
| On time / late | Completed date ≤ publish date: on time; after it: late. A completed work with no recorded date counts as on time. |
| Pending buckets | Approved and not completed, exactly one bucket, first match wins: **overdue** (an open, unlocked step past its due day that is not waiting on a reviewer) > **waiting for approval** (a step waiting on a reviewer by its latest version) > **in progress** (any step started or finished) > **not started**. Submitted / changes_requested rows: **awaiting plan approval**. |
| Step late | Handed in (first submission; posting for Post) after its due day: the delay-reason rule (`isLateSubmission` / `lateDays`). |
| Step overdue | Open, unlocked, past its due day and **not waiting on a reviewer** (H1: that wait is the approver's, an approval wait); a locked step is never overdue itself; a step sent back and still in rework past its due day is overdue (the Overdue label rule). The root cause still sees a waiting step past its due day as late work caused by the approval wait (`stepPastDueDays`). |
| Skipped steps | Ignored everywhere. |
| Stuck | Pending and (overdue, or waiting for approval more than `STUCK_WAIT_DAYS` = 2 days). |
| `stuckAt` | The current step (first unfinished live step that is unlocked, else the first unfinished one): `blocked` > `paused` > `locked` > `waiting_approval` (with who can decide) > `changes_requested` > `not_started_overdue` / `in_progress_overdue`; null when on track. `days`: blocked / paused / waiting since, else days past due. |
| `rootCause` | Walks the live steps in order. A late step (handed in late, open past due, or approved late) whose upstream delay is the previous step's late approval inherits that step's cause (`causedBy`); a first step created after its deadline is caused by **late plan approval**. Otherwise it is an origin: a **late step** (owner, days, delay reason) or, when handed in on time and approved late (or waiting past due), an **approval wait** (approver, days). Each step's `upstream` is exactly what the delay-reason feature (`upstreamOf`) records. |
| Person filter | A work is included when the person owns a live step in it; step figures (overdue steps, steps handed in late, delay reasons) count only that person's steps. Their own figures only. |
| Delay reasons summary | Each late step once: "Caused by earlier step", else "Waiting for approval" (approval-wait origin), else its latest reason's category, else "No reason given". |

Invariants (asserted in the tests for every period, calendar and person): approved ≤ planned; completed + pending = approved; on time + late = completed; the status breakdown adds up to planned; by calendar and the trend add up to the summary.

**API** (`apps/api/src/modules/reports/v2.service.js`): `GET /api/reports/v2?period=week|month|year&date=YYYY-MM-DD&calendar=<key|all>&person=<id|all>&page=&limit=` (defaults: month, today IST, all, all, 1, 50; limit at most 200; anything else 400 `INVALID_PARAMS` with `details.field`) → `{ period, filters, summary, statusBreakdown, byCalendar, trend, delayReasons, works: { items, total, page, limit } }`. `GET /api/reports/v2/works/:id` → `{ work, steps[] (owner, due, unlocked, started, submitted, latest submitted, approved / posted, days late / overdue, approval wait with approver, delay reason, upstream, causedBy, blocker, pause), stuckAt, rootCause, plan }`. Loading: one query per collection for the period (pieces, steps, versions, plans, reviewer names; `evaluateSteps` and `markAwaitingReview` reused), one reviewer lookup per calendar that has a step waiting. Access (`v2.access.js#reportAccess`, on the unguarded allow-list): report.view roles any calendar and person; own-scope roles only `person=<self>` and works where they own a step (else 404). Names only, never email or phone. Delay reasons: report.view roles see all; an own-scope viewer sees only their own steps' reasons (others are dropped before the engine runs, so no text built from them reaches the response).

**Indexes:** the period queries use `ContentPiece.postingDate`, `WorkItem{contentPieceId,stageOrder}`, `Submission{workItemId,version}`, `Blocker{workItemId,status}`, `ActivityEvent{entityType,entityId,timestamp}`. Added in R2: `ContentPiece{calendar:1, postingDate:1}` (one-calendar periods) and `ContentPiece{postingDate:1, rowStatus:1}`.

**Reports page (R2, `apps/web/src/pages/reports/ReportsOverviewPage.tsx`, route `/reports`):** every filter in the URL (`period` default week, `date` default today IST, `calendar`, `person`, and for the table `status`, `delay`, `q`, `sort`, `page`); ‹ › use the API's `prevKey`/`nextKey`, the label is the API's. Cards, trend (planned area, completed and on-time lines), status donut (a slice or legend line filters the table), "Why delays happened" chips (`delayReasons.byCategory`, hidden when the total is 0; a chip filters the table), By calendar (only for All calendars; a row sets the calendar) and the works table (server search, status, sort, 50 per page). **Work detail (R3, `ReportWorkPanel.tsx`):** a row or phone card (click, Enter or Space) pushes `?work=<contentPieceId>` and opens a side panel (full-screen below 640px) from `GET /api/reports/v2/works/:id`: header, a status line (from `work.bucket`, `daysLate`/`daysOverdue` and `stuckAt`), the root-cause box (`rootCause.text` and the delay-reason note), and the step timeline in pipeline order (owner, due, reached/started/submitted/approved or posted, days late or overdue, delay reason, "Caused by …", approval wait with the approver, blocker or pause, Skipped, Locked; a step waiting by its latest version shows "Waiting for approval" even when its raw status is Feedback). Esc, X and browser Back close it; a shared link opens it. "Open work" goes to `/work/<stepId>` (the stuck step, else the last live step) for users with `work.view_all`, `work.update.own` or `work.request` (the permissions of `GET /api/work/:id`). Approvers are names only (the API carries no role). Figures are shown as the API gives them; the one derived number is "% of approved" (completed ÷ approved). Below 768px the tables become stacked cards. The API adds to `GET /api/reports/v2`: `status` (a status bucket), `delay` (a delay-summary group, the same steps the chips count, respecting the person), `q` (topic, at most 100 characters), `sort` (`publish` | `publish_desc` | `delay`); they narrow only `works` (and `works.total`), never the summary, donut, chips, trend or by-calendar. `people`: `[{id, name}]`, owners of live steps on the period's works for the calendar (own-scope access: only the viewer), names only. Bad values → 400 `INVALID_PARAMS` with `details.field`.

**Profile report (R4).** The report UI is one kit, `apps/web/src/pages/reports/reportKit.tsx` (`ReportView` with the filters, cards, trend, donut, delay chips, by calendar, works table and work panel; sections `SummaryCards`, `ChartsRow`, `DelayChips`, `ByCalendar`, `WorksTable`). `ReportsOverviewPage` is that view plus the page header; the profile Report tab (`apps/web/src/pages/team/ProfileReportTab.tsx`) is the same view with `fixedPerson` (no Person picker), so the same filters give the same request and the same figures on both screens. Access: as for the profile (`team.profile.view` or your own id, else 404) and for v2 (report.view, or own-scope with `person=<self>`); delay reasons follow the v2 rules. **Quality** (only with `person=<id>`, never `all`): over that person's live steps on the report's works (same period, calendar and person filter): `ratingsCount` (one rating per step, `oneRatingPerStep`), `averageRating` (`ratingAverage`: null under 3 ratings, shown as "Collecting baseline"), `ratingDistribution` (`[{score 1..5, count}]`, also null under 3 so a single score is never revealed), `firstPassRate` (% of `isFirstPassCandidate` steps that pass `isFirstPassApproval`, null when there are none) with `firstPassCount` / `firstPassBase`. For coaching only; nothing is ranked or compared.

**Rework (6 Dec).** Display only: no ranking, no comparison between people, no penalties, no effect on ratings, workload or anything else. Definitions in `reports.ts` (header and the Rework section):

| Term | Rule |
|---|---|
| Rework | 1 rework = 1 "Request changes" decision on a step version (a Submission with status `changes_requested`). Each step counts separately; skipped steps never count. A Shoot step sent back is one decision; clip reshoot flags (`MediaItem` `reshoot_needed`) are never counted. Steps sent back without a Submission (the old reviewer move on `/transition` for steps that do not require review) are not decisions on a version and are not counted. |
| Period | By the IST day of the decision (`reviewedAt`, else `updatedAt`), on any work of the calendar: works published outside the period are loaded for this (`piecesWithReworkIn`, one Submission and one WorkItem query) and counted in `onOtherWorks`; the works table, cards and charts never see them. `totalReworks = Σ works' reworks + onOtherWorks`. |
| Person | The step owner at the moment of the decision (`changeRequest.ownerId`; older decisions: who handed the version in, else the current owner), so a reassigned step's earlier reworks stay with the earlier owner. |
| Cause | `changeRequest.rootCause` (required since this release); older decisions: the `submission.revision_requested` event's `rootCause` (one batched query), old values mapped (Brief ambiguity → Brief unclear, Script change → Scope change, Visual defect / Audio issue → Technical error, TL approval delay → Approval delay); none: **Not recorded**. Groups: **worker side** (Technical error, Brand guideline deviation), **not worker side** (Brief unclear, Creative direction unclear, Scope change, Approval delay), **other** (Other), **not recorded** (never worker side). |
| First pass | A finished review step (not skipped, not Post) on the report's works (the person's own) with no version ever sent back. The profile quality block's `firstPassRate` uses this same rule (`isReviewedStep` / `isFirstPassStep`); before, it also counted `WorkItem.revisions` and `rounds` decisions. |
| Coaching note | `reworkCoachingNote`: one person only, ≥ 4 reviewed steps and under 50% of them passed without a worker-side rework by that person; text "Worth a coaching conversation: N of M steps needed rework for worker-side reasons (Technical error ×a, Brand guideline deviation ×b)" (causes with a count only). The API returns it only to `team.profile.view` viewers (full access) looking at someone else; never to the person, never for `all`, never in the export or print; nothing stored, nothing sent. |

`summary.rework` = `{ totalReworks, stepsSentBack, onOtherWorks, reviewedSteps, firstPassSteps, firstPassRate, byCause[8], byCauseGroup[4] }` (invariants tested for week, month and year × calendar × person: Σ byCause = Σ byCauseGroup = total = Σ works + onOtherWorks; people and calendars add up; the year is the sum of its months). A round: `{ date, version, reviewerName, cause, causeGroup, causeGroupLabel, comment, ownerId, ownerName }`. Privacy (`scrubRound`): report viewers see causes; the reviewer's note only the round's owner and `review.read_all`; own-scope viewers see cause and note on their own rounds only. Storage: `Submission.changeRequest = { rootCause, comment, ownerId }`, set by `claimSubmission(..., { changeRequest })` in the same atomic update (and restored on release); the activity event keeps its metadata as before. UI: `pages/reports/reworkKit.tsx` (`ReworkCard`, `StepRework`, `ReworkRoundsList`, `ReworkDetails`, `ReworkCoaching`), `components/ReworkCauseSelect.tsx` (no cause chosen by default; grouped options).


**Downloads (R5).** `GET /api/reports/v2/export?<the same filters as /api/reports/v2>&format=json|csv` (page and limit ignored; the table filters `status`, `delay`, `q`, `sort` apply): the same figures as the report, **every** work of the table, and `details[]` with the step timeline (`workTimeline`, the same as `/works/:id`) of each late or overdue work (`completed_late` or `overdue`). More than `REPORT_EXPORT_MAX_WORKS` = 5000 works → 400 `TOO_MANY_WORKS` ("narrow the filters"). Same access and delay-reason privacy as the report (the input is loaded once by `loadEngineInput`). CSV (`v2.csv.js`): one row per work, columns Topic, Type, Calendar, Publish date, Status, Completed date, Days late/overdue, Stuck at step, Step owner, Root cause, Delay reason category, Delay reason note, Caused by (the root cause's owner, its approvers, or "Late plan approval"); UTF-8 with BOM, quoted per RFC 4180, a cell starting with = + - @ (or tab / CR) gets a leading '. File name `reportExportFileName` (@mmp/shared): `HACA-Report-<period label>-<calendar>-<person>.csv`, only letters (any script), digits, spaces, `.`, `_`, `-`; the web names the download itself with the same function (Content-Disposition is not readable across origins). Print views (`ReportPrintView.tsx`): A4 portrait; header (HACA logo, "Creative Production Report", period, calendar, person, generated at IST and by whom), summary cards, quality and the coaching note (profile only), By calendar (All only), trend and donut at a fixed size with no animation, delay reasons, the full works table (header repeated on each page), "Late and overdue details" (status line, root cause, note, caused by, the step chain); page breaks between sections; no buttons, links or contact details. `window.print()` runs once the data, both charts and the logo have rendered (`?autoprint=0` turns it off). Buttons: "Download PDF" (the print view in a new tab) and "Export CSV" on /reports (report.view for everyone; with a person selected, only with `team.profile.report`) and on the profile Report tab (`team.profile.report`; an Executive on their own profile gets none). The export enforces the same: a person other than `all` without `team.profile.report` → 403 (the own-scope self export is unchanged), and the print view shows "Not available" without asking.

**Dashboard v2 (D1, API only; `apps/api/src/modules/reports/dashboardV2.service.js`).** A live "right now" view on the engine's definitions, so its numbers match Reports. The new router is mounted at `/api/dashboard/v2`. D4 removed the old dashboard (`dashboard.service.js`, `reports/controller.js`, `dashboard.routes.js`: `/api/dashboard`, `/overview`, `/summary`, `/:role` now answer 404) and the shared `DASHBOARD_KPI_STATUSES` / `dashboardKpiCounts`. Shared helpers added to `reports.ts` (no definition changed): `NOW_BOARD_STAGES` (Script, Shoot, Content, Design, Edit, Post), `stepNowState` (done > blocked > paused > locked > waiting_approval > changes_requested > in_progress > not_started, the `stuckAt` order), `stuckAtText`, `nowOpenSteps`, `nowCounts`, `completedBetween`, `stepDueKey`, `isOpenStep`.

| Part | Rule |
|---|---|
| Works in view | Approved plan rows (the rows with steps) with an open live step, a step changed since yesterday (IST), or a publish date from today to today + 3. No period. Skipped steps ignored everywhere. |
| `rightNow.dueToday` | Open, unlocked steps due today (IST). |
| `rightNow.overdueNow` | Open steps past their due day and not waiting on a reviewer: the engine's step-overdue rule (`stepOverdueDays`), so it equals the report's overdue steps over the same rows. |
| `rightNow.waitingApproval` | Open steps waiting on a reviewer by their latest version (`markAwaitingReview`); `oldestDays` = the longest wait (`approvalWaitDays`). |
| `rightNow.blockedOrPaused` | Open steps blocked (an active blocker or status Blocked) or paused. |
| `rightNow.postingToday` | Approved rows publishing today; `completed` by the engine's Completed rule. |
| `list` keys | `due_today`, `overdue_now`, `waiting_approval`, `blocked_or_paused`, `posting_today`: `GET /api/dashboard/v2/list?key=&calendar=` returns that list (at most 200 + total). |
| `board` | Open, unlocked, live steps by stage (the six stages above): topic, owner name, due (IST), state, started (IST), days overdue; most overdue first, then due soonest; at most 15 per stage + `count`, and `total`. |
| `comingUp` | Tomorrow to today + 3 (IST): open steps due then (locked ones included, flagged) and works publishing then; at most 20 each + total. |
| `justCompleted` | Works completed today or yesterday (IST) by the engine's Completed rule (an approved row, or an approved step with its Post still open, is not done), with on time / late. |
| `atLimit` | How many active people who take steps are at or over their active-step limit (`dueThisWeek ≥ limit`, the Workload page's `workloadFor`). A number only, no names. |
| `attention` | This viewer's items only, most days first then oldest, at most 20 + `total`. Approvers (Creative Manager, Marketing Growth Manager): reviews on the calendars the resolver routes to them (`decisionCalendars`), plan approvals, edit / delete / move requests on the calendars where they approve plans (`planApproverCalendars`), pause requests on their calendars; never their own work, plan or request. SM Manager: steps with no owner, overdue steps, Post steps due today or tomorrow, their own edit / move requests and plan rows sent back with changes requested. Admin: all of these plus pending access requests (name and requested role only). Read-only roles (the heads, the Viewer): the admin items minus access requests, every one `readOnly: true`. Each item: `kind`, `workId` (contentPieceId) or `planId`, `stepId`, `stage`, `topic`, `calendar`, `ownerName`, `days`, `reason` (`stuckAtText` when the work is stuck at that step, else the root cause's text; requests carry their reason; a pause note is never shown), `link`, `readOnly`, `since`. |

`GET /api/dashboard/v2/me?calendar=` (a role that takes steps, or admin; others 404) reads only the caller's own steps (the owner id is the session's): `rightNow` (the step in progress with the earliest due day, its start and due date), `myDay` (due today, overdue, changes requested, waiting for approval), `toDoNext` (own actionable steps: overdue first, then changes requested, then due soonest; action `start`, `start_rework` or `submit`), `comingToMe` (own locked steps with the earlier step's name, owner name and due date), `recentFeedback` (the last 5 decisions on own steps: approved with the rating's score, tags and feedback, or changes requested with the reviewer's message, as the owner already sees them on the step; no average), `myWeek` (the engine's summary for `person=<self>` this IST week: completed, on time, late, pending). Delay reasons follow the report's own-scope rule.

Loading: `WorkItem.distinct` for the works in play, one `ContentPiece` query, then `loadEngineInput` (steps, versions, plans, reviewer names, as in Reports); attention adds one query each on `ContentPiece` (requests and submitted or sent-back rows), `CalendarPlan`, `PauseRequest`, `AccessRequest` (admin) and `Person` (requester names); `atLimit` reuses `workloadByPerson`. No query per row or step. Access checks (`dashboardV2.access.js`) are on the unguarded allow-list. Tests: `apps/api/test/dashboard_v2.test.js` (in the date run).

---

## 4. TODO / FIXME / commented-out code

Searched `apps/api/src`, `apps/web/src`, `packages/shared/src`, `functions`, `scripts` (tests excluded):

- `TODO`, `FIXME`, `HACK`, `XXX`: **none**.
- In-code `VERIFY`: `apps/api/src/modules/calendar/planGrid.service.js:191`: the grid's Approval Status/Date column is the review decision on the **last creation step** (Edit for reels, Design otherwise).
- Commented-out code (lines that are a statement after `//`): none found. The only near-match, `apps/api/src/modules/workItems/access.js:123`, is an explanatory comment.

Code that is present but unused or retired (useful context, not bugs by itself):

| Item | Where | State |
|---|---|---|
| Workspace screens and APIs | `apps/web/src/pages/work/workspaces/*`, media/submission draft routes | Kept behind `WORKSPACES_LOCKED = true` (`packages/shared/src/index.ts:892`). |
| `reportdefinitions`, `scheduledreports` collections | database only | Report generation and scheduling removed in Phase 7e; the model code removed in R6. The collections and their data are kept (no migration). |
| `CalendarPlan.kind` `project` | `apps/api/src/modules/calendar/plan.model.js`; `CALENDAR_PLAN_KINDS` | Documented as removed; still in the enum. |
| Legacy priorities `Low`/`Medium`/`High` | `WorkItem.priority`, `ContentPiece.priority` enums | Shown as Normal. |
| Legacy blocker reasons, root causes, work types | model enums | Accepted on old records only. |
| `lib/queue.js` | `apps/api/src/lib/queue.js` | Stub after the Redis removal; its comment still says "SMTP / console" (the Resend driver also exists). |
| `apps/api/src/worker.js` | standalone scheduler | Not used by `render.yaml`. |
| Retired in R6 (removed, not kept) | old reports | `/api/reports/*` live reports and `live.service.js`, the Project KPI page, `/api/team/:id/performance` and `getPersonPerformance`, `/api/team/:id/report` and `getProfileReport`, `/api/people/:id/performance`, `/api/people/performance/team` and `people/metrics.js`, the `/reports/legacy` pages, the Phase 8 profile report print layout, `ReportViews.tsx` (chart helpers moved to `chartTheme.tsx`), `lib/reportExport.ts`, and the `report.configure` permission. |
| Retired in D4 (removed, not kept) | old dashboard | `/api/dashboard`, `/api/dashboard/overview`, `/api/dashboard/summary`, `/api/dashboard/:role` (404), `reports/dashboard.service.js`, `reports/dashboard.routes.js`, `reports/controller.js`; `TeamDashboardPage` (`/dashboard/legacy` redirects to `/dashboard`) with its revision-flag panel (flags stay on Issues and Blockers and the Review Hub; `GET /api/revisions/flags`, the `revision_pattern_flag` job and the data are unchanged), `GlobalFilterBar`, `GlobalFilterContext`; the shared `DASHBOARD_KPI_STATUSES`, `DashboardKpiKey`, `dashboardKpiCounts`; ProfileView's unused `/api/dashboard` call for read-only profiles. Kept: the My Work KPI strip (roles without steps still see it). |
| Retired in H4 (removed, not kept) | old Review Hub | `/feedback/legacy` page (`FeedbackPage.tsx`; its `timeAgo`, `describe` and `TimelineEvent` moved to `pages/feedback/timeline.tsx`), `PauseRequestsTab.tsx`, `PlanRequestsSection.tsx`, `PlansApprovalTab.tsx`; `GET /api/review-hub` (`reviewInbox`) and `GET /api/review-hub/requests` (`planRequests`, `requestIdOf`) answer 404. Kept: `GET /api/review-hub/steps/:id/timeline` (hub ▸ timeline, Review Studio owner view), `planApproverCalendars` (hub v2, dashboard), `revisionsLabel`, `lib/planRequests.ts` (now an alias of the badge event, used by plan review mode). |
| Phone verification | `PHONE_VERIFICATION_REQUIRED = false` (`packages/shared/src/index.ts:1285`) | Email-code flow kept behind the switch. |

---

## 5. Production environment (names only)

No values were read; `.env` files were not opened.

**API** (`apps/api/src/config/env.js` schema; `render.yaml` service `mmp-api`):

| Name | In `render.yaml` | Notes from code |
|---|---|---|
| `NODE_ENV`, `PORT` | yes | |
| `MONGODB_URI` | yes | `MONGODB_URI_TEST` used by tests only |
| `JWT_SECRET`, `JWT_REFRESH_SECRET`, `JWT_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | yes | |
| `FRONTEND_URL`, `COOKIE_DOMAIN` | yes | CORS and cookie domain |
| `TRUST_PROXY_HOPS` | **no** | Defaults to 2 hops in production (`apps/api/src/server.js:78`); Cloudflare proxy + Render. |
| `EMAIL_DRIVER` (`console` / `smtp` / `resend`), `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_LOGO_URL` | yes | Startup checks: SVG logo refused; required settings per driver. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | yes | For `EMAIL_DRIVER=smtp`. |
| `PHONE_OTP_CHANNEL` (`email` / `sms`) | yes | `sms` refused at startup. |
| `STORAGE_DRIVER` (`local` / `bunny`), `BUNNY_STORAGE_ZONE`, `BUNNY_STORAGE_HOST`, `BUNNY_STORAGE_KEY`, `BUNNY_CDN_URL`, `BUNNY_TOKEN_KEY` | yes | With `bunny` every Bunny setting is required (`env.js:54–110`). |
| `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD` | yes | Baseline admin seeding. |
| `TZ` | no | Read by some scripts; see the deadline note in §3c (**VERIFY** the live value). |

**Web** (Vite, build time): `VITE_API_BASE_URL`, `VITE_SOCKET_URL` (`apps/web/.env.example`).

**Cloudflare Pages Function** (`functions/api/[[path]].js`): `API_ORIGIN`. If unset, the function falls back to a hard-coded Render origin in the file. It sets `X-Forwarded-Host`, `X-Forwarded-Proto`, and `X-Forwarded-For` from `CF-Connecting-IP`.

**Scripts only:** `MOBILE_CHECK_BASE`, `MOBILE_CHECK_ACCOUNTS`, `MOBILE_CHECK_PASSWORD` (`apps/web/scripts/mobile-check.mjs`), `MATRIX_OUT`, `DEBUG`.

---

## 6. Observations for live-bug diagnosis (from code; not confirmed in production)

1. **`Feedback` means two things.** Link-submitted steps wait for review as `Feedback` (§3b.2). Anything that checks `status === 'Pending'` alone (filters, counts, reminders) misses them. Example: `todo_escalation` looks at `Not Started` / `In Progress` / `Pending` only (`runner.js:275`), so steps waiting for review or sent back are never reminded, and its "inactive" test is `updatedAt`, which any save resets.
2. **Scheduler start-up sweep.** Every API start (deploy, restart, Render spin-up) runs all five jobs once right away. The overlap guard is per process, so two instances would run each job twice. Owner/manager notices in `overdue_escalation` are "once each", which limits duplicates there; check other jobs if duplicate notifications are reported.
3. **Time zones (resolved).** All step deadlines, posting dates, `calculateStageDueDate`, overdue (`isPastDueDay`), and At Risk (`stepIsAtRisk`) now operate on IST calendar date keys via `istDateKeyToDate` / `dateToIstDateKey` (`@mmp/shared`), independent of server `TZ`. `WorkItem.deadline` is the single source of truth (`dueDate` synced). Pre-existing shifted rows can be audited/repaired with `node apps/api/scripts/repair-step-deadlines.js --db-name=<dbName>` (dry-run by default; `--confirm` to write).
4. **Approval routing depends on data.** Who may approve, review, or post on a calendar comes from WorkflowConfig records plus defaults (§3d). "Nobody can approve" issues should start with `/settings/access` and `GET /api/access-admin/calendars`.
5. **Approved rows are editable** (since `e5ae1dd`), and edits change live steps (reassign, deadlines, shifted dates). Unexpected step changes after approval may come from plan edits; the row history shows "Edited after approval" and `ActivityEvent` holds the step changes.
6. **Single-instance assumptions:** no shared Socket.IO adapter (live events only on the emitting instance) and a 5 s cache TTL for access settings (`PROGRESS.md` Access Phase E notes).
7. **Steps that reach their owner late.** A step unlocked (or, as the first step, created at approval) after its own deadline is late from the start. Its delay context then carries `upstream = { kind: 'arrived_late', daysLate }` (unlock IST date − deadline IST date), worked out by the server when no previous-step delay applies; the dialog says "This step reached you N day(s) after its deadline" and pre-selects "Delayed by previous step". Shown elsewhere as "Reached the owner N day(s) after its deadline".
8. **Delay reasons (display only).** A late submit now answers `400 DELAY_REASON_REQUIRED` until the owner picks a reason and writes at least 10 characters; the submit dialog asks for it first (`GET /api/work/:id/delay-context`). A "cannot submit" report on a late step is most likely this. Late is by IST date: due today is never late, 00:00 IST the next day is. Who sees a reason: the step's owner, leadership and the read-only roles (Work Detail, Review Studio above the decision bar, Review Hub step panel, Tracker chip, profile Work tab, Overdue report "Delay reason" / "Upstream delay" columns). Other workers never do: `delayReasons` is `select: false`, dropped from other people's steps (`viewerRules.js`) and from `delay_reason_given` activity.
9. **Cookies and proxy:** login relies on the Cloudflare Pages Function making the API cookie first-party. Sockets and large uploads go straight to the API with short-lived direct tokens (`apps/api/src/lib/directTokens.js`). Login issues on one browser only (Safari/iPhone) point there.
