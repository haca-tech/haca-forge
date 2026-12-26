# Team-Space redesign: summary

This is the result of the UI redesign proposal (Phases A, B and C) on the `ui-redesign` branch. It is a design proposal only:
- No app code, API, database or asset changed.
- Every mockup is a standalone HTML page with a desktop (1440 × 900) and a phone (390 × 844) screenshot.
- [review.html](../review.html) shows each new page beside the audit's capture of the old one.

The audit it answers is `docs/UI_UX_AUDIT_REPORT.md` on `develop`. Section numbers below (§) refer to it.

**At a glance**
- **Direction:** Flat SaaS for the whole app. Light glass only on the sign-in and password pages.
- **Scope:** 5 dashboards (Phase A) and 52 pages and states (Phase B, 4 batches), for the 8 roles in the code ([roles.md](../design-system/roles.md)).
- **Content:** every feature is kept and none is invented. Anything the code could not confirm is marked VERIFY in the gallery captions.
- **Found while drawing:** 20 bugs and gaps (section 11), each with file and line. The decided ones form their own fix phase in the plan (section 10).

## 1. Summary of the redesign

The audit found an app that works and is accessible on phones, but looks "decorated" and is dense and long (§1, §2). The redesign keeps the information architecture and every feature, and changes six things:

1. **One flat visual system.**
   - White cards on a light grey canvas, with 1 px borders instead of blur and shadow.
   - One accent (`#2F5BEA`), used for function only. Ink black is the brand colour.
   - Three radii, one font family, nothing under 12 px, and inputs at 3:1 contrast. See [tokens.css](../design-system/tokens.css), [color-palette.md](../design-system/color-palette.md) and [typography.md](../design-system/typography.md).
2. **Labelled navigation, at most 8 items per role.**
   - A 240 px labelled sidebar on desktop; a bottom bar plus "More" on phones.
   - Pages that were separate menu items become tabs: Team = Directory + Workload, Work gains Issues & Blockers, Admin = Access requests + Access and approvals + Live status.
   - Every old URL keeps working and redirects to its tab.
3. **Ranked actions.** One primary button per screen. Row actions are quiet ghost buttons. Destructive admin actions sit in a separate, marked danger area with their confirm text from the code.
4. **Bounded lists.** One paging pattern everywhere: 25 rows, "Load more", and the total shown. Calendars and the tracker start from today.
5. **Fair by design.**
   - No leaderboards, rankings or speed comparisons; workload is sorted by name.
   - A rating average shows only after 3 ratings ("Collecting baseline").
   - Workers see their own due date and their own time since Start, never a shared countdown.
   - No presence dots: "Active now" is written as text.
6. **One set of states.** Skeleton loading the size of the final content, error with Try again, empty states that point to the next useful place, and a plain no-access page.

## 2. Main improvements against the audit

| Audit finding | § | What the redesign does | Where to see it |
|---|---|---|---|
| Too many visual systems: blur, five radius scales, two fonts, 937 text sizes | §1.1, §4.1, §13 | Flat tokens: 3 radii, 2 shadows, one family, a 7-step type scale | Phase A dashboards; `design-system/` |
| Tiny text on desktop (574 uses of 9–11 px) | §1.2, §4.2, §9 | 12 px minimum, 14 px body on desktop, 16 px on phones; checked on every mockup (0 text under 12 px) | All pages |
| Very long pages: Calendar 160,648 px and Tracker 250,939 px on a phone | §1.3, §5 M1, §12.3–12.4 | Phone agenda from today; tracker paged at 25; Load more everywhere | Batch 1: calendar month, tracker |
| Dashboard layout shift (CLS 0.64) | §1.4, §6 | Fixed-height tiles and skeletons; attention list capped with "See all" | Phase A; loading state |
| Actions not ranked (four or five equal buttons; Edit beside Suspend) | §1.5, §10, §12.14 | One primary button; quiet row actions; admin danger area | My Work, profile (admin), Admin access |
| Icon-only rail; two active items on `/settings/access` | §1.6, §7 | Labelled sidebar, at most 8 items, one active item; Admin as one item with tabs | Every shell page; Batch 4 Admin |
| Visible defects: chip wraps, raw role keys, US dates, Issues 0 vs Dashboard 9 | §1.7 | Chips never wrap; role display titles; one date format; blocker counts explained, with the fix decided (section 11, item 2) | Workload, chat, Issues |
| Filters fill the phone's first screen | §5 M2 | Two filters per row on phones, chip rows that scroll, the main list first | Team, Work, Reports |
| My Work's main task buried at about 2,300 px | §5 M3, §12.2 | Right now plus a single list; steps start within the first screen | Phase A My Work |
| Full-width black button on every row | §5 M4 | Quiet row actions; one primary per screen | Dashboard, Review Hub |
| Tabs cut off with no scroll hint | §5 M6 | Underline tabs that scroll, with the active tab in view | Calendar, profile, settings |
| Indigo chat button | §5 M9 | Ink only; no indigo or purple anywhere | Header |
| Profile: eight equal pills | §12.14 | Header actions plus a separate "Account controls" area | Batch 3 admin profile |
| Workload chip wraps "Availabl/e" | §12.12 | Fixed chip, real counts against the limit, sorted by name | Batch 3 Workload |
| Review Hub: table and queue | §12.9 | Oldest first with age, quiet actions, queue position in the studio | Batch 2 |
| Issues data trust | §12.15 | Counts that match, and the cause found and decided (section 11, item 2) | Batch 1 Issues |
| Writing Studio and workspaces | §12.11 | Own due date and own elapsed time only; earlier outputs read-only; Malayalam in Manjari | Batch 2 workspaces |

