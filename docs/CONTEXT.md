# HACA Team-Space: project context

**Current as of:** 26 December 2026. Written from the code on `develop`, after the redesign proposal was merged.
**Product:** HACA Team-Space | Marketing OS. The installed app is called **Team-Space**.
**Repository:** `haca-forge` (npm workspaces: `@mmp/shared`, `@mmp/api`, `@mmp/web`).
**Tests:** see §7. Counts change with every phase, so the latest are in `docs/PROGRESS.md`.

**Precedence:**
- Where this file and the code disagree, the code wins.
- Anything not confirmed in the code is marked **VERIFY**.
- Planned redesign changes are **not** described here as built. They are in [`/ui-redesign`](../ui-redesign/README.md).

Related documents:
- [ROLES_AND_FEATURES.md](ROLES_AND_FEATURES.md): who can do what.
- [UI.md](UI.md): the current look and shared controls.
- [WORKSPACES.md](WORKSPACES.md): how steps are worked on and submitted.
- [ACCESS.md](ACCESS.md): calendar settings and fixed rules.
- [CURRENT_STATE.md](CURRENT_STATE.md): the full code snapshot, with routes.

---

## 1. What it is

An internal portal for HACA's in-house marketing and creative team. It manages two things:
- **Work:** plan, assign, produce, review, publish and track creative deliverables (Reels and design types) across 5 creative calendars.
- **Team:** step-count workload, profiles and reports.

It is single-brand (HACA only). Leads, campaigns, targets, attendance and file libraries were removed in the October 2026 scope reset and are out of scope.

## 2. Stack and hosting

| Part | What the code uses |
|---|---|
| Runtime | Node ≥ 22 (`package.json` engines, `.nvmrc`) |
| API (`apps/api`) | Express 5 (ESM, plain JavaScript), Mongoose 8 on MongoDB, Socket.IO, CASL, `node-cron` |
| Web (`apps/web`) | React 18, Vite, TypeScript, Tailwind CSS, React Query |
| Shared (`packages/shared`) | TypeScript, built with tsup: roles, permissions, schemas (Zod), workload, timing rules, `BRAND` |
| Scheduled jobs | `node-cron` inside the API process (`apps/api/src/lib/scheduler.js`): `overdue_escalation` (every 15 min), `todo_escalation` (09:00), `blocker_dependency_alert` (10:00), `revision_pattern_flag` and `pause_reminders` (hourly). `npm run worker -w apps/api` runs the same scheduler on its own. |
| Queue | **None.** Redis and BullMQ were removed in `9d0cbb4` (24 Nov 2026). `apps/api/src/lib/queue.js` is a stub. Email is sent directly. |
| Email | `EMAIL_DRIVER` = `console` (default), `smtp` or `resend` |
| Files | `STORAGE_DRIVER` = `local` (default) or `bunny` (Bunny.net) |
| Hosting | API on Render (`render.yaml`, health check `/api/health`). Web on Cloudflare Pages, where a Pages Function proxies `/api/*` to the API (`functions/api/[[path]].js`). |
| Health routes | `/api/status`, `/api/health`, `/api/ready` |

## 3. Guardrails (fixed rules)

These hold in the code and must hold in every change:
1. **No ranking.** No leaderboards, no comparing workers, no speed rankings, no incentive-linked metrics. Team Directory never sorts by load (`apps/api/src/modules/team/service.js`). Reports have no per-person totals.
2. **Own timing only.** A worker sees their own step's due date and their own time since they pressed Start. There are no shared clocks and no countdowns.
3. **Timers are display-only.** No escalation is based on hours worked.
4. **Ratings:** an average is shown only after 3 ratings.
5. **Privacy:**
   - Executives see only the work they take part in. Other work, `/team` and other people's profiles answer 404.
   - Contact details are hidden from Executives (except their own) and from the Viewer.
   - DMs are private, including from the Admin.
