# Roles: what the code does today

This file comes only from the code on `develop` at `0a15386`, the Phase 12b role model with 8 roles. The redesign follows it. Anything the code does not settle is marked **VERIFY**.

## Sources

| Short name | File |
|---|---|
| shared | `packages/shared/src/index.ts`: `ROLE_KEYS` (l.13), `ROLE_LABELS` (l.26-34), `APPROVER_ROLES` / `READ_ONLY_VIEWER_ROLES` / `LEADERSHIP_ROLES`, `ADMIN_GRANTED_ROLES` (l.117), `WORKER_JOB_ROLES` / `JOB_ROLES` (l.226-229), `REQUESTABLE_ROLES` (l.1547), `SYSTEM_ROLES` (about l.5088-5121), `seesContactDetails` (l.5239) |
| access | `apps/web/src/lib/accessCore.ts`: `isOwnScope`, `isReadOnly`, `isSuperuser`, `homePath` |
| layout | `apps/web/src/components/Layout.tsx`: grouped menu (l.183-488) and rail / drawer list (l.531-590) |
| dash | `apps/web/src/pages/dashboard/DashboardPage.tsx`: `readOnly`, `canPlan`, `canWorkload` (l.626-632) |
| dash-api | `apps/api/src/modules/reports/dashboardV2.service.js`: `attentionScope` (l.239-252) |
| redact | `apps/api/src/middleware/redactContact.js` and `apps/api/src/lib/roleAccess.js` (`canSeeContacts`, l.22) |
| css | `apps/web/src/index.css`: role badge colours (about l.446-461) |

## Summary

| Key | Display title (`ROLE_LABELS`) | Who it is in the team | Data scope | Read-only | Takes steps | Home |
|---|---|---|---|---|---|---|
| `admin` | Admin | Runs the system: people, access and settings. Locked role with every permission. | all | no | no | `/dashboard` |
| `creative_head` | Marketing Head | Leadership. Watches everything and approves nothing. | all | **yes** | no | `/dashboard` |
| `production_head` | Production Head | Leadership. Watches everything and approves nothing. | all | **yes** | no | `/dashboard` |
| `creative_lead` | Creative Manager | Team lead and approver: reviews steps, approves plans, assigns people. | all | no | no | `/dashboard` |
| `growth_lead` | Marketing Growth Manager | Approver with the same permissions as `creative_lead`. | all | no | no | `/dashboard` |
| `sm_manager` | SM Manager | Social media manager: plans the calendar, creates work, posts, resolves blockers, and takes steps too. | all | no | **yes** | `/dashboard` (also has My Work) |
| `executive` | Executive | Production worker. Job role is one of Writer, Cinematographer, Graphic Designer, Video Editor or All Rounder. | **own** | no | **yes** | `/my-work` |
| `viewer` | Viewer | Read-only observer with a narrow view: calendar, work, team analytics and reports. | all | **yes** | no | `/dashboard` |

The home is `homePath`: `/my-work` when the data scope is `own`, otherwise `/dashboard` (access). Read-only roles that open `/my-work` are sent to `/dashboard` (`ProtectedRoute readOnlyRedirect="/dashboard"`, `apps/web/src/App.tsx`).

How people get a role: `executive` and `sm_manager` can be requested at sign-up (`REQUESTABLE_ROLES`). Only an admin can grant `admin`, `creative_head`, `production_head`, `creative_lead`, `growth_lead` and `viewer` (`ADMIN_GRANTED_ROLES`).

## Menu items, in order, as the code builds them today

Below are the rail and drawer lists (layout l.531-590); the grouped menu at l.183-488 holds the same items. Settings is the gear at the foot of the rail for every role. The bell is in the header for everyone.

| Role | Items | Count |
|---|---|---|
| `executive` | My Work · Creative Calendar · Published · Review Hub (badge) · Notifications | 5 |
| `sm_manager` | Dashboard · My Work · Creative Calendar · Published · Work · Review Hub · Team Workload · Issues and Blockers · Reports · Team Directory | **10** |
| `creative_lead`, `growth_lead` | Dashboard · Creative Calendar · Published · Work · Review Hub · Team Workload · Issues and Blockers · Reports · Team Directory | **9** |
| `creative_head`, `production_head` | the same 9 as the approvers. Review Hub appears through `feedback.view_all` and `review.read_all`; the people pages through `people.view`. | **9** |
| `admin` | the 9 above · Access Requests (badge) · Live Status · Access & Approvals | **12** |
| `viewer` | Dashboard · Creative Calendar · Published · Work · Reports. No Review Hub, since it has no `feedback.view_all` or `review.read_all`. No Workload, Issues or Team, since it has no `people.view`. | 5 |

Today, four role groups are above the brief's limit of 8. The proposed menus are in [component-guidelines.md §Navigation](component-guidelines.md#navigation).

The admin's three extra items depend on `user.approve`, `user.manage` and `settings.access.manage`. In `SYSTEM_ROLES`, only `admin` has these (it has all permissions). **VERIFY:** whether a custom role, if the Access & Approvals page can create one, could hold them.