## 3. Old against new, per page

"Old" is the audit capture in `ui-redesign/old/`; "New" is the mockup in `mockups/desktop` and `mockups/mobile`. Compare them side by side in [review.html](../review.html).

| Page | Role drawn | What changes |
|---|---|---|
| Dashboard (4 variants) | Creative Manager, SM Manager, Admin, Marketing Head | 5 KPI tiles in one row; "Needs attention" capped with See all; "In progress" board by step; read-only note for the heads instead of action buttons |
| My Work | Executive | Right now, then one list; own due date and own time since Start; one primary per row |
| Calendar · Month and Plans | SM Manager | Flat month grid; phone agenda from today; Plans as a table with approval status |
| Calendar · Tracker | Creative Manager | Paged 25 from today; step chips with owner; no export invented |
| Plan grid, review list and row form | SM Manager, Creative Manager | Problems marked in the cell; one primary per state; row form as a modal with errors |
| Work items and Work detail | Creative Manager | Table plus phone cards; detail with the steps compact and the facts first |
| Issues & Blockers | SM Manager | A Work tab (`/issues` → `/work?tab=issues`); counts that match the dashboard |
| Review Hub | Creative Manager | Code's tabs and order; Load more; one primary |
| Review Studio (video, image, script, shoot) | Creative Manager | Version tabs, pins on the work, upstream outputs, sticky decision bar; Approve needs 1–5 stars; Revision needs one of 7 causes and a comment; per-clip decisions |
| Workspaces: Writing, Design, Shoot, Edit, Post | Executive, SM Manager | A4 canvas in Manjari; per-clip upload; 9:16 and 90 s checks; checklists; live link to mark posted |
| Team · Directory and Workload | Admin, Creative Manager | One Team item with two tabs (`/workload` → `/team?tab=workload`); table; step counts unclamped |
| Worker profile (6 tabs) and admin view | Creative Manager, Admin | Report tab with the coaching note; "Collecting baseline"; Changes Log for 3 roles; admin danger area |
| My profile, Edit profile, avatar crop | Executive | Transparency notice; email locked with the reason; bio counter 500; crop with zoom and remove |
| Settings (3 tabs) | Executive | Side tabs; mandatory security alerts shown as locked rows; corrected password rule |
| Chat (list, thread, read-only) | SM Manager, Marketing Head | List and thread as two phone screens; role titles; shared-media card; read-only note fixed |
| Notifications and the empty state | Executive | Grouped by day; unread in words as well as colour; Load more |
| Reports and the error state | Creative Manager | Aggregates by cause and calendar; works list paged; no per-person totals |
| Published | SM Manager | Grid of what went live; Load more |
| Admin: Access requests, Access and approvals, Live status | Admin | One item, three tabs (old URLs redirect); reject and access changes in danger areas; Live status as text, no dots |
| Sign-in, forgot, set and reset password | Public | Light glass shell for all four; the code's real messages |
| Loading, error, empty and no-access states | Several | One consistent set, shown on Review Hub, Reports, Notifications and Team |

## 4. Colour palette

Full table with contrast ratios: [color-palette.md](../design-system/color-palette.md).

- **Ink is the brand.** The Tile H mark is black on white. Primary buttons, the active menu item and headings use `#111318`.
- **One accent for function.** `#2F5BEA` is used for links, focus rings, selected tabs and selected filters. It is never a large fill or a primary button.
- **Status and role colours stay as the code has them.** The one change is darker text where a chip fell short of AA. Overdue is red text with a clock icon, never colour alone.
- **Neutrals that pass AA on the canvas.** Muted text is 5.58:1. Input outlines are `#8A93A3` at 3.10:1, where the old ones were about 1.5:1 (WCAG 1.4.11).
- **Removed:** blur and translucent panels in the app (kept only on the auth pages), indigo, purple, and green presence dots.

