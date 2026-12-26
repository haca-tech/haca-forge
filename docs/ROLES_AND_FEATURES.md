# HACA Team-Space: roles and features

**Current as of:** 26 December 2026, from the code on `develop`.
**Source of truth:** `packages/shared/src/index.ts`:
- `ROLE_KEYS`, `ROLE_LABELS`
- `SYSTEM_ROLES`, `V2_VIEWER`, `V2_LEAD`
- `REQUESTABLE_ROLES`, `ADMIN_GRANTED_ROLES`
- `seesContactDetails`

**Precedence:**
- Where this file and the code disagree, the code wins.
- [ACCESS.md](ACCESS.md) covers the per-calendar settings and recovery.
- **VERIFY** marks what was not confirmed in the code.
- Planned redesign changes (menus with tabs, fewer items) are **not** built. They are in [`/ui-redesign`](../ui-redesign/README.md).

---

## 1. The 8 roles

| Key | Display title | Who it is | Read-only | Data scope | Takes steps | Home |
|---|---|---|---|---|---|---|
| `admin` | Admin | Runs the system: people, access, settings. Holds every permission (locked role). Backup approver on every calendar. | no | all | no | `/dashboard` |
| `creative_head` | Marketing Head | Leadership; watches everything, decides nothing | **yes** | all | no | `/dashboard` |
| `production_head` | Production Head | Same access as Marketing Head | **yes** | all | no | `/dashboard` |
| `creative_lead` | Creative Manager | Approver: reviews steps, approves plans, assigns people | no | all | no | `/dashboard` |
| `growth_lead` | Marketing Growth Manager | Same permissions as Creative Manager; by default decides on the Ads calendar | no | all | no | `/dashboard` |
| `sm_manager` | SM Manager | Planner: plans the calendars, creates work, owns and posts every Post step, resolves blockers | no | all | **yes** | `/dashboard` (also has My Work) |
| `executive` | Executive | Production worker (Writer, Cinematographer, Graphic Designer, Video Editor or All Rounder) | no | **own** | **yes** | `/my-work` |
| `viewer` | Viewer | Read-only observer of the plan and step status | **yes** | all (no contact details) | no | `/dashboard` |

- **Home** is `/my-work` for the own-scope role and `/dashboard` for the rest. Read-only roles that open `/my-work` are sent to `/dashboard`.
- **Read-only** means every write is refused with `403 READ_ONLY_ROLE`, except on the person's own account: sign-out, password, own profile and settings, and notification and chat read markers.
- **How roles are given:**
  - A public access request can ask for `executive` or `sm_manager` only.
  - Only an Admin grants `admin`, `creative_head`, `production_head`, `creative_lead`, `growth_lead` and `viewer`.
- The label shown on screen is always the display title, never the key. Today Team Chat falls back to the raw key in three places. This is a bug, fixed in phase F ([redesign summary](../ui-redesign/recommendations/redesign-summary.md) item 13).

## 2. Permissions per role (`SYSTEM_ROLES`)

The catalog has 39 permission keys. Code checks permissions (`can(permission, { calendar, ownerId })`), never role names.