## What each role can approve, edit and view

From the `SYSTEM_ROLES` permissions in shared:

| Role | Approves / decides | Creates / edits | Views |
|---|---|---|---|
| `admin` | Everything: reviews, plans, edit, delete, move and pause requests, access requests (`user.approve`) | Everything, including people, roles and settings | Everything |
| `creative_head`, `production_head` | **Nothing** | **Nothing** (read-only). They can download a person's profile report (`team.profile.report`). | Calendar, all work, all feedback and review text, assignments, people, team analytics, reports, chat (read only: `chat.read`, no `chat.use`), team profiles |
| `creative_lead`, `growth_lead` | Step reviews (`review.decide`), calendar plans (`calendar.approve`), revision type (`revision.classify`), assignment override | Assign people (`people.assign`), operational fields (job role, capacity, preferences: `people.manage_operational`), give feedback, chat groups and moderation, share assets | Everything except admin pages |
| `sm_manager` | Does not approve reviews. Resolves any blocker (`blocker.resolve.any`). Its own plans go to approvers. | Plans the calendar (`calendar.plan`), creates work (`work.create`), manages steps (`work.manage_steps`), posts and edits live links (`publish.post`, `publish.edit_live_link`), its own steps, chat groups | Calendar, all work, review text, people, team analytics, reports, team profiles |
| `executive` | Nothing | Its own steps only (`work.update.own`). It can request work (`work.request`) and reply to feedback (`feedback.respond`). | **Its own work only.** No team directory, no workload, no other people's data. |
| `viewer` | Nothing | Nothing | Calendar, all work (`work.view_all`), team analytics, reports. No chat, review text, people pages or Settings (shared, viewer comment). |

### Dashboard by role

There is one `/dashboard` page (dash). Its content changes with `attentionScope` (dash-api):

| Flag | Who has it | What it adds |
|---|---|---|
| `decisions` | admin, approvers, read-only roles | Reviews waiting, plan approvals, edit, delete, move and pause requests |
| `operations` | admin, `sm_manager`, read-only roles | Steps with no owner, overdue steps, posts due |
| `ownRequests` | admin, `sm_manager` | "Sent back to you": the planner's own requests that came back with changes |
| `accessRequests` | admin | Pending access requests |
| `readOnly` | `creative_head`, `production_head`, `viewer` | Every item shows **without an action button** (dash l.387) |

On the page itself, **New plan** shows only for `sm_manager` (`canPlan` = `calendar.plan && !isSuperuser`). The "N people at their step limit" link needs `people.view`, so the viewer does not get it. The 5 Right now tiles, the In progress board, Coming up and Just completed are the same for every role.

The executive never sees `/dashboard`: it is sent to `/my-work` (dash l.627).

**VERIFY:** whether the viewer's attention list includes the `decisions` items. The flag says yes, and the viewer lacks `feedback.view_all`, but the API may still filter review text. The mockup shows the item titles without any review text.

## Read-only status and contact redaction

A role sees contact details when `seesContactDetails = dataScope === 'all' && contactDetails !== false` (shared l.5239; redact).

| Role | Read-only | Contact details of other people |
|---|---|---|
| `admin` | no | shown |
| `creative_head` | **yes** | **shown** (data scope all; `contactDetails` not false) |
| `production_head` | **yes** | **shown** |
| `creative_lead`, `growth_lead` | no | shown |
| `sm_manager` | no | shown |
| `executive` | no | **removed**: only its own email, phone and WhatsApp remain in API responses |
| `viewer` | **yes** | **removed** (`contactDetails: false`) |

Separately, profile KPI and report endpoints and the PDF and CSV downloads carry no contact details for anyone (Phase 8 rule). **VERIFY** this against the current code before Phase B mocks a profile download.

**How the brief's rules map to the code:**
- **No action buttons:** applies to `creative_head`, `production_head` and `viewer`.
- **Contacts redacted:** applies only to `viewer` and `executive`. The two read-only heads see contacts, because the code shows them. The mockups follow the code. To hide them from the heads as well, the code would need to change; that is a decision for the user, not part of this proposal.

## Role badge colours (css)

All pass WCAG AA as text on their own background; ratios are in [color-palette.md](color-palette.md).

| Role | Background | Text |
|---|---|---|
| admin | `#E6E2F2` | `#46376F` |
| creative_head (Marketing Head) | `#E1E5EC` | `#2B3240` |
| production_head | `#E3E7EE` | `#33405A` |
| creative_lead (Creative Manager) | `#F2E3D6` | `#76401C` |
| growth_lead (Marketing Growth Manager) | `#F3E6CF` | `#6A4710` |
| sm_manager | `#DCE6F6` | `#23457C` |
| executive | `#DBEEE2` | `#1E5A3C` |
| viewer | `#E8E8E4` | `#45453D` |

The badge **label** is always the display title, never the key. Today, chat shows raw keys (`ChatPage.tsx:1201`, `GroupModal.tsx:276`), which the audit lists as a bug.