## 5. Desktop improvements

- **Navigation.**
  - A labelled 240 px sidebar with the role's 8 items or fewer, and a count badge on Review Hub.
  - A topbar with search, Chat and Notifications.
  - Review and workspace pages collapse it to a 72 px rail for room.
- **Hierarchy.**
  - A page head with a single primary action.
  - Underline page tabs.
  - Filters in one row above the content.
  - Tables with a sticky header, 48 px rows and quiet row actions.
- **Density without small text.** 14 px body text, and tables in place of card grids where people compare rows (Team, Work, Reports, Admin).
- **Review and workspaces.**
  - A two-column layout: the work, then a side panel with tabs.
  - A sticky decision bar.
  - Keyboard shortcuts shown (A, R, C).
- **Modals** stay one size, with a fixed header and footer and errors at the top of the body (Approve, Revision, Plan row, Edit profile, Reject, Edit access).

## 6. Phone improvements

- **Bottom bar** with 4 role items plus More. Every target is at least 44 px, and inputs are 16 px so iOS does not zoom.
- **Lists become cards**, and every list is bounded (25 + Load more). The calendar agenda starts today.
- **Main task first.** My Work's steps, the Review Hub queue and the Notifications list appear before secondary panels.
- **Two-screen patterns:**
  - Chat list → thread.
  - Review Hub → Review Studio, with the decision bar fixed at the bottom.
  - Team list → profile.
- **Desktop-only tools are named in the mockups** rather than squeezed in: Writing Studio fonts, zoom, table insert, Find and replace and PDF export. Shoot is phone-first, with "Record clip" on top.
- **Sheets:** modals open as bottom sheets with full-width buttons.

## 7. Components to modify or create

| Component | Status | Today (file) | Change |
|---|---|---|---|
| Tokens and type scale | Modify | `apps/web/tailwind.config.js`, `apps/web/src/index.css` | Add the `design-system/tokens.css` values; one font family; type scale; remove `backdrop-filter` outside auth |
| Card and panel | Modify | `.glass-card` and `.glass-panel` in `index.css:102-160` | Keep the class names, make them flat: white, 1 px border, no blur |
| Button | Modify | `.ui-btn`, `.ui-btn-primary` in `index.css:186+` | Four variants: primary (ink), secondary, ghost, danger; one primary per screen |
| Input, select, textarea | Modify | `.ui-input`, `.ui-select` | 3:1 outline, 44 px on touch, error and help text slots |
| Tabs | Modify | `.ui-tabs`, `.ui-tab` | Underline style at page level; scroll with the active tab in view |
| Status, role and band chips | Modify | `.status-chip`, `.role-badge`, `.band-chip`; `apps/web/src/lib/statusTone.ts`, `lib/workload.tsx` | No wrapping, AA text, the label always printed |
| Sidebar, bottom bar, header | Modify | `apps/web/src/components/Layout.tsx`, `UserMenuDropdown.tsx`, `HeaderChatAvatars.tsx` | Labelled sidebar; the menus in `component-guidelines.md`; one active item; ink, not indigo |
| PageHeader | Create | (each page builds its own) | Title, subtitle, one primary, secondary actions |
| StatTile | Create | Dashboard and report cards | Fixed height, label, value, sub-line |
| ListRow and table pattern | Create | Card lists across pages | Desktop table, phone card, quiet row actions |
| Pager ("Load more") | Create | Numbered paging in Review Hub, Notifications, Reports, Published | 25 + Load more, total shown, focus on the first new row |
| EmptyState, ErrorState, Skeleton | Create | `components/DataLoader.tsx`, `MatrixLoader.tsx`, per-page error boxes | The Batch 4 states |
| NoAccess | Modify | `components/RoleBoundary.tsx`, `pages/UnauthorizedPage.tsx` | "You don't have access to this page. If you think you should, ask an admin." and Go to Home; no error codes (section 11, item 19) |
| DangerZone | Create | `pages/team/AdminAccountActions.tsx`, `WorkerProfilePage.tsx:746-800` | Separate area for account controls and access removal |
| DecisionBar | Modify | `pages/feedback/…/DecisionBar.tsx` | Sticky; fixed on phones; modals with the error states drawn |
| AuthShell | Modify | `components/auth/AuthShell.tsx`; `pages/LoginPage.tsx`, `SetPasswordPage.tsx` | Light glass for every auth page, Set password included |
| Avatar | Modify | `components/Avatar.tsx` | Sizes sm, md, lg; no presence dot |
| Chat rows and media card | Modify | `pages/chat/ChatPage.tsx`, `MediaCardPlayer.tsx` | Role titles; two-screen phone layout; read-only bar |
| Notification item | Modify | `pages/NotificationsPage.tsx`, `components/NotificationCenter.tsx` | Day groups; unread in words |
| Switch | Create | Checkbox toggles in `pages/SettingsPage.tsx` | 44 px switch, plus a locked "Always on" state |