| Role | Permissions |
|---|---|
| `admin` | All 39 |
| `creative_head`, `production_head` (`V2_VIEWER`) | `calendar.view`, `work.view_all`, `feedback.view_all`, `assignment.view`, `people.view`, `analytics.team`, `report.view`, `chat.read`, `team.profile.view`, `review.read_all`, `team.profile.report` |
| `creative_lead`, `growth_lead` (`V2_LEAD`) | `calendar.view`, `work.view_all`, `feedback.view_all`, `assignment.view`, `people.view`, `people.assign`, `calendar.approve`, `feedback.give`, `feedback.respond`, `revision.classify`, `assignment.override`, `work.update.own`, `analytics.team`, `report.view`, `chat.use`, `chat.group.create`, `chat.moderate`, `team.profile.view`, `review.decide`, `review.read_all`, `people.manage_operational`, `team.profile.report`, `chat.mention_all`, `chat.share_asset`, `chat.revoke_share` |
| `sm_manager` | `calendar.view`, `calendar.plan`, `work.create`, `assignment.override`, `work.update.own`, `feedback.respond`, `analytics.team`, `report.view`, `people.view`, `chat.use`, `chat.group.create`, `chat.moderate`, `team.profile.view`, `work.manage_steps`, `blocker.resolve.any`, `publish.post`, `publish.edit_live_link`, `review.read_all`, `chat.mention_all`, `chat.share_asset` |
| `executive` | `work.update.own`, `work.request`, `feedback.respond`, `chat.use` |
| `viewer` | `calendar.view`, `work.view_all`, `analytics.team`, `report.view` |

**Calendar settings and fixed rules:**
- Who approves plans, reviews, posts and acts as fallback on each calendar is a setting, edited by the Admin on Access & Approvals.
- A Creative Manager, Marketing Growth Manager or SM Manager can be limited to some calendars. The limit wins over any setting.
- Nobody decides on their own work: `review.decide`, `revision.classify` and `calendar.approve` never apply to the person's own work.

Details on all three: [ACCESS.md](ACCESS.md).

A code comment above `SYSTEM_ROLES` still says "The 7 fixed system roles"; there are 8.

## 3. Menus today

The menus come from the sidebar and drawer lists in `apps/web/src/components/Layout.tsx`. Settings (the gear) and the bell are there for every role.

| Role | Menu items | Count |
|---|---|---|
| `executive` | My Work · Creative Calendar · Published · Review Hub · Notifications | 5 |
| `sm_manager` | Dashboard · My Work · Creative Calendar · Published · Work · Review Hub · Team Workload · Issues and Blockers · Reports · Team Directory | 10 |
| `creative_lead`, `growth_lead` | Dashboard · Creative Calendar · Published · Work · Review Hub · Team Workload · Issues and Blockers · Reports · Team Directory | 9 |
| `creative_head`, `production_head` | The same 9 | 9 |
| `admin` | The same 9 · Access Requests (with a count badge) · Live Status · Access & Approvals | 12 |
| `viewer` | Dashboard · Creative Calendar · Published · Work · Reports | 5 |

**Why items show or hide:**
- Review Hub needs `feedback.view_all` or `review.read_all`.
- Team Workload, Issues and Blockers, and Team Directory need `people.view`.
- The three admin items need `user.approve`, `user.manage` and `settings.access.manage`. Only `admin` holds them.

The redesign proposes at most 8 items per role, with Team, Work and Admin as tabs. **That is not built.**

## 4. What each role can do

| Capability | `admin` | `creative_head` / `production_head` | `creative_lead` / `growth_lead` | `sm_manager` | `executive` | `viewer` |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Access requests, invites, roles, suspensions, password resets, forced logouts | Yes | No | No | No | No | No |
| Access & Approvals (calendar settings, limits, history) | Yes | No | No | No | No | No |
| Change a person's registered email | Yes | No | No | No | No | No |
| Plan calendars, create work, manage steps | Yes | No | No | Yes | No | No |
| Approve plan rows (where the calendar names them) | Fallback | No | Yes | No | No | No |
| Review steps: approve with a 1–5 rating, request changes with a root cause, reopen | Fallback | No | Yes | No | No | No |
| Classify revision root causes | Yes | No | Yes | No | No | No |
| Assign or override owners | Yes | No | Yes | Yes (override) | No | No |
| Work on and submit own steps | If owner | No | If owner | If owner | Own steps | No |
| Mark a Post step posted, edit the live link | Yes | No | No | Yes | No | No |
| Report a blocker | Any work | No | Any work | Any work | Own work items | No |
| Resolve or remind on a blocker | Yes | No | No | Yes | As step owner | No |
| Read review text (revision notes, comments, rating feedback, clip threads) | Yes | Yes | Yes | Yes | Own steps | No |
| Team Directory and profiles (`/team`, `/team/:id`) | Yes | View | Yes | View | No (404) | No |
| Edit workers' operational fields (job role, preferences, step limit, department) | Yes | No | Yes | No | No | No |
| Profile report: view and download PDF / CSV (`team.profile.report`) | Yes | Yes | Yes | No | No | No |
| Team Workload, Issues and Blockers | Yes | View | Yes | Yes | No | No |
| Reports and Project KPIs | Yes | Yes | Yes | Yes | No | Yes |
| Team Chat | Full | Read only | Full | Full | Full | None |
| Create and manage chat groups | Yes | No | Yes | Yes | No | No |
| Share an approved asset to chat | Yes | No | Yes | Yes | If the asset owner | No |