6. **Nobody decides on their own work.** This covers reviews, plan approvals, pause requests and revision flags (`SELF_FORBIDDEN_PERMISSIONS`).
7. **Read-only roles** (Marketing Head, Production Head, Viewer): every write is refused with 403, except on their own account.
8. **At least one active Admin** always remains.
9. **No presence dots in content.** The admin Live Status page is the only presence screen.

## 4. Roles (8)

Keys and titles come from `ROLE_KEYS` and `ROLE_LABELS` in `packages/shared/src/index.ts`. Permissions come from `SYSTEM_ROLES`, with 39 permission keys in the catalog.

| Key | Display title | Read-only | Data scope | Takes steps | Home |
|---|---|---|---|---|---|
| `admin` | Admin | no | all | no | `/dashboard` |
| `creative_head` | Marketing Head | **yes** | all | no | `/dashboard` |
| `production_head` | Production Head | **yes** | all | no | `/dashboard` |
| `creative_lead` | Creative Manager | no | all | no | `/dashboard` |
| `growth_lead` | Marketing Growth Manager | no | all | no | `/dashboard` |
| `sm_manager` | SM Manager | no | all | **yes** (owns every Post step) | `/dashboard` |
| `executive` | Executive | no | **own** | **yes** | `/my-work` |
| `viewer` | Viewer | **yes** | all, no contact details | no | `/dashboard` |

Menus, permissions, contact redaction and profile tabs per role: [ROLES_AND_FEATURES.md](ROLES_AND_FEATURES.md).

**How roles are given:**
- A public access request can ask only for `executive` or `sm_manager` (`REQUESTABLE_ROLES`).
- Only an Admin grants the other six (`ADMIN_GRANTED_ROLES`).
- Who approves and reviews on each calendar is a setting on Access & Approvals (`/settings/access`). By default:
  - Ads → Marketing Growth Manager.
  - Every other calendar → Creative Manager.
  - Posting → SM Manager.
  - Fallback → Admin.

  Details: [ACCESS.md](ACCESS.md).

**Worker job roles and step eligibility:**

| Job role | Steps |
|---|---|
| Writer | Script, Content |
| Cinematographer | Shoot |
| Graphic Designer | Design |
| Video Editor | Edit |
| All Rounder | Script, Content, Shoot, Design, Edit |

- Post belongs to SM Managers only.
- Work preferences can narrow eligibility, never widen it (`effectiveStepsFor`).

## 5. Work model

### 5.1 Calendars
There are five calendars, each shown with its display name and stored under its key:

| Display name | Key |
|---|---|
| SM Calendar | `sm` |
| Sales Calendar | `sales` |
| Ads Calendar | `ads` |
| Academics & Management Calendar | `academics_management` |
| Other | `other` |

### 5.2 Deliverable types
There are 15 types: Reel plus 14 design types (`CANONICAL_DELIVERABLE_TYPES`, `DESIGN_WORKFLOW_TYPES`):

| Group | Types |
|---|---|
| Video | Reel |
| Postable design | Static Post, Carousel Post, Story |
| Non-postable design | Poster, Brochure, Flyer, Banner, Standee, Certificate, ID Card, Presentation, Newsletter, Merchandise, Other |

- **Going live:** only Reel, Static Post, Carousel Post and Story have a Post step (`POSTABLE_WORK_TYPES`).
- **Older stored names** are still accepted as legacy values but are not offered: Cover Image, Thumbnail, Meta Ad Creative, Class Announcement, Orientation Creative, Graduation Creative, Offer Creative, Placement Poster and Custom Request.

### 5.3 Workflows and due dates
Workflows are chosen per plan row until the row is approved. Due dates count back from the posting day F (`STAGE_DUE_OFFSETS`):

| Workflow | Steps and due dates |
|---|---|
| Reel · Full | Script F-8 → Shoot F-5 → Edit F-2 → Post F |
| Reel · Shoot + Edit | Shoot F-5 → Edit F-2 → Post F |
| Reel · Edit only | Edit F-2 → Post F. Needs a source video: an app upload or a Drive / Docs link. |
| Postable design | Content F-5 → Design F-2 → Post F. "Design only" drops Content. |
| Non-postable design | Content F-5 → Design F-2, then handover on F |