## 8. Pages needing major redesign

These need structural change, not just the token pass:
- **Dashboard** (all variants): tiles, a capped attention list, the step board (§6, §12.1).
- **My Work**: Right now plus a single list (§12.2).
- **Calendar on phones and the Tracker tab**: agenda from today, paging (§12.3, §12.4).
- **Team**: Directory and Workload merged into one item with tabs (§12.12, §12.13).
- **Worker profile**: actions split, danger area, Report and Ratings rules (§12.14).
- **Admin**: three pages become one item with tabs (§12.18–12.20).
- **Review Hub**: table, order and paging (§12.9).

## 9. Pages needing minor changes

These need the token pass plus small fixes:
- Plan grid (§12.5)
- Work items (§12.6)
- Work detail (§12.7, phone order)
- Published (§12.8)
- Review Studio (§12.10)
- The five workspaces (§12.11)
- Issues & Blockers (§12.15, once the fixes are in)
- Reports (§12.16)
- Report print views (§12.17)
- Settings (§12.21)
- Chat (§12.22)
- Notifications (§12.23)
- Sign-in and password pages (§12.24)
- Unauthorized (§12.25)

## 10. Implementation plan

Sizes: **S** up to 2 days, **M** up to a week, **L** more than a week, for one developer. The phases follow the audit's roadmap (§14). The bug fixes from section 11 form their own phase, **F**, because they change behaviour rather than looks.

| Phase | Audit | Contents | Size | Done when |
|---|---|---|---|---|
| **F. Bug and gap fixes** | — | The decided items and the bugs in section 11:<br>• Blocked: reject on create; one transaction with its record (2)<br>• Changes Log API limited to 3 roles (8)<br>• Bio limit 500 (7)<br>• Remove the unused % workload constants (6)<br>• Chat role titles and read-only gating (13, 14)<br>• Notifications error state (15)<br>• Settings password label (16)<br>• Calendar Plans and Tracker tabs hidden for any role without the matching permission; Executives keep the Month view (1)<br>• Stale "load" sort comment (9)<br>Each with a test. | M | Each item has a passing test; the dashboard and Issues counts agree on the demo data |
| **UX-0 Quick fixes** | §14 UX-0 | Single active nav item, chip wraps, one date formatter, ink chat button, skeleton heights | S | As in §14 |
| **UX-1 Long lists** | §14 UX-1 | The paging pattern (25 + Load more) on every list; agenda and Tracker from today; Review Hub 20 → 25 (5, 17) | M | Phone Calendar under 6,000 px; Tracker under 5,000 px; first item today or later |
| **UX-2 Tokens and type** | §14 UX-2 | `tokens.css` into Tailwind and `index.css`; flat `glass-*`; one family; 12 px minimum; input outlines 3:1 | M–L | No text under 12 px; no blur outside auth; status chips AA |
| **UX-3 Components** | §14 UX-3 | PageHeader, StatTile, ListRow, Pager, Empty / Error / Skeleton, button variants, underline tabs, DangerZone, Switch, NoAccess (the decided text, item 19) | L | Every shell page uses them; one primary per section |
| **UX-3b Navigation** | §7 | Labelled sidebar and menus (≤ 8); Team, Work and Admin tabs with redirects for every old URL | M | Every old route lands on the right tab (route tests) |
| **UX-4 Dashboard and My Work** | §14 UX-4 | The Phase A designs | M–L | As in §14 |
| **UX-5 Page passes** | §14 UX-5 | Review Hub, Team, profile (danger area, Report, baseline), Reports, Published, Notifications, Settings, Chat, Admin tabs and Live status as text, the auth shell | L | Per-page items in §12 and section 3 checked off |
| **UX-6 Workspaces** | §14 UX-6 | Writing, Shoot, Edit, Design, Post: tokens, timing shown as own due date and own elapsed only, phone layouts | M | No blur or indigo; nothing under 12 px; reduced motion respected |
| **D. Docs refresh** | — | Section 11, item 12: roles, workload model, tab names, OTP, caption, Settings tabs | S | Docs match the code |

**Where each section 11 item goes:**