Sources: the permissions in §2, `apps/api/src/modules/blockers/routes.js` and `apps/api/src/modules/workItems/access.js` (`requireBlockerAccess`), and `apps/api/src/modules/chat/routes.js` and `service.js`. The Executive has no `report.view`, so Reports is refused and not in its menu.

### 4.1 Dashboard

`/dashboard` is one page. Its "Needs attention" list depends on `attentionScope` (`apps/api/src/modules/reports/dashboardV2.service.js`):

| Part | Who |
|---|---|
| Decisions: reviews waiting; plan, edit, delete, move and pause requests | Admin, approvers, read-only roles |
| Operations: steps with no owner, overdue steps, posts due | Admin, SM Manager, read-only roles |
| Sent back to you | Admin, SM Manager |
| Access requests | Admin |

- **Read-only roles** see every item **without an action button**.
- **New plan** shows only for the SM Manager.
- **Executives** never see `/dashboard`. Executives and SM Managers get "Your day" on `/my-work`.
- **VERIFY:** which decision items the Viewer's list contains. It has no review-text permissions.

### 4.2 Calendar for the Executive

- The Month tab shows the Executive their own items.
- The Plans and Tracker tabs are visible to them, but the API refuses them (403).
- **Decided fix (phase F):** hide those tabs for any role without the matching permission. Executives keep the Month view.

### 4.3 Chat

| Feature | Who |
|---|---|
| Team channel and groups | Everyone with `chat.use` or `chat.read` |
| Create, edit and archive groups, add members | `chat.group.create`: Admin, both approvers, SM Manager |
| Unarchive groups | `chat.moderate` |
| DMs | Between two active users who are not read-only (`getOrCreateDMChannel`). Executives can send and receive DMs. |
| Admin reading DMs | Never |
| Read only | Marketing Head and Production Head (`chat.read`): they read channels; no sending, reactions or pins |
| No chat | Viewer: no menu item, and the route is guarded |

Known wording bugs, both fixed in phase F ([redesign summary](../ui-redesign/recommendations/redesign-summary.md) item 14):
- The composer note shown to read-only roles says "Executives have read-only access in team channels." It should name the read-only roles.
- The DM errors in `chat/service.js` say "Executives" where they mean read-only roles.

## 5. Contact details and profiles

### 5.1 Contact redaction

A role sees other people's email, phone and WhatsApp when `seesContactDetails` is true: data scope `all` and `contactDetails` not false.

| Role | Contact details of others |
|---|---|
| Admin, Creative Manager, Marketing Growth Manager, SM Manager | Shown |
| Marketing Head, Production Head | **Shown** (read-only, but the data scope is all) |
| Executive | Hidden. Only their own remain in API responses (`apps/api/src/middleware/redactContact.js`). |
| Viewer | Hidden (`contactDetails: false`) |

Profile KPI and report endpoints and their PDF and CSV downloads carry no contact details for anyone (Phase 8 rule; **VERIFY** against the current exports).

### 5.2 Profile tabs