How reviews work:
- Script, Content, Shoot, Design and Edit go to the calendar's reviewer.
- Approval needs a 1–5 star rating.
- A revision request needs one of 7 root causes and a comment.
- Post has no review: the posting owner marks it posted with the live link.

### 5.4 Owner suggestions
One rule is used for autofill, Excel import and Recommended Owner (`suggestOwners` / `pickOwner` in `@mmp/shared`). It picks in this order:
1. Eligible people.
2. The fewest steps due in the step's 7-day window.
3. The fewest steps in progress.
4. By name.

Nobody is excluded for load: an over-limit pick comes with a warning.

### 5.5 Workload: step counts, no percentages
Workload counts steps the owner has to act on, due today or in the next 6 days, with overdue steps included, against the person's active-step limit (default 4). The definitions are in `packages/shared/src/index.ts`, "Simple workload".

| Band | Rule |
|---|---|
| Available | 2 or fewer due this week |
| Busy | 3 up to the limit |
| Over | above the limit |

- Counts are real and never capped.
- There are no hours, capacity or percentages (`apps/api/src/modules/workload/routes.js`).
- An old percentage constant (`WORKLOAD_BANDS`, `getWorkloadBand`, `CAPACITY_BANDS`) is still in the shared package but unused. Its removal is decided ([redesign summary](../ui-redesign/recommendations/redesign-summary.md) item 6).

### 5.6 Timing and labels
- **Recorded per step:** `unlockedAt`, `assignedAt`, `startedAt`, `submittedAt`, `decisionAt`, `approvedAt`, `postedAt`, plus blocked, pending and paused intervals.
- **Labels** (`stepTimeLabels`, `projectTimeLabel`; days compared in Asia/Kolkata):
  - Overdue.
  - Waiting: earlier step late.
  - Done on time / Done N days late.
  - Late: earlier step.
  - Blocked N days.
- **Priority** is Normal or Urgent.

### 5.7 How steps are submitted today
The production workspaces are **built but locked**: `WORKSPACES_LOCKED = true` in `@mmp/shared`.
- Every workspace route shows "This workspace is locked for now".
- Steps are submitted from My Work or Work Detail with links: Google Drive, Docs, Zoho, or any https link.
- Details: [WORKSPACES.md](WORKSPACES.md).

## 6. Features in the app today

| Area | Route | Notes |
|---|---|---|
| Dashboard | `/dashboard` | Right now tiles, Needs attention, In progress, Coming up, Just completed. Read-only roles see items without action buttons. |
| My Work | `/my-work` | "Your day", then the person's steps. For roles that take steps. |
| Creative Calendar | `/calendar` | Tabs: Month, Plans and approval, Content flow tracker; plus the plan grid. Executives see their own items in Month. The other two tabs are refused by the API for them (a decided fix hides the tabs, phase F). |
| Work | `/work`, `/work/:id` | Work items and Work Detail, with a read-only pipeline of the whole piece |
| Review Hub | `/feedback` | Review queue and requests; Review Studio at `/feedback/review-studio` and `/work/:id/review` |
| Published | `/published` | Posted and Handed over |
| Issues and Blockers | `/issues` | Needs `people.view` |
| Team Workload | `/workload` | Step counts (§5.5) |
| Team Directory and profiles | `/team`, `/team/:id`, own profile `/profile` | Tabs in [ROLES_AND_FEATURES.md](ROLES_AND_FEATURES.md) §5 |
| Reports | `/reports` | Aggregates by cause and calendar; works list; PDF and CSV; Project KPIs |
| Team Chat | `/chat` | Team channel, groups, DMs, share-to-chat media cards |
| Notifications | `/notifications` | Plus the header bell |
| Settings | `/settings` | 3 tabs: **Security** (password, sessions and devices), **Notifications**, **Preferences** |
| Admin | `/admin/access-requests`, `/admin/live`, `/settings/access` | Three separate menu items today. `/admin/users` redirects to `/team`. |
| Sign-in and passwords | `/login` (views: Sign in, Request access, Reset password), `/set-password` | — |