| Items | Phase |
|---|---|
| 1, 2, 6, 7, 8, 9, 13, 14, 15, 16 | F |
| 5, 17 | UX-1 |
| 19 | UX-3 (NoAccess) |
| 11, 18, 20 | UX-5 |
| 12 | D |
| 4 and 10 | No change |
| 3 | Deferred feature, after the redesign (section 12) |

**Suggested order:**
1. **F and UX-0 first.** They are small, independent and remove visible defects and data mistrust.
2. **Then UX-2, then UX-3**, so later passes reuse the new pieces.
3. **Then UX-1 and UX-3b.**
4. **Then UX-4, UX-5 and UX-6.**
5. **D last.**

**Decided after the review:**
- Item 1: the Calendar tabs follow the permissions; it is fixed in phase F.
- Item 3: caption and hashtags are deferred (section 12).
- Item 19: one no-access text.

Still worth checking while building: the server already enforces approve-shoot gating; the UI should match it (item 4).

## 11. Bugs and gaps found during the redesign

This list was found while drawing the mockups. It is a report only: no code was changed. Items marked **decided** are fixed after the redesign, in the fix phase of the implementation plan. File references are relative to the repository root. **Status** is one of: *Bug* (the code contradicts itself or the spec), *Gap* (a feature the brief or docs describe that the code does not have), *Change* (a redesign decision that changes behaviour), *Checked* (a question answered from the code, with nothing wrong), *Decision pending*.

| # | Found in | Item | Status |
|---|---|---|---|
| 1 | Batch 1 | Executive sees Calendar Plans and Tracker tabs that the server refuses | Bug, decided: hide by permission |
| 2 | Batch 1 | Steps Blocked without a Blocker record (one API path, one failure path) | Bug, decided |
| 3 | Batch 2 | Caption and hashtag field and counters | Deferred feature (section 12) |
| 4 | Batch 2 | "Approve shoot" before every clip is approved | Checked: not possible; no bug |
| 5 | Batch 1 | Review Hub page size 20 → 25 | Change |
| 6 | Batch 3 | Workload bands: percentages in the brief, step counts in the code | Decided: keep step counts |
| 7 | Batch 3 | Edit Profile bio counter says 500, the server allows 200 | Bug, decided: server to 500 |
| 8 | Batch 3 | Changes Log: the tab and the API allow different roles | Bug, decided: API to match the tab |
| 9 | Batch 3 | Team Directory sort by load: in the brief, refused by the server | Checked: mockup follows the code |
| 10 | Batch 3 | Phone verification code (OTP) is built but switched off | Decided: stays off, not drawn |
| 11 | Batch 3 | Profile "Performance" tab is now "Report" | Decided: "Report" everywhere |
| 12 | Batch 3 | Docs out of date against the code | Docs refresh, decided |
| 13 | Batch 4 | Chat shows raw role keys such as "growth_lead" | Bug |
| 14 | Batch 4 | Chat read-only note names Executives but is shown to Marketing Head and Production Head | Bug |
| 15 | Batch 4 | Notifications: a failed load shows as "all caught up"; search covers one page only | Bug, gap |
| 16 | Batch 4 | Settings password checklist says "one letter"; the rule is one uppercase letter | Bug |
| 17 | Batch 4 | Paging differs per list (20, 50, numbered pages) | Change |
| 18 | Batch 4 | Live Status and chat presence use coloured dots | Change |
| 19 | Batch 4 | No-access pages say "Page Not Found" | Decided: one plain message |
| 20 | Batch 4 | Set password does not use the sign-in shell | Change |

### 1. Executive sees Calendar tabs the server refuses (bug)

- The Calendar menu item and `/calendar` are open to the Executive (`apps/web/src/components/Layout.tsx:534`, `apps/web/src/App.tsx:212-221`).
- The Month tab works and shows only their own items (`apps/api/src/modules/workItems/service.js:936-941`).
- The Plans tab gets 403 (`apps/api/src/modules/calendar/plan.service.js:259-264`). The Tracker tab gets 403 (`apps/api/src/modules/calendar/contentPiece.routes.js:10-14`, shown at `apps/web/src/pages/calendar/TrackerTab.tsx:107`).
- **Fix:** hide the Plans and Tracker tabs by permission (`calendar.view`), the same rule the server uses. The redesign shows the Executive the Month view only.

**Decided (phase F):**
- Hide the Plans and Tracker tabs for any role without the matching permission.
- Executives keep the Month view.

### 2. Steps Blocked or Paused without a Blocker record (checked)

The dashboard tile "Blocked or paused" counts steps (`packages/shared/src/reports.ts:1170-1179`, `:1251`). The Issues page counts Blocker records with status Active (`apps/api/src/modules/blockers/service.js:303-336`). Every path that sets a step to Blocked:

| Path | Creates a Blocker record? |
|---|---|
| Status change to Blocked (My Work, Work Detail: `apps/web/src/pages/work/MyWorkPage.tsx:237`, `WorkDetailPage.tsx:465`) through `apps/api/src/modules/workItems/transition.service.js:272-298` | **Yes**: `recordBlocker` at `transition.service.js:564-570` ("Blocking always leaves a blocker record"). |
| Report blocker on the Issues page: `apps/api/src/modules/blockers/service.js:78-95` | **Yes**: the record is created first (`:78-83`), then the step is set to Blocked (`:91`). |
| Create a work item with `status: "Blocked"`: `POST /api/work-items` (`apps/api/src/modules/workItems/routes.js:35-40`), where the schema accepts any status (`packages/shared/src/index.ts:1652`) and the service saves it as given (`apps/api/src/modules/workItems/service.js:67`, `:72-73`) | **No.** The step is Blocked with no record and no blocked interval. Needs `work.create` (SM Manager, Admin). No screen sends this today (no web call found), so it is reachable only by a direct API call. |
| Failure between the two writes in a status change: the step is saved at `transition.service.js:536`, the record is created afterwards at `:564-570`, with no transaction | **No**, if creating the record fails. The step stays Blocked without a record. A narrow window, but real. |
| Steps blocked before Blocker records existed | **No.** The code expects these: `apps/api/src/modules/workItems/timeLabels.js:65-68` falls back to the open blocked interval. |
| Paused steps (pause requests, and later steps paused when an earlier one is reopened: `apps/api/src/modules/workItems/pause.service.js`, `pauseLaterSteps` at `transition.service.js:576`) | **Never, by design.** A pause is not a blocker. This is why the dashboard tile, which says "or paused", is always at least as high as the Issues count. |

**Recommendation (report only):**
- Refuse `status: "Blocked"` on create, or route it through `recordBlocker`.
- Write the step and its record together.
- Label the dashboard tile with both numbers, for example "Blocked 3 · Paused 6", so it never seems to disagree with Issues.

The 9 vs 0 seen in the demo came from seed data that set steps to Blocked directly.

**Decided (bug fix, after the redesign):** reject `status: "Blocked"` on work-item create (blocking only through the status change or Report blocker), and write the status change and the Blocker record in one transaction.

### 3. Caption and hashtag field and counters (deferred feature)

- The brief and the docs describe a caption with hashtags and counters, and a copy action for posting. The code has neither.
- The Writing Studio has no caption field or counter.
- The Post workspace has no caption field and no copy action (`apps/web/src/pages/work/workspaces/PostWorkspace.tsx`). The only mention is that captions are written on the Post step (`apps/web/src/pages/work/workspaces/MediaWorkspacePage.tsx:242`).
- The Batch 2 mockups do not draw them; they are marked VERIFY.
- **Decided:** a separate feature, deferred until after the redesign. The proposed design is in section 12.

### 4. "Approve shoot" before every clip is approved (checked: not possible)

A Shoot step with clips cannot be approved until every current clip is approved:
- The shared decision check refuses with "Every clip must be approved before this Shoot step can be approved." (`apps/api/src/modules/submissions/reviewDecision.js:170-174`).
- It counts every clip that has not been replaced (`reviewDecision.js:131-140`).
- Every approve path calls that check: `apps/api/src/modules/submissions/service.js:811`, `apps/api/src/modules/media/service.js:1004`, and the clip-review finish at `media/service.js:931-941` ("All clips must be reviewed before completing step review").
- The plain status endpoint cannot approve a review step at all (`apps/api/src/modules/workItems/transition.service.js:179-192`, `USE_REVIEW_FLOW`). Plan-made Shoot steps always require review (`apps/api/src/modules/calendar/plan.service.js:1365`, `packages/shared/src/index.ts:1861`).

One intended exception: a Shoot sent as a link instead of clips is reviewed like any other step (`reviewDecision.js:118-124`). **No bug.** The Review Studio mockup can grey out "Approve shoot" until every clip is approved, with the reason shown.

### 5. Review Hub page size 20 → 25 (change)

The Review Hub pages at 20 today. The redesign uses the one paging pattern for every list: 25 rows, then "Load more", with the total shown (`design-system/component-guidelines.md`, "Paging: one pattern").

### 6. Workload bands: percentages in the brief, step counts in the code (decision pending)