Defined in `apps/web/src/pages/team/WorkerProfilePage.tsx`.

| Whose profile | Tabs |
|---|---|
| An Executive | **Overview**, **Work**, **Report**, **Ratings**, **Activity**, plus **Changes Log** for Admin, Creative Manager and Marketing Growth Manager |
| An SM Manager or an approver | **Overview**, then **Work** and **Report** if they own production steps, **Reviews** for an approver's own review work (when visible), and **Activity** |
| Admin and the read-only roles | **Overview** |

**Tab details:**
- **Report** replaced the older "Performance" tab. It is the same report as `/reports`, fixed to the person, plus their quality block.
- **Report downloads** (PDF and CSV) need `team.profile.report`.
- **Ratings** shows an average only after 3 ratings ("Collecting baseline" before that).
- **Changes Log:**
  - The tab shows to the three roles above.
  - The API (`GET /api/team/:id/changes`) still allows anyone with `team.profile.view`.
  - **Decided fix (phase F):** narrow the API to the same three roles (item 8).

**Who can open a profile:**
- `/team/:id` needs `team.profile.view`. Executives get 404, so a person's existence is not revealed.
- `/profile` is the person's own profile. Its transparency notice says that leadership sees their work history, timings and ratings.

### 5.3 Edit profile

- **Fields:** name, preferred name, avatar with circular crop, phone, WhatsApp, bio, languages and skills.
- **Registered email:** locked for the person; only an Admin changes it.
- **Bio limit:** the screen allows 500 characters, but the server limit is 200. **Decided fix (phase F):** raise the server to 500 (item 7).
- **Phone verification code (OTP):**
  - The flow is built (`/api/me/phone-otp/send` and `/verify`) but **switched off**: `PHONE_VERIFICATION_REQUIRED = false`, so the phone saves without a code.
  - If it were switched on, the code would go by email (`PHONE_OTP_CHANNEL` defaults to `email`; `sms` has no provider).
  - Decision: it stays off.

### 5.4 Settings

`/settings` has **3 tabs**:
- **Security:** password, and sessions and devices.
- **Notifications:** includes security alerts, which cannot be turned off.
- **Preferences.**

`?tab=notifications` opens that tab. A person who must change their password is kept on Security.

## 6. Workers

### 6.1 Job roles and steps

| Job role | Eligible steps |
|---|---|
| Writer | Script, Content |
| Cinematographer | Shoot |
| Graphic Designer | Design |
| Video Editor | Edit |
| All Rounder | Script, Content, Shoot, Design, Edit |
| (SM Manager role) | Post |

- Preferences can only narrow eligibility (`effectiveStepsFor`). A preference outside it is refused with `400 PREFERENCE_NOT_ELIGIBLE`.
- Job titles also include "Creative Manager (TL)" and "Social Media Manager".

### 6.2 What a worker sees

- **My Work:** "Your day", with their own step in progress ("Working for Xh Ym" from their own Start) and their own due date; then their steps.
- **Pipeline:** Work Detail shows the whole piece's pipeline, read-only, for projects they belong to. Other work answers 404.
- **Review text** on their own steps only.
- **No shared countdowns,** and no view of other people's timing.

### 6.3 Workload

Workload is step counts against a limit, not percentages. See [CONTEXT.md](CONTEXT.md) §5.5.

| Band | Rule |
|---|---|
| Available | 2 or fewer due this week |
| Busy | 3 up to the limit (default 4) |
| Over | Above the limit |

- Team Directory sorts by name, department or job role, never by load.
- Team Workload lists people by name.

### 6.4 Workspaces

The workspaces are built but **locked** (`WORKSPACES_LOCKED = true`), so steps are submitted with links. See [WORKSPACES.md](WORKSPACES.md).

Caption and hashtags are **not built**. They are deferred as a separate feature ([redesign summary](../ui-redesign/recommendations/redesign-summary.md) §12).