**Built but switched off, or not built:**
- **Phone verification code (OTP):**
  - The flow exists (`POST /api/me/phone-otp/send` and `/verify`), but `PHONE_VERIFICATION_REQUIRED = false`, so the phone number saves without a code.
  - If it were switched on, the code would go by email: `PHONE_OTP_CHANNEL` defaults to `email`, and `sms` has no provider.
  - Decision: it stays off.
- **Caption and hashtags:** **not built.**
  - There is no caption field, counter or copy action in the Writing Studio or the Post workspace.
  - It is deferred as a separate feature after the redesign. The proposed design is in the [redesign summary](../ui-redesign/recommendations/redesign-summary.md) §12.
- **Telegram bot:** removed (15 Dec 2026).

## 7. Commands and gate

```bash
npm install
npm run build -w packages/shared      # shared package (the API and web import its build)
npm run dev                           # API :8080 and web :5173 together
npm run typecheck                     # shared and web (tsc --noEmit); the API is plain JS
npm run build -w apps/web             # production web build
npm test                              # every workspace (API and web, Vitest)
npm run check:syntax                  # API syntax check
```

- **Gate before every merge:** typecheck with 0 errors, a clean web build, and all tests passing with no skips. The counts go in `docs/PROGRESS.md`.
- **Latest counts (26 Dec 2026, Phase D):** see the Phase D entry in `docs/PROGRESS.md`.

**Database scripts** (dry run by default, local databases only unless stated):
- `node apps/api/scripts/reset-and-seed.js --confirm --db-name=<db>` seeds the demo users.
- `node apps/api/scripts/setup-fresh-database.js` sets up an empty database. See [ATLAS.md](ATLAS.md) for `--allow-remote`.
- `node apps/api/scripts/migrate-roles.js` moves an older database to the 8-role model.

**Seed passwords:**
- They are never in source or docs. They come from `SEED_PASSWORD_<KEY>` and `ADMIN_SEED_PASSWORD` in the git-ignored `apps/api/.env`.
- The seeded accounts use `@demo.haca.local` addresses. The roles behind the seed keys changed in Phase 12b (for example, key `EXECUTIVE` is a Marketing Head); see `reset-and-seed.js`.

## 8. Working rules

- **Branches:**
  - Work and push on `develop` only.
  - `main` changes only on an explicit "release".
  - Feature branches merge into `develop` with `--no-ff`.
  - No force-push and no `reset --hard`.
- **No new dependencies** without approval.
- **Data safety:**
  - Never delete database collections or data, and never touch production.
  - Destructive scripts are dry-run by default and need `--confirm` and `--db-name`.
  - Demo and screenshot runs use `EMAIL_DRIVER=console` and a local demo database that is dropped afterwards.
- **Secrets** are never logged or committed. `apps/api/.env` is git-ignored.

## 9. History (short)

| When | Change |
|---|---|
| Oct 2026 | Scope reset: work and team only; HACA-only; 5 calendars |
| Nov 2026 | Workflow V2, workspaces, individual timing, Team Directory and profiles, Team Chat, Access Phases B–E |
| 24 Nov 2026 | Redis and BullMQ removed; `node-cron` in the API |
| Phase 12 | Workspaces locked behind `WORKSPACES_LOCKED`; steps submitted with links |
| Phase 12b | 8 roles: `creative_head` became read-only Marketing Head; `executive` became the production worker; `team_member` removed |
| Dec 2026 | Dashboard v2, Review Hub, reports v2 and rework tracking; workload moved to step counts; Telegram removed; rebrand to HACA Team-Space (18 Dec); installable app (22 Dec); Tile H brand icons and installed app name "Team-Space" (26 Dec) |
| 26 Dec 2026 | UI/UX audit (`docs/UI_UX_AUDIT_REPORT.md`) and the redesign proposal (`/ui-redesign`, not built) |