- **The brief:** Healthy < 65 %, High 65–85 %, Overloaded > 85 %, unclamped.
- **The live code** deliberately has no percentages ("No hours, capacity or percentages": `apps/api/src/modules/workload/routes.js:6-7`). It counts steps due in the next 7 days, overdue included, against each person's limit (default 4). Bands are Available (2 or fewer), Busy (up to the limit) and Over (above the limit) (`packages/shared/src/index.ts:4765-4806`).
- The percentage bands survive only as an unused constant (`packages/shared/src/index.ts:706-717`), still sent by reference data (`apps/api/src/modules/referenceData/service.js:42`). No screen uses them.
- **The mockup follows the code:**
  - Real counts against the limit, unclamped: "6 due this week · limit 4" shows as Over, never capped at 4.
  - Sorted by name, with no ranking.
  - The brief's three bands are mapped onto the code's three.
- **Decision pending:** keep step counts, or return to percentages. A percentage would need an hours or capacity model the code removed.
- **Housekeeping:** remove the unused constant either way.

**Decided:** keep step counts (Available / Busy / Over). The unused percentage constant (`WORKLOAD_BANDS`, `getWorkloadBand`, `CAPACITY_BANDS`) and its reference-data entry are removed from the code, the proposal and the docs. The mockups already use step counts.

### 7. Edit Profile bio counter says 500, the server allows 200 (bug)

- The modal shows "n / 500 characters" and allows 500 (`apps/web/src/pages/team/WorkerProfilePage.tsx:1737-1741`).
- Saving your own profile goes to `PATCH /api/me/profile`, validated by `profileUpdateSchema`: "About must not exceed 200 characters" (`packages/shared/src/index.ts:1462`). The service also cuts at 200 (`apps/api/src/modules/profile/service.js:406`).
- A bio of 201–500 characters therefore fails on save.
- **First proposal:** lower the counter to 200 (the Batch 3 mockup first showed "/ 200"). Superseded by the decision below; the mockup now shows "/ 500".

**Decided (bug fix):** raise the server limit to 500, in `profileUpdateSchema` (`packages/shared/src/index.ts:1462`) and in the service cut (`apps/api/src/modules/profile/service.js:406`), to match the screen and the spec. Also align the second editor in `apps/web/src/components/ProfileView.tsx:317, 660`, which still uses 200. The mockup counter shows 500.

### 8. Changes Log: tab and API disagree (gap, decision pending)

- **The tab** shows only to Admin, Creative Manager and Marketing Growth Manager, on an Executive's profile (`apps/web/src/pages/team/WorkerProfilePage.tsx:303-305`, `:1238`).
- **The API** allows anyone with `team.profile.view` (`apps/api/src/modules/team/routes.js:45`), which adds Marketing Head, Production Head and SM Manager.
- **The mockup follows the tab.**
- **Decision pending:** narrow the API to match, or show the tab to the read-only leads.

**Decided (bug fix, least privilege):** `GET /api/team/:id/changes` allows only Admin, Creative Manager and Marketing Growth Manager, the same as the tab.

### 9. Team Directory sort by load (checked)

- The brief allows sorting by load. The server refuses it on purpose: "Never by load (workload is not a ranking)" (`apps/api/src/modules/team/service.js:181-183`).
- The screen offers Name A–Z, Name Z–A, Department and Job role (`apps/web/src/pages/team/TeamDirectoryPage.tsx:299-302`). A code comment there still lists "load" (`:64`); it is out of date.
- The mockup offers the four the code supports. Filtering by band stays.

### 10. Phone verification code (checked)

- A 6-digit code flow exists in Edit Profile but is switched off: `PHONE_VERIFICATION_REQUIRED = false` (`packages/shared/src/index.ts:1433`, used at `WorkerProfilePage.tsx:156-157`).
- With it off, the phone field saves without a code, so the mockup draws no code step.
- If it is ever switched on, the code is sent to the registered email, not by SMS (`WorkerProfilePage.tsx:1636`).

**Decided:** the code step stays off and is not drawn.

### 11. Profile "Performance" tab is now "Report" (checked)

- Release R4 replaced Performance with Report: the same report as /reports, fixed to the person, plus their quality block (`apps/web/src/pages/team/WorkerProfilePage.tsx:79-81`, `apps/web/src/pages/team/ProfileReportTab.tsx`).
- The six tabs on an Executive's profile are Overview, Work, Report, Ratings, Activity and Changes Log. The mockups use these names.

**Decided:** "Report" everywhere, in the screens and the docs.

### 12. Docs out of date against the code (docs refresh, decided)

To fix in one docs refresh after the redesign. The docs (the brief, `docs/`, older design notes) still describe:
- **Roles:** 5 roles; the code has 8 since Phase 12b (`packages/shared/src/index.ts` `SYSTEM_ROLES`).
- **Workload:** a percentage capacity model; the code counts steps against a limit (item 6).
- **Tab names:** "Performance" on the profile, now "Report" (item 11).
- **OTP:** phone verification is switched off (item 10).
- **Caption and hashtags:** described, not built (item 3).
- **Settings tabs:** four tabs described (security, sessions, notifications, preferences); the code has three, with sessions inside Security and devices (`apps/web/src/pages/SettingsPage.tsx:36-38`).

### 13. Chat shows raw role keys (bug)

- When a person has no job role, the chat falls back to the raw role key: mention suggestions (`apps/web/src/pages/chat/ChatPage.tsx:704`), the member list (`:1201`) and the DM header (`:1431`). So "growth_lead" appears on screen.
- **Fix:** use the role display title (`ROLE_LABELS`), as Live Status already does (`apps/web/src/pages/admin/LiveStatusPage.tsx:288`).

### 14. Chat read-only note names the wrong role (bug)

- The composer is replaced by "Executives have read-only access in team channels." when `access.isReadOnly` (`ChatPage.tsx:229`, `:1572-1575`).
- `isReadOnly` is true for the Marketing Head and Production Head, who hold `chat.read` without `chat.use`. Executives hold `chat.use` and post normally. The Viewer has no chat (`apps/web/src/App.tsx:590`).
- **Fix:** gate the composer on `chat.use`. Write the note for the person reading it: "You can read Team Chat. Sending messages, reactions and pins is not part of your role."

### 15. Notifications: errors look like an empty list (bug), search covers one page (gap)

- **The bug:** the list query catches every error and returns an empty list (`apps/web/src/pages/NotificationsPage.tsx:38`). A failed load therefore shows "You're all caught up". **Fix:** show the error state with Try again.
- **The gap:** search filters only the page already loaded (`:73-77`). Move it to the server, or label it "on this page".

### 16. Settings password checklist (bug)

- The checklist says "At least one letter" (`apps/web/src/pages/SettingsPage.tsx:475`). The check is `hasUppercase` (`:139`), and the server needs an uppercase letter (`packages/shared/src/index.ts:1368`).
- **Fix:** the label "At least one uppercase letter (A–Z)", as on Set password. The Batch 3 mockup was corrected.

### 17. One paging pattern (change)

Today paging differs per list:
- Notifications: 20 per page, numbered (`NotificationsPage.tsx:30`, `:83-100`).
- Reports works: 50 per page, numbered (`apps/web/src/pages/reports/reportKit.tsx:48`).
- Published: numbered pages (`apps/web/src/pages/published/PublishedPage.tsx:552`).
- Review Hub: 20 per page (item 5).

All of them move to 25 + Load more with the total shown.

### 18. Presence dots become text (change)

- Live Status shows coloured state dots (`LiveStatusPage.tsx:193-196`, `:281`).
- The redesign shows "Active now", "Away", "Last seen …" and "Has not signed in yet" as text, with counts.
- Chat has no presence today. The redesign adds none.

### 19. No-access pages (decided)

- A role without access gets "Page Not Found / The requested page is not accessible or does not exist." (`apps/web/src/components/RoleBoundary.tsx`). The team API answers 404 on purpose, to hide that the page exists (`apps/api/src/modules/team/routes.js:10-19`).
- The redesign proposes a plain "not part of your role" page with links to what the person can use.
- **Decided:**
  - Every page a role cannot open shows "You don't have access to this page. If you think you should, ask an admin." and a **Go to Home** button.
  - No error codes or paths are shown.
  - The mockup `state-noaccess-team` shows it.

### 20. Set password does not use the sign-in shell (change)

- `apps/web/src/pages/SetPasswordPage.tsx` draws its own card. Sign-in uses `apps/web/src/components/auth/AuthShell.tsx`.
- The redesign puts Set password, Reset and Expired link in the same light-glass shell. The copy becomes plainer ("Set your password", "Save password and continue").

## 12. Deferred features

These are designed but not part of the redesign. They are built after it, as separate features.

### Caption and hashtags (item 3)

The proposed design:

| Where | What |
|---|---|
| Content / Script step | The caption and hashtags are written here, next to the script. They are reviewed and approved with it, in the same Review Studio decision. |
| Post step | The approved caption is shown read-only, with a **Copy** button for posting. The person posting does not edit it there. |
| Counters | Live character counters against the platform limits: Instagram 2,200 and LinkedIn 3,000. They are shown on the Script step and repeated read-only on Post. |

To be worked out when the feature is built:
- Storage and API.
- Whether hashtags count towards the limit separately.
- What happens to an approved caption when the script is reopened.
