# HACA Team-Space — UI/UX Audit Report

**Date:** 26 Dec 2026 · **Code:** `develop` at `0a15386` (same as production `main` `dfa7689`) · **Type:** analysis only. No application code was changed.

**Readers:** the product owner, and the engineer or AI agent who implements the fixes. Every finding names the file to change, the evidence, and a check that shows it is done.

---

## How this audit was done

- **The real app, not just the code.** A production build was run locally against the real API. The database was a throwaway local copy (`marketing_portal_uxaudit`, dropped afterwards) holding realistic volume: 13 people in every role, 440 deliverables, 1,422 steps, 764 submissions, 2,600 notifications and 5,000 chat messages.
- **Every page, several roles, two widths.** Headless Chrome visited every route as Admin, SM Manager, Creative Lead, Viewer, Writer, Cinematographer, Editor and Designer. Each page was loaded at **1440×900 (desktop)** and **390×844 (phone, touch, 2× pixels)**. That is 94 page loads plus a second pass to confirm the numbers.
- **What was measured on each page:** sideways overflow and the element causing it; touch targets under 44 px; text under 12 px; the font sizes, weights and families in use; text and background colours; corner radii; shadows; blur; gradients; headings; layout shift (CLS); API errors. Screenshots were taken of each page.
- **The code was counted too:** how often the design tokens are used versus one-off values, across `apps/web/src` (tests excluded).

**Not covered by this method:**
- The **demo's seed data has code-like titles** (e.g. "Reel sm 2026-12-31 #10 · Edit") and filler text ("Note 104", "lorem ipsum"). Content wording was therefore **not** judged, only layout, hierarchy and components.
- The **media workspaces** (`/work/:id/writing-studio`, `/shoot`, `/edit`, `/design`, `/post`) showed "This workspace is locked for now — submit with a Google Drive link". Their inner editors were audited from code and the earlier phase docs, not screenshots. That section is marked *code-based*.
- **Live Status** showed "Reconnecting…" in the demo. This is likely a local socket setup issue, so it is not counted as a defect (see VERIFY).

---

## 1. Executive Summary

The app is **functionally rich and in better shape than most internal tools**:
- No page scrolls sideways on a 390 px phone.
- Every control is at least 44 px on touch screens.
- Status colours are a single accessible set.
- Shared controls (`ui-btn`, `ui-input`, `ui-tabs`, `glass-card`) are used widely (3,016 token uses).

The problems are not "it looks broken". They are **consistency drift, density and hierarchy**:

1. **Too many visual systems at once.** Glass panels with blur, near-white cards, pills everywhere, five radius scales (8 → 32 px plus fully round), two font families in the same screen (system font in the header and sidebar, Plus Jakarta Sans in the content), and 937 one-off text sizes. It reads as "decorated" rather than "professional SaaS".
2. **Tiny text on desktop.** 157 uses of 9–10 px and 417 of 11 px. On desktop My Work, 101 text items render at 10 px and 131 at 11 px. Touch screens get bumped up, so the problem is desktop-only.
3. **Very long pages, no paging where it matters:**
   - Calendar on a phone: **160,648 px tall**, the whole agenda at once.
   - Content Flow Tracker tab: **110,277 px** on desktop and **250,939 px** on a phone (all 440 posts).
   - Dashboard: 6,871 px on desktop and 9,299 px on a phone, mostly one "Needs attention" list.
4. **The dashboard jumps when it loads:** CLS **0.64** on desktop. Google's "good" limit is 0.1.
5. **Actions are not ranked.**
   - My Work cards carry four or five equal buttons (Submit link, Mark blocked, Request help, Request pause, →).
   - The profile page shows eight equal pill buttons, routine and destructive ones mixed (Edit profile next to Suspend, Force logout, Regenerate password).
6. **Navigation is icon-only on desktop.** A 72 px rail with 12 unlabeled icons; labels and group names appear only on hover. On `/settings/access`, **two items show as active at once**.
7. **Small but visible defects:**
   - The Workload "Available" chip wraps to "Availabl/e" at 1440 px.
   - The mobile Work Detail "Approved" chip wraps to "Approv/ed".
   - Chat shows raw role keys ("growth_lead", "viewer").
   - Dates mix "26 Dec 2026" with US "12/26/2026, 2:17:33 PM".
   - Issues & Blockers says **0 blockers** while the Dashboard says **9 blocked or paused** in the same data.

**Recommended direction:** keep the information architecture and all features. Move to a **flat, light, neutral system**:
- white surfaces on a very light grey canvas;
- 1 px borders instead of shadows;
- one accent colour for interaction;
- 8 / 12 / 16 px radii;
- one font family;
- a 12 px minimum text size.

Then fix the dashboard hierarchy and paging. Most pages need **minor** changes. Only the Dashboard, My Work and the Calendar's mobile agenda and Tracker tab need **structural** work.

---

## 2. Overall UI/UX Assessment

| Area | Rating | Summary |
|---|---|---|
| Information architecture | Good | Routes map to real jobs (plan → make → review → publish → report). Role-based navigation is correct. |
| Visual consistency | **Weak** | Five radius scales, two font families, 663 raw `slate-*` and 427 raw red/amber/green classes alongside the tokens, page headers styled four different ways. |
| Typography | **Weak** | 937 arbitrary sizes; desktop body text at 10–11 px in lists and chips; headings 24–32 px with no clear scale. |
| Colour | Fair | Ink-black primary and the status palette are good. Too many surface tints (canvas `#DDE2EB`, card `#F3F5F9`, panel at 38% white, shell `#F8F9FF`); avatars use many unrelated hues; the chat button turns indigo. |
| Layout and density | Fair | Desktop is mostly well aligned. Pages use different content widths (≈615 / 700 / 1400 px / full). Cards are tall with a lot of padding for one line of content. |
| Responsiveness | **Good with exceptions** | No sideways overflow; 44 px targets on touch. Exceptions: unbounded mobile agenda and tracker, filters filling the first phone screen, cards stacked with full-width buttons. |
| Feedback states | Fair | Loading (skeletons, `DataLoader`), empty ("All caught up", "No deadlines for today") and error ("Could not load… Try again") states exist on major pages, but are styled differently each time. |
| Accessibility | Good base | Focus rings in content; 44 px touch targets; status chips pass AA; headings mostly present. Gaps: tiny desktop text; muted text on tinted cards; icon-only navigation that depends on hover. |

---

## 3. Complete Page and Route Inventory

Routes from `apps/web/src/App.tsx`. "Shell" means it renders inside `Layout` (header plus sidebar). "Full-screen" means its own chrome.

| Route | Page component | Access | Shell | Notes |
|---|---|---|---|---|
| `/login` | `LoginPage` (in `AuthShell`) | Public | Auth | Sign in, Request access, Forgot / Reset password views |
| `/set-password` | `SetPasswordPage` | Public (token) | Auth | |
| `/unauthorized` | `UnauthorizedPage` | Public | — | Signed out, it redirects to `/login?from=/unauthorized` |
| `/` | `RootRedirect` | Signed in | — | To `/dashboard` or `/my-work` by role |
| `/dashboard` | `DashboardPage` | All but executive | Shell | Executives are redirected to `/my-work` |
| `/my-work` | `MyWorkPage` (+ `MyDaySection`) | Not read-only | Shell | |
| `/calendar` | `CalendarPage` (tabs: Month, Plans & Approval, Content Flow Tracker) | Signed in | Shell | `?tab=plans` / `?tab=tracker` |
| `/calendar/plan-grid` | `PlanGridPage` | `calendar.view` | Shell (focus mode) | Review list / Grid |
| `/published` | `PublishedPage` | Signed in | Shell | Grid / List |
| `/work` | `WorkListPage` | Signed in | Shell | "Work Items" table / cards |
| `/work/:id` | `WorkDetailPage` | Signed in | Shell | Tabs: Details, Links and files, History |
| `/work/:id/writing-studio`, `/write` | `WritingStudioPage` | Step owner | Full-screen | *code-based* |
| `/work/:id/workspace`, `/shoot`, `/edit`, `/design`, `/post` | `MediaWorkspacePage` | Step owner | Full-screen | *code-based* (locked in the demo) |
| `/work/:id/review`, `/feedback/review-studio`, `/feedback/review` | `ReviewStudioPage` | review perms | Full-screen | |
| `/feedback` | `ReviewHubPage` | review perms | Shell | Tabs: Work reviews, Calendar approvals, Pause requests, Flagged, Sent back, History |
| `/workload` | `TeamWorkloadPage` | `people.view` | Shell | |
| `/team` | `TeamDirectoryPage` | `people.view` | Shell | |
| `/team/:id` | `WorkerProfilePage` | Signed in (scoped) | Shell | Tabs: Overview, Work, Report, Ratings, Activity, Changes Log |
| `/team/:id/report` | `ProfileReportPrintPage` | `team.profile.report` | Print | |
| `/issues` | `IssuesBlockersPage` | `people.view` | Shell | |
| `/reports` | `ReportsOverviewPage` | `report.view` | Shell | |
| `/reports/print` | `ReportsPrintPage` | `report.view` | Print | |
| `/admin/live` | `LiveStatusPage` | `user.manage` | Shell | |
| `/admin/access-requests` | `AccessRequestsPage` | `user.approve` | Shell | |
| `/settings/access` | `AccessApprovalsPage` | `settings.access.manage` | Shell | Tabs: People & Roles, Calendar Approvals, History, Role Guide |
| `/profile` | `WorkerProfilePage` (self) | Signed in | Shell | |
| `/settings` | `SettingsPage` | Signed in | Shell | Security & Devices, Notifications, Preferences |
| `/chat`, `/chat/:channelId` | `ChatPage` | `chat.use` / `chat.read` | Shell | |
| `/notifications` | `NotificationsPage` | Signed in | Shell | |
| Redirects | — | — | — | `/dashboard/legacy`, `/feedback/legacy`, `/reports/legacy*`, `/reports/projects/:id`, `/team/:id/report/legacy`, `/team/members/:id/work`, `/todo`, `/people`, `/admin/users`, `/welcome`, `/account`, `/my-account`, `*` → `/` |

**Shared shell components:** `components/Layout.tsx` (header pills, 72 px hover-expand sidebar, mobile drawer); `components/brand/BrandLogo.tsx`; `InstallAppDialog`; notification and account flyouts (`.shell-popover`, `.shell-menu`); global search (Ctrl K); header chat stack.

**Shared building blocks:**
- **Controls:** `ui-btn`, `ui-icon-btn`, `ui-input` / `ui-select` / `ui-textarea`, `ui-tabs` / `ui-tab`, `ui-table`.
- **Status and categories:** status chips (`statusTone()`), calendar dots, band chips, role badges.
- **Surfaces:** `glass-panel`, `glass-card`, `glass-modal`.
- **States:** `DataLoader` / `MatrixLoader`, skeletons, drawers (`ui-drawer`, `ui-scrim`), `useDialogFocus`.

**Not present (by design):** a 404 page (unknown URLs redirect to `/`), a splash screen, an app footer.

---

## 4. Desktop UI Analysis (1440×900)

### 4.1 Layout and shell
- **Header:** three floating pills (brand and page name, search and chat, notifications and account). Clean, but the header uses the **system font** (`.shell-scope`) while the page uses **Plus Jakarta Sans**. The page name next to the logo is system 14 px; the page `<h1>` below it is Jakarta 32 px extra-bold. The same screen looks like two products.
- **Sidebar:** a 72 px icon rail with 12 icons for admin, expanding to 240 px only on **hover or focus**.
  - Group labels ("Planning", "Operations", "Organization") are invisible at rest.
  - The rail is a frosted `glass-panel` with blur, `rounded-[24px]` and `shadow-glass`, a third surface style next to the header pills and the cards.
  - Several icons are close cousins (two people icons for Workload and Team; the shield for Access and the key for Settings → Access) and can't be told apart without hovering.
- **Active state bug:** on `/settings/access` both the key (Access & Approvals) and the gear (Settings) render as active black circles. The Settings gear at the bottom of the sidebar uses `location.pathname.startsWith('/settings')` for `aria-current` and its active style ([Layout.tsx:950-952](../apps/web/src/components/Layout.tsx#L950-L952)), so it also matches `/settings/access`.
- **Content width varies by page:** Dashboard `max-w-[1400px]`; Review Hub ≈700 px centred; Notifications and Settings ≈615 px centred; Work Items, Team and Reports use the full width. Moving between pages makes the content jump left and right.
- **Page headers have four styles:**
  - plain H1 and subtitle (Dashboard, Calendar);
  - H1 with a leading icon (Work Items, Access & Approvals);
  - eyebrow breadcrumb plus H1 ("Focus Cockpit · Zero Surveillance + Mental Clarity" on My Work, "Operational Console · Blockers & Root Cause Triage" on Issues, "Live figures" on Reports);
  - H1 with a count pill (Team Directory "13 members", Notifications "40 unread").

  The eyebrows are marketing copy, not navigation.

### 4.2 Typography and readability
- **937 arbitrary sizes** (`text-[Npx]`): 157 at 9–10 px, 417 at 11 px, plus 1,069 `text-xs` (12 px).
- **Measured on desktop pages:**
  - My Work: 101 text items at 10 px, 131 at 11 px.
  - Calendar tracker: 4,911 under 12 px.
  - Calendar month: 305 under 12 px.
  - The header "Ctrl K" hint and badge counts are 10 px; avatar initials are 11 px.
- **Weights:** 493 `font-bold`, 56 `font-extrabold`, 32 `font-black`. Headings use extrabold at 28–32 px with tight tracking; card titles use 13–14 px semibold. There is no medium step between, so hierarchy comes from size jumps and black pills, not from type.
- **Uppercase micro-labels** (78 uses; e.g. "TO DO", "TO FOLLOW" in Review Hub, calendar weekday headers) at 10–11 px with letter-spacing are hard to read.

### 4.3 Cards, tables, density
- **Cards are tall for their content:**
  - A Review Hub item (one title, three chips, one meta line, one button) is ≈100 px tall with a lot of empty space.
  - Team Directory cards are ≈190 px each and repeat the same figure twice ("16 in progress · 11 due this week" and the chips "16 in prog · 2 wait").
  - Published grid cards are ≈330 px, mostly an empty placeholder tile, because no thumbnails exist.
- **Tables are used only in 6 places** (`ui-table`). Work Items, Access & Approvals and Reports use them well. Long lists elsewhere (Review Hub, Notifications, Dashboard attention, Team) are cards, which costs 2–3× the height.
- **Status shown three ways in one view:** coloured chip, coloured dot and tinted row. For example, Calendar month chips are tinted by status plus a dot plus a border, and the legend lists nine states.

### 4.4 Buttons and forms
- **Buttons:** `ui-btn` (736 uses) is consistent: 44 px tall, fully round, 13 px semibold. But:
  - **Primary buttons everywhere.** Review Hub gives every row a solid black "Review →" (11 primary buttons on one screen). My Work gives every row a black "Submit link". The primary style loses its meaning.
  - **Routine and destructive actions look the same.** Profile: Edit Profile (black) followed by seven identical outline pills: Reassign Steps, Edit Operational Details, Suspend, Change role, Reset password, Regenerate password, Force logout.
  - **Disabled primary looks like secondary.** Settings "Update Password" and Review Studio "Approve" are grey and could be mistaken for secondary actions.
- **Forms:** fields are fully round 44 px pills with 75% white fill on tinted panels. They're consistent, but low-contrast borders (`rgba(39,50,71,.12)` ≈ 1.3:1) make empty fields hard to see on the `#F3F5F9` card. Labels are 12–13 px muted grey.

### 4.5 Charts
- **Reports "Planned, completed and on time"** draws daily counts as **smoothed curves** (monotone or spline interpolation). They suggest values between days and overshoot near zero. Counts per day should be bars or a stepped or straight line.
- **The profile "Steps due per week" chart** sits in a half-width card next to a 20-item list, so most of the right column is empty. In the demo the bars are near 0 on a 0–16 axis.

### 4.6 Layout shift
- **Dashboard: CLS 0.64 on desktop** (0.086 on a phone). The shift happens around 0.5 s when data arrives. The skeletons for "Needs attention" and "In progress" are much shorter than the loaded lists, so everything below jumps. The header refresh button and the chat stack also shift slightly (0.001).
- **My Work: 0.07–0.18** (the empty-state card swaps for the cards).
- Every other page is under 0.075.

---

## 5. Mobile UI Analysis (390×844, touch)

**What already works (keep it):**
- No page scrolls sideways (`scrollWidth = 390` on all 47 mobile loads).
- All interactive elements are at least 44 px under `pointer: coarse`.
- Text is never below 12 px on touch screens.
- Dialogs become full-screen sheets with a sticky action row.
- The header has a menu, the mark, search, chat, notifications and the avatar.
- The drawer has the lockup.
- Safe areas are respected.

**Problems:**

| # | Problem | Evidence | Pages |
|---|---|---|---|
| M1 | **Unbounded lists.** The phone agenda renders the whole visible range at once and starts in the past (Fri 20 Nov when today is 26 Dec). | Calendar 160,648 px; Tracker tab 250,939 px; Work 29,183 px; SM My Work 28,777 px | Calendar, Tracker, Work, My Work |
| M2 | **Filters fill the first screen.** Three or four full-width selects plus status pills come before any content. | Team: first card at ≈650 px; Calendar: content at ≈850 px; Dashboard: KPIs at ≈300 px | Team, Calendar, Work, Dashboard, Reports |
| M3 | **The primary task is buried.** On My Work the list of steps (the main job) starts at ≈2,300 px, after Right now, 4 KPI tiles, To do next (5 full-width black buttons), Recent feedback and My week. | writer1 My Work 390 | My Work |
| M4 | **Stacked full-width primary buttons.** Each list row gets a full-width black button, so the screen is mostly black bars. | Dashboard attention list, My Work "To do next" | Dashboard, My Work |
| M5 | **KPI tiles in 2 columns with an odd fifth tile**, each ≈110 px tall. | Dashboard (5 tiles = 3 rows) | Dashboard, Reports, Live Status |
| M6 | **Tabs cut off at the edge** with no scroll hint. "Plans & Approval" is cut and "Content Flow Tracker" is off-screen; Work Detail "History" is cut. | Calendar 390, Work Detail 390 | Calendar, Work Detail, Review Hub |
| M7 | **Chips wrap mid-word.** "Approv/ed" in Work Detail "Previous dependency"; "Google Driv…" truncation. | admin Work Detail 390 | Work Detail |
| M8 | **Work Detail on mobile** shows the four-step workflow as full cards (≈1,500 px) before the details the worker needs (links, description). | admin Work Detail 390 | Work Detail |
| M9 | **The header chat button turns indigo** (`#4F46E5`-like) when active, the only indigo in the app. | Chat 390 | Header |

---

## 6. Dashboard Redesign Recommendations

**Who uses it:** heads, leads, SM Manager, Viewer and Admin. Executives go to My Work.

**The jobs it serves:**
1. What needs me now?
2. Is anything off track?
3. What's coming?

**Current order:**
1. Page header with filter, Refresh and New plan.
2. Five KPI tiles: Due today, Overdue now, Waiting approval, Blocked or paused, Posting today.
3. "N people are at their step limit" link.
4. **Needs attention**: one flat list of up to 20 items, each with an icon, title, type, person, sentence and a button.
5. **In progress**: a board.
6. Coming up and Just completed, side by side.

**Problems:**
- **Needs attention mixes different jobs** (Review, Overdue, Post due, Plan approval, requests) in one undivided list sorted by type. It runs about 1,000 px on desktop and 1,800 px on a phone, and pushes everything else below the fold.
- **The tiles and the list repeat the same counts** (Overdue 4 / Waiting approval 13 are also rows in the list).
- **Every row has the same visual weight**, and every action button has the same style.
- **The page jumps on load** (CLS 0.64).

**Recommended structure** (same data, same endpoints, no feature removed):

```
┌ Header: Dashboard · [Calendar ▾] · Updated 2 min ago ↻ · [+ New plan]
├ KPI strip (one row, compact, 72px tall): Due today | Overdue | Waiting approval | Blocked/paused | Posting today
│   - each tile is a link that filters the "Needs you" panel below (not a separate drawer)
│   - Overdue / Blocked turn coral only when > 0
├ Two-column body (≥1024px):  [ Needs you (2/3) ]                 [ Side (1/3) ]
│   Needs you: grouped sections with counts, collapsed after 5 rows: │ Coming up (next 3 days, ≤ 8 rows)
│     • Reviews waiting (13)  → row: title · person · waiting 2d · [Review]   │ Team at limit (3) → link to Workload
│     • Overdue (4)           → row: title · step · owner · 1 day late        │ Just completed (today / yesterday)
│     • Blocked or paused (9)
│     • Requests (plan / edit / delete / move / pause)
│   "Show all 21" opens the existing list drawer.
└ In progress board: below, collapsible, remembered per user.
```

**Rules:**
- **One action per row**, as a text button or `ui-btn-secondary`. The section header carries the only primary action (e.g. "Review next").
- **Reserve height for loading:** the skeletons get a `min-height` equal to five rows per section, and the KPI strip a fixed height. Target CLS under 0.1.
- **On phones:** the KPI strip becomes a horizontal scroll row of 5 compact chips (the count above the label), not a 2-column grid. The sections stay collapsed to 3 rows each. Filters go in a "Filters" sheet button.
- **Remove** the "N people at their step limit" floating link from above the list; it moves into the side column.

---

## 7. Navigation Improvements

1. **Labelled sidebar on wide screens.** At ≥1280 px show a permanently expanded 224 px sidebar with group labels. Between 1024 and 1279 px keep the 72 px rail, but add a pin toggle and a **tooltip on focus and hover** for each icon. Don't rely on hover alone: touch laptops can't hover.
2. **Fix the double active state:** Settings must match `/settings` exactly (or `/settings?…`), not `/settings/access`.
3. **Distinguish similar icons:**
   - Team Workload: a gauge or bar-chart icon.
   - Team Directory: a contact-book icon.
   - Access & Approvals: a shield.
   - Settings: a gear.
   - Remove the key icon.
4. **One page header component** (`PageHeader`: title, optional subtitle, optional count, right-side actions). Drop the marketing eyebrows ("Focus Cockpit…", "Operational Console…") or turn them into real breadcrumbs, only on nested pages (Work Detail, Profile, Plan grid).
5. **Calendar sub-views:** the three top tabs (Month (Deadlines), Plans & Approval, Content Flow Tracker) plus a second segmented control (Month / Week / List Agenda / Custom) make two rows of pills. Make the top tabs a plain underlined tab bar. On phones make it a scrollable tab bar with an edge fade.
6. **The header page name** next to the logo duplicates the H1. Either drop it or show it only when the H1 has scrolled out of view.
7. **Mobile drawer:** keep it. Add group labels, which are already in the data, and put the signed-in user and Settings at the bottom.

---

## 8. Color Palette Recommendations

**Today** (`src/index.css :root`, `tailwind.config.js`):
- **Canvas** `#DDE2EB` (a grey-blue that makes the whole app look cloudy).
- **Panel:** 38% white with 20 px blur.
- **Card** `#F3F5F9`; **shell surface** `#F8F9FF`.
- **Ink** `#0B0B0D`; **text** `#1B1F27`; **muted** `#586170`.
- **Accents:** blue `#7FA3DC` (pale, can't be used for text) and coral `#D86A68`.
- **Leftovers:** `brand.purple #7a6af6` and `brand.indigo #4f46e5` (still used: 65 blue/indigo/purple/violet utility classes, the chat button, avatar colours).

**Recommended palette** (flat, neutral, one accent):

| Role | Token | Value | Use |
|---|---|---|---|
| Primary (action) | `--ui-ink` | `#111318` | Primary buttons, active nav, selected tab. Keeps the current black identity. |
| Accent (interactive / focus / links) | `--ui-accent` | `#2F5BEA` | Links, focus ring, selected row, progress, "new" dot. One blue only. |
| Accent soft | `--ui-accent-soft` | `#EAF0FE` | Selected backgrounds, info chips |
| Background (canvas) | `--ui-canvas` | `#F6F7F9` | Page background (replaces `#DDE2EB`) |
| Surface | `--ui-surface` | `#FFFFFF` | Cards, panels, tables, header, sidebar, modals |
| Surface subtle | `--ui-surface-2` | `#F9FAFB` | Table header, hovered row, inset blocks ("From earlier steps") |
| Border | `--ui-border` | `#E4E7EC` | Card and table borders, dividers |
| Border strong | `--ui-border-strong` | `#CDD2DA` | Inputs (3:1 against white, so empty fields are visible) |
| Text primary | `--ui-text` | `#111318` | Headings, body |
| Text secondary | `--ui-text-2` | `#4B5563` | Labels, meta (7.5:1) |
| Text muted | `--ui-muted` | `#6B7280` | Timestamps and placeholders only (4.8:1 on white) |
| Danger | `--ui-danger` | `#C2412D` text / `#FDECEA` bg | Overdue, blocked, destructive buttons |
| Warning | `--ui-warning` | `#9A6100` text / `#FFF4DB` bg | Waiting for approval |
| Success | `--ui-success` | `#1E6B45` text / `#E6F4EC` bg | Approved, on time |

**Rules:**
- **Status chips:** keep the eight-tone set (it passes AA) but redefine their backgrounds on the new soft colours above. Don't add new hues.
- **Calendar dots:** SM = ink, Sales = accent, Ads = danger-soft coral, Academics = muted, Other = outline. Unchanged in meaning.
- **Avatars:** one neutral style (`#E4E7EC` background, `#374151` initials), or a fixed set of six muted tones derived from the name. Not saturated purple, red, teal and orange.
- **Remove** `brand.purple`, `brand.indigo`, `canvas.start/mid/end`, `shadow-glass-hover` (purple glow) and any `indigo-*` / `violet-*` / `purple-*` classes. The header chat button's active state becomes ink.
- **Gradients:** only the sign-in background animation keeps one (`auth-streaks`, `auth-card` glow). No other gradients.

---

## 9. Typography Recommendations

- **One family everywhere:** Plus Jakarta Sans (already loaded) for the shell **and** the content. Remove the `.shell-scope` system font override, or, if a more neutral face is wanted, switch both to Inter. Keep Manjari and Gayathri **only** inside the Writing Studio and Design workspace canvases (document fonts).
- **Scale** (desktop and mobile; mobile never below 12 px):

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `display` | 28 / 34 | 700 | Page H1 (replaces 28–32 px extrabold) |
| `title` | 20 / 28 | 600 | Section titles ("Needs attention"), dialog titles |
| `subtitle` | 16 / 24 | 600 | Card titles, item titles in detail views |
| `body` | 14 / 20 | 400 | Default text, table cells |
| `body-strong` | 14 / 20 | 600 | Row titles, names |
| `label` | 13 / 18 | 500 | Form labels, tab labels, buttons |
| `caption` | 12 / 16 | 400–500 | Meta, timestamps, chips. **The minimum.** |

- **Rules:**
  - No text below 12 px on any device. Replace `text-[9px]`, `text-[10px]`, `text-[10.5px]` and `text-[11px]` (574 uses) with `caption`.
  - No `font-black`. `font-extrabold` only if the brand needs it for the H1.
  - Uppercase only for table column headers, at 12 px with tracking `0.02em`.
  - Numbers in KPI tiles: 24 / 28, weight 600, `tabular-nums`.
- **Add the scale to Tailwind** (`fontSize: { display: [...], title: [...] }`) so the arbitrary `text-[Npx]` values can be replaced mechanically.

---

## 10. Component-Level Improvements

| Component | Today | Change |
|---|---|---|
| **Page header** | Four styles (see 4.1) | One `PageHeader` component: H1 (`display`), subtitle (`body`, text-2), optional count chip, actions on the right. On phones the actions wrap under, the primary action full width. |
| **Card** (`glass-card`) | `#F3F5F9`, radius 24, soft shadow, transparent border | White, radius 12, `1px solid --ui-border`, **no shadow**. Hover (only if clickable): `--ui-surface-2`. |
| **Panel** (`glass-panel`) | 38% white, 20 px blur, radius 32, inner highlight | Remove the frosted look. Use a plain white section with a border, or no container at all (a section title plus content on the canvas). Panels nested in panels (Calendar filters in a panel in a panel) become one level. |
| **Modal** (`glass-modal`) | 94% white with 24 px blur, radius 32 | White, radius 16, shadow `0 12px 32px rgba(17,19,24,.16)`, no blur. The scrim stays. |
| **Buttons** | `ui-btn` round 44 px; primary used for every row | Radius 8 (pill only for segmented tabs). Variants: `primary` (ink), `secondary` (white, strong border), `ghost` (text only), `danger` (red text / red bg on confirm). **At most one primary per view or section.** Row actions use `secondary` or `ghost`. Disabled = 40% opacity of the same variant, never a different grey fill. Desktop height 36–40 px; touch stays 44 px (the coarse rule already exists). |
| **Inputs / selects** | Fully round, 75% white fill, 12% border | Radius 8, white fill, `--ui-border-strong`, 40 px desktop / 44 px touch, focus ring 2 px `--ui-accent`. |
| **Tabs** | Black pill segmented control everywhere | **Page-level tabs** (Profile, Work Detail, Settings, Calendar, Review Hub): an underline tab bar (active = ink text plus a 2 px underline). **Small view toggles** (Grid/List, Month/Week): keep the segmented control, but with a white active segment on a grey track. |
| **Chips** | 9–11 px text, pill, wrap mid-word | 12 px, `white-space: nowrap`, `max-width` with an ellipsis. Fixes "Availabl/e" (`TeamWorkloadPage.tsx:293` and the row band chip) and "Approv/ed" (Work Detail dependency card). |
| **Tables** | `ui-table` in 6 places | Use for every long homogeneous list on desktop: Review Hub, Notifications (optional), Team (as a table view), Dashboard groups. 48 px rows, sticky header, right-aligned numbers. |
| **List rows** | Tall cards per item | `ListRow`: 56–64 px, title plus meta on the left, one action on the right, divider lines. Replaces cards in Review Hub, Dashboard attention, To do next, Notifications. |
| **KPI tile** | 5 bespoke tile styles | One `StatTile`: label (caption), value (24/28 tabular), optional delta or sub (caption), optional link. Fixed height. |
| **Empty state** | Several styles (sparkles icon, check icon, italic text) | One `EmptyState`: icon in a 40 px neutral circle, title (`subtitle`), one line (`body`, text-2), optional action. Italic "No description provided" text in Work Detail becomes `—` or "Not added". |
| **Loading** | `DataLoader`, `MatrixLoader`, skeletons | Skeletons sized like the final content (fixes CLS). `MatrixLoader` only for full-page first load. |
| **Avatar** | Saturated random colours | Neutral, or the six muted tones (see 8). |
| **Dates** | Mixed `toLocaleString()` (US format on en-US browsers) | One formatter in `@mmp/shared` (`formatShortDate` already exists): "26 Dec 2026", "26 Dec, 2:17 PM". Replace `toLocaleString()` / `toLocaleDateString()` in `PersonWorkHistoryView.tsx:391-421`, `ProfileView.tsx:431,435`, the chat info "Created" line, and the Settings device "Last active". |
| **Role labels** | Raw keys in chat (`u.jobRole \|\| u.role`) | Map through the existing role display names (as Access & Approvals already does): `ChatPage.tsx:1201`, `GroupModal.tsx:276`. |

---

## 11. Responsive Design Recommendations

**Breakpoints:** keep Tailwind's. Treat **< 640** as phone, **640–1023** as tablet / small laptop and **≥ 1024** as desktop.

1. **Paginate or window every long list:**
   - **Calendar agenda (phone):** start at **today**, load 14 days, then "Show next 14 days". Add a sticky date header per day.
   - **Content Flow Tracker tab:** 25 posts per page with "Load more", or reuse the server paging that `GET /api/work` already supports (`page` / `limit`). Default sort: **next publish date from today**, not oldest first.
   - **Work Items:** default sort by deadline from today with the Overdue filter one tap away. The current default lists September's approved steps first.
   - **My Work (SM Manager):** collapse "This week" groups after 6 items.
2. **Filters on phones:** one row with a search field plus a "Filters (n)" button that opens the existing sheet pattern. Show the active filters as removable chips under the search.
3. **Cards to rows on phones:** list rows (title, meta, chevron) instead of cards with full-width buttons. The action happens on the detail page or in a swipe or overflow menu.
4. **KPI tiles on phones:** a horizontal scroll row of compact chips, or a 2-column grid with **4** tiles and the fifth in the overflow.
5. **Tabs on phones:** a horizontally scrollable bar with an edge fade gradient and the active tab scrolled into view (Calendar, Work Detail, Review Hub, Profile).
6. **Work Detail on phones:** the workflow becomes a compact vertical stepper (one line per step: icon, name, person, status chip, date), expandable. Details and links come first for the step owner.
7. **Team Directory on phones:** a list (avatar, name, role, load chip). The profile opens on tap.
8. **Keep** the existing good rules: 16 px inputs (no iOS zoom), dialogs as full-height sheets, 44 px coarse targets, `dvh` heights, safe areas.

---

## 12. Page-by-Page Improvement Plan

Priority: **Critical** = blocks or misleads users · **High** = daily friction or clearly unprofessional · **Medium** = consistency · **Low** = polish.

### 12.1 Dashboard — `/dashboard` — **High**
1. **Current problems:** a flat 20-row attention list dominates; counts repeat between tiles and list; all rows have the same weight; CLS 0.64.
2. **Desktop:** 6,871 px page; 11 equal outline buttons in the list; the "at limit" link floats between sections.
3. **Mobile:** 9,299 px; 5 tiles in a 2-column grid (odd fifth); a full-width button under every row; filters before content.
4. **UX:** the user can't tell what to do first; tiles open a drawer while the same items are on the page.
5. **Layout:** see §6 (KPI strip, grouped "Needs you", side column, collapsible board).
6. **Components:** `StatTile`, `ListRow`, a grouped section with "Show all"; skeletons with reserved height.
7. **Colour and type:** tiles turn coral only when Overdue or Blocked > 0; titles 14/600; meta 12.
8. **Priority:** High (CLS fix: Critical-lite, quick).

### 12.2 My Work — `/my-work` — **High**
1. **Current problems:** two overlapping systems on one page ("Your day" with Right now, KPIs, To do next, Recent feedback, My week; then the tabs All Work / Stage Assignments / Outputs / Submissions with Today's Priorities and This Week cards). The same steps appear in both. The eyebrow "Focus Cockpit · Zero Surveillance + Mental Clarity". A blocked card shows "Blocked:" with an empty reason.
2. **Desktop:** step cards carry 4–5 buttons each (Submit link, Mark blocked, Request help, Request pause, →); 101 text items at 10 px.
3. **Mobile:** the list starts at ≈2,300 px; five full-width black buttons in To do next.
4. **UX:** the worker's main question ("what do I do now and how do I submit") is answered twice, in different shapes.
5. **Layout:** keep "Right now" (one card, Open plus the primary Submit link), then **one** list (tabs: Today / This week / Later / Waiting approval / Done) as `ListRow`s. Recent feedback and My week go in a right column on desktop and collapsed sections at the bottom on phones. Remove the second KPI set.
6. **Components:** one row action (Submit link when the step can be submitted, otherwise Open); Mark blocked, Request help and Request pause move to an overflow "⋯" menu; show "Blocked: no reason given" when the reason is empty.
7. **Colour and type:** a 12 px minimum; status chips only, no tinted cards.
8. **Priority:** High.

### 12.3 Creative Calendar — `/calendar` (Month, Plans & Approval) — **High** (mobile: **Critical**)
1. **Current problems:** two stacked rows of pill controls; month cells show truncated chips ("Publish: Reel sm 202…") and "+14 more items"; a nine-state legend.
2. **Desktop:** chips are unreadable at 10–11 px; status colour, border and dot all at once; filters (Status / Owner / Department) are a full panel.
3. **Mobile:** the agenda is **160,648 px**, starts on 20 Nov (past), the top tabs are cut off, and filters take a whole screen.
4. **UX:** the month view is good for density, but the chips don't say what matters (what, who, state).
5. **Layout:** month cells show up to 3 chips as "dot · type · stage" with a tooltip or popover for the full title; "+N" opens a day popover. A plain underline tab bar for the three views. Filters in one compact row (desktop) or a sheet (phone).
6. **Components:** a `CalendarChip` with a 12 px minimum and status shown by **one** signal (left border or dot); a legend collapsed under an "i".
7. **Colour and type:** calendar identity by dot; status by chip tone; no tinted cell backgrounds except today.
8. **Priority:** mobile agenda paging is **Critical**; the rest High.

### 12.4 Content Flow Tracker — `/calendar?tab=tracker` — **Critical**
1. **Current problems:** renders **all 440 posts** at once (110,277 px desktop, 250,939 px phone, 1,429 gradient elements), oldest first (October).
2. **Desktop:** each post is a ≈150 px card with a four-step mini flow; slow to scroll and scan.
3. **Mobile:** a quarter of a million pixels tall; unusable.
4. **UX:** the purpose ("where every approved post stands") needs current and upcoming posts first.
5. **Layout:** a paged list (25) sorted by publish date from today; a toggle for "Past". Optionally a compact table (Post, Calendar, Script, Shoot, Edit, Post, Publish date) with status dots per step.
6. **Components:** reuse `ListRow` with an inline step-dot strip; "Details" expands in place.
7. **Colour and type:** step dots in status tones; no gradient fills.
8. **Priority:** Critical (performance and usability).

### 12.5 Plan grid — `/calendar/plan-grid` — **Low**
1. Clean; the review list and "All caught up" state are clear.
2. **Desktop:** a green progress bar at full width with tiny legend text (11 px).
3. **Mobile:** fine (no overflow).
4. **UX:** OK.
5. **Layout:** no change.
6. **Components:** adopt the new tabs and chips.
7. **Colour and type:** the progress bar uses the accent or success tone; a 12 px minimum.
8. **Priority:** Low.

### 12.6 Work Items — `/work` — **Medium**
1. **Current problems:** H1 with an icon (inconsistent); defaults to all 1,422 steps sorted from September; every row has an ↗ icon button and both "Reel" and "Stage: Script" chips.
2. **Desktop:** a good table base; Priority "Normal" chips on every row are noise.
3. **Mobile:** 29,183 px.
4. **UX:** the user usually wants overdue, due soon or mine.
5. **Layout:** default filter "Open" sorted by deadline from today; show priority only when not Normal; the whole row is the link (remove the ↗ button).
6. **Components:** `ui-table` plus `ListRow` on phones; a pager.
7. **Colour and type:** chips at 12 px.
8. **Priority:** Medium.

### 12.7 Work Detail — `/work/:id` — **Medium**
1. **Current problems:** strong workflow diagram; the side cards have doubled headings ("Assignee / Owner", "Timetable / Schedule & Cadence"); italic placeholder text for empty fields.
2. **Desktop:** good; the right column ends early (white space).
3. **Mobile:** the workflow cards take ≈1,500 px before the details; the dependency chip wraps "Approv/ed"; tabs cut off.
4. **UX:** the step owner needs "what to do, links, submit" first.
5. **Layout:** on phones, a compact stepper (see §11.6); details first for the owner.
6. **Components:** single headings; `—` for empty; chip `nowrap`.
7. **Colour and type:** keep the stage colours; reduce the "Viewing" pill emphasis.
8. **Priority:** Medium.

### 12.8 Published — `/published` — **Medium**
1. **Current problems:** the grid default shows ≈230 px empty placeholder tiles (no thumbnails), 4 per row.
2. **Desktop:** 84 cards ≈ 3,900 px of mostly empty grey.
3. **Mobile:** 15,628 px.
4. **UX:** the user wants to see what went live and when.
5. **Layout:** default to **List** when items have no thumbnail; Grid only when thumbnails exist; a 16:9 or 4:5 tile ratio matching the content type.
6. **Components:** `ListRow` with a type icon; a "⋯" menu.
7. **Colour and type:** neutral placeholders; no gradients.
8. **Priority:** Medium.

### 12.9 Review Hub — `/feedback` — **High**
1. **Current problems:** each review is a ≈100 px card with a solid black "Review →" (11 primaries per screen); uppercase micro-labels "TO DO" / "TO FOLLOW" inside the tab bar; content ≈700 px wide while other pages are full width.
2. **Desktop:** most of the card is empty space.
3. **Mobile:** fine structurally; long.
4. **UX:** reviewers work through a queue; one "Review next" at the top plus a compact list is faster.
5. **Layout:** a page-width table or list (Title, Stage, Person, Submitted, Waiting, Due) with row click → Review Studio; one primary "Start reviewing (11)".
6. **Components:** underline tabs with counts; "To do / To follow" as two tab groups separated by a divider, not uppercase labels.
7. **Colour and type:** waiting time turns warning or danger at thresholds; 12 px minimum.
8. **Priority:** High.

### 12.10 Review Studio — `/feedback/review-studio`, `/work/:id/review` — **Low**
1. Clear three-zone layout (viewer, comments, decision bar).
2. **Desktop:** the disabled "Approve" is grey (looks secondary); keyboard hints use 10 px boxes.
3. **Mobile:** full-screen; OK in the measurements.
4. **UX:** explain why Approve is disabled (e.g. "Add a rating to approve") as helper text.
5. **Layout:** no change.
6. **Components:** new button variants; 12 px hints.
7. **Colour and type:** the dark viewer is fine (media context).
8. **Priority:** Low.

### 12.11 Writing Studio and media workspaces — `/work/:id/writing-studio`, `/shoot`, `/edit`, `/design`, `/post` — **Low** (*code-based*)
1. Showed the "workspace is locked" card in the demo; the card itself is clean.
2. From code: large components (EditWorkspace 1,596 lines, WritingStudioRibbon 910) with their own toolbars, dock animations (`dock-bounce`, `dock-launch`) and their own button styles.
3. **Recommendation:** after the token change, check each workspace for leftover blur, purple or indigo and sub-12 px text. Replace the bounce and launch animations with a simple fade, and honour reduced motion (already partly done).
4. **Priority:** Low (VERIFY with real access).

### 12.12 Team Workload — `/workload` — **High** (visible bug)
1. **Current problems:** the band chip wraps "Availabl/e" and "limit 4" wraps at 1440 px.
2. **Desktop:** good table-like layout otherwise.
3. **Mobile:** fine.
4. **UX:** the "Available 4 / Busy 1 / Over 3" pills are filters but look like labels.
5. **Layout:** fixed-width band column (`min-w-[96px]`, `nowrap`); limit as "8 / 4" (load / limit) in one cell.
6. **Components:** filter pills → segmented filter with counts.
7. **Colour and type:** Over = danger, Busy = warning, Available = neutral (not blue).
8. **Priority:** High (bug), quick fix.

### 12.13 Team Directory — `/team` — **Medium**
1. **Current problems:** 190 px cards that repeat counts; an "active" chip on every card while the filter is already Active; colourful avatars.
2. **Desktop:** 13 people = 2,121 px.
3. **Mobile:** filters take the first screen; 330 px cards.
4. **UX:** scanning who is overloaded is easier in a table.
5. **Layout:** a table view (Name, Role, Job, Load, Now working on, Status) as the default on desktop; cards optional; a list on phones.
6. **Components:** hide the status chip unless Suspended.
7. **Colour and type:** neutral avatars.
8. **Priority:** Medium.

### 12.14 Profile — `/team/:id`, `/profile` — **High**
1. **Current problems:** eight equal action buttons (routine plus destructive); a half-width chart beside a long list leaves empty space.
2. **Desktop:** the header block is busy (name, two chips, job, department, member since, last sign-in, limit, email, phone, preferences).
3. **Mobile:** long; the tabs bar scrolls.
4. **UX:** a risk of mis-clicks on Suspend, Force logout or Regenerate password.
5. **Layout:** primary "Edit profile"; secondary "Reassign steps"; everything else in an "Admin actions ▾" menu with **destructive items in red at the bottom, with confirmation** (confirmation dialogs already exist for some). The chart goes above the list at full width, or into the Report tab.
6. **Components:** `PageHeader` with avatar; a `dl` grid for contact details.
7. **Colour and type:** destructive = danger tone.
8. **Priority:** High.

### 12.15 Issues & Blockers — `/issues` — **High** (data trust)
1. **Current problems:** shows **0 active blockers** while the Dashboard shows **9 blocked or paused** and profiles show "Blocked" steps. Marketing copy ("Dedicated operational console…", "Teams are working smoothly across production schedules").
2. **Desktop:** 4 KPI tiles at 0 and an empty state; fine visually.
3. **Mobile:** fine.
4. **UX:** contradictory numbers erode trust.
5. **Layout:** if the definitions differ (blocker reports vs step status), **say so** ("Reported blockers" vs "Steps marked blocked") and link across. Otherwise use one source.
6. **Components:** plain subtitle; the standard `EmptyState`.
7. **Colour and type:** —
8. **Priority:** High (VERIFY the definitions with the product owner before changing anything).

### 12.16 Reports — `/reports` — **Medium**
1. **Current problems:** a good structure; smoothed lines for daily counts; many cards stacked.
2. **Desktop:** OK; the "By cause" bars are very faint.
3. **Mobile:** long but correct.
4. **UX:** the charts mislead slightly (smoothing).
5. **Layout:** keep; group "Rework" and "Why delays happened" into one "Quality" section.
6. **Components:** daily counts as grouped bars (Planned vs Completed) with an on-time marker, or straight lines; `StatTile`.
7. **Colour and type:** chart colours from the palette (ink, accent, success, danger).
8. **Priority:** Medium.

### 12.17 Report print views — `/reports/print`, `/team/:id/report` — **Low**
- These are print-only A4 layouts with their own styles (`report-print-v2`). Keep them; apply the new type scale and colours only. **Low.**

### 12.18 Live Status — `/admin/live` — **Low**
- Clean. The 8 blur elements are the most of any page; make them flat. "Reconnecting…" appeared in the local demo (VERIFY in production). **Low.**

### 12.19 Access Requests — `/admin/access-requests` — **Low**
- An empty list in the demo; uses the standard header and list. Adopt `PageHeader`, `ListRow` and the danger button for Reject. **Low.**

### 12.20 Access & Approvals — `/settings/access` — **Medium** (nav bug)
1. A good table.
2. The sidebar shows two active items (Settings and Access).
3. Long emails truncate; Last active "Never" for most (demo).
4. **Layout:** H1 without the icon; underline tabs.
5. **Priority:** Medium (the nav fix is Low effort).

### 12.21 Settings — `/settings` — **Low**
- The left sub-nav plus the right panel are clean.
- The disabled "Update Password" is grey-filled (looks like secondary).
- Device "Last active: 12/26/2026, 2:17:33 PM" uses US format; use the shared date formatter.
- The content ≈615 px centred differs from other pages; left-align it with the page grid.
- **Low.**

### 12.22 Chat — `/chat`, `/chat/:id` — **Medium**
1. A solid three-column layout.
2. **Desktop:** the info panel is open by default and narrows the messages; member roles show **raw keys** ("growth_lead", "viewer"); "Created 12/26/2026" uses US format.
3. **Mobile:** good; the header chat button turns **indigo** (off-palette).
4. **UX:** the info panel should be closed by default and remember the user's choice.
5. **Layout:** —
6. **Components:** role display names; shared date formatter.
7. **Colour and type:** ink for the active chat button.
8. **Priority:** Medium.

### 12.23 Notifications — `/notifications` — **Low**
- A narrow ≈615 px centred column; unread rows white and read rows grey (the inverse of most apps, where read is plain); "Open Link ↗" with an external-link icon for in-app links; a trash icon on every row at rest.
- **Changes:** align the width with the page grid; unread = accent dot plus semibold title on white, read = normal weight on white; "Open" without the external icon; trash on hover / overflow menu.
- **Low.**

### 12.24 Sign in, Request access, Reset / Set password — `/login`, `/set-password` — **Low**
- Polished; the animated streak background and the pointer-following glow are the **one** decorative moment and suit a sign-in page.
- The brand lockup (Phase BI) is correct.
- Only change: align the field style with the new inputs (radius 8) so the first screen matches the app.
- **Low.**

### 12.25 Unauthorized — `/unauthorized` — **Low**
- Signed out, it redirects to sign-in (expected). Signed in, it uses the standard empty-state pattern. **Low.**

---

## 13. Design System Recommendations

Put these in `src/index.css :root` and `tailwind.config.js`, keeping the existing token *names* where possible so call sites change little.

**Tokens:**
```css
:root {
  /* colour (see §8) */
  --ui-canvas: #F6F7F9; --ui-surface: #FFFFFF; --ui-surface-2: #F9FAFB;
  --ui-border: #E4E7EC; --ui-border-strong: #CDD2DA;
  --ui-ink: #111318; --ui-text: #111318; --ui-text-2: #4B5563; --ui-muted: #6B7280;
  --ui-accent: #2F5BEA; --ui-accent-soft: #EAF0FE;
  --ui-danger: #C2412D; --ui-danger-soft: #FDECEA;
  --ui-warning: #9A6100; --ui-warning-soft: #FFF4DB;
  --ui-success: #1E6B45; --ui-success-soft: #E6F4EC;

  /* radius */
  --ui-radius-sm: 6px;   /* chips, small badges */
  --ui-radius-md: 8px;   /* buttons, inputs, selects */
  --ui-radius-lg: 12px;  /* cards, panels, tables */
  --ui-radius-xl: 16px;  /* modals, sheets */
  /* pill (9999px) only for: avatars, segmented tabs, status chips if preferred */

  /* elevation: borders for structure, shadows only for floating layers */
  --ui-shadow-pop: 0 4px 12px rgba(17,19,24,.08);    /* menus, popovers */
  --ui-shadow-modal: 0 12px 32px rgba(17,19,24,.16); /* dialogs */
}
```

**Spacing:** keep the 4 / 8 px grid (`docs/UI_STANDARDS.md`).
- Page padding: 24 px desktop, 16 px phone.
- Gap between sections: 24 px.
- Card padding: 16 px (compact) or 20 px (default).
- List row height: 56 px desktop and 64 px touch.
- Content width: **one** grid for every shell page, `max-w-[1280px]` with left alignment. Reading-width pages (Settings, Notifications) use a two-column split inside it instead of a centred narrow column.

**Surfaces (three levels only):**
1. **Canvas:** the page background.
2. **Surface:** white with a 1 px border and radius 12. Cards, tables, the header, the sidebar.
3. **Floating:** white with a shadow (pop / modal). Menus, popovers, dialogs, toasts.

**No blur** except the sign-in screen. Remove `backdrop-filter` from `.glass-panel`, `.glass-modal`, `.shell-popover`, `.shell-menu` and the 52 `backdrop-blur-*` utilities. This also removes the blur cost on low-end phones, noted in Phase PERF.

**Motion:** 150 ms fades and colour transitions only. Remove the hover lift and light sweep on buttons outside sign-in, and the dock bounce. Keep `prefers-reduced-motion` handling.

**Iconography:** keep `lucide-react` at 16 px in controls and 20 px in navigation, stroke 2. No decorative icons beside H1s.

**Governance:**
- Add a lint or test guard, like the existing brand guard, that fails on new `text-[9px|10px|10.5px|11px]`, `backdrop-blur`, `indigo-` / `violet-` / `purple-` and `font-black` in `apps/web/src`.
- Document the components (`PageHeader`, `StatTile`, `ListRow`, `EmptyState`, button variants, tabs) in `docs/UI.md` with one example each.

---

## 14. Implementation Priority Roadmap

Each phase is independently shippable, keeps all business logic, routes and permissions, and should run the full gate (typecheck, web build, API and web tests). Do one phase per branch, as in earlier phases.

| Phase | Scope | Why first | Effort | Acceptance checks |
|---|---|---|---|---|
| **UX-0 Quick fixes** | Sidebar double active (`/settings/access`); Workload band chip wrap; Work Detail chip wrap; chat raw role keys; US date formats (`toLocaleString()` → shared formatter); chat button indigo → ink; dashboard skeleton heights (CLS) | Visible defects, small diffs | S | At 1440 px no chip wraps mid-word; only one nav item active on every route; no `M/D/YYYY` dates; dashboard CLS < 0.1 (desktop and phone) |
| **UX-1 Long lists** | Calendar phone agenda from today with 14-day paging; Tracker tab paging (25) sorted from today; Work Items default "Open, by deadline from today"; Published default List without thumbnails | Usability and performance, biggest pain on phones | M | Calendar 390 px page < 6,000 px; Tracker tab < 5,000 px at both widths; first item is today or later |
| **UX-2 Tokens and type** | New colour, radius and shadow tokens; one font family; type scale in Tailwind; replace 9–11 px text; remove blur and indigo / purple; flat `glass-*` classes (keep the class names, change the CSS) | Removes most of the "decorated" feel at once with few call-site changes | M–L | No text < 12 px at 1440 px on any audited page; 0 `backdrop-filter` outside `/login`; guard test added; status chips still pass AA (re-run the contrast test) |
| **UX-3 Components** | `PageHeader`, `StatTile`, `ListRow`, `EmptyState`, button variants (primary / secondary / ghost / danger), underline page tabs; apply across all shell pages | Consistency | L | Every shell page uses `PageHeader`; max one primary button per section; tabs at page level are underline style |
| **UX-4 Dashboard and My Work** | Dashboard structure (§6); My Work single list with Right now (§12.2); row actions in an overflow menu | Highest-traffic pages | M–L | Dashboard first screen shows KPIs and the first group without scrolling at 1440×900; My Work's first step row visible within the first 844 px on a phone |
| **UX-5 Page passes** | Review Hub table and queue; Profile admin-actions menu; Team table view; Reports bars; Notifications and Settings width; Issues definitions (after product decision) | Remaining High / Medium items | M | Per page items in §12 checked off |
| **UX-6 Workspaces** | Writing, Shoot, Edit, Design, Post: token pass, motion clean-up | Lower traffic, larger code | M | No blur, indigo or < 12 px text; reduced motion respected |

**Re-run this audit after each phase:** the same seed, the same walker, 1440 and 390 px. Compare page heights, text-under-12-px counts, blur and gradient counts, CLS and screenshots.

---

## Proposed Design Direction (summary)

- **Primary colour:** Ink `#111318`, for primary buttons, active navigation and selected tabs. It keeps the current black identity and the Tile H brand.
- **Secondary / accent colour:** Blue `#2F5BEA` (soft `#EAF0FE`). Links, focus rings, selection, progress. The only accent.
- **Background:** `#F6F7F9`.
- **Surface:** `#FFFFFF` (subtle `#F9FAFB`).
- **Text:** primary `#111318`, secondary `#4B5563`, muted `#6B7280` (meta only).
- **Border:** `#E4E7EC` (inputs `#CDD2DA`).
- **Status:** success `#1E6B45` / `#E6F4EC`, warning `#9A6100` / `#FFF4DB`, danger `#C2412D` / `#FDECEA`. Keep the existing eight status tones mapped onto these.
- **Typography:** Plus Jakarta Sans everywhere (or Inter for both shell and content). Scale 28 / 20 / 16 / 14 / 13 / 12; weights 400, 500, 600 (700 only for H1); a 12 px minimum; tabular numbers in stats.
- **Spacing:** 4 / 8 grid. Page padding 24 / 16 px; section gap 24 px; card padding 16–20 px; rows 56 px (64 px touch).
- **Radius:** 6 (chips), 8 (controls), 12 (cards and panels), 16 (modals). Full round only for avatars and segmented tabs.
- **Elevation:** borders for structure; shadows only on floating layers; no glass blur outside the sign-in screen.

---

## VERIFY list (needs a person or production)

1. **Issues & Blockers vs Dashboard "Blocked or paused":** confirm the intended definitions before changing either.
2. **Live Status "Reconnecting…"** seen locally: check in production.
3. **Media workspaces (Writing, Shoot, Edit, Design, Post):** audit visually with an account where the workspace is unlocked.
4. **Real content:** re-check title lengths in calendar chips, Review Hub and Published with production topics (the demo used code-like titles).
5. **Desktop touch laptops:** confirm the sidebar is usable without hover after the navigation change.

## Evidence

Kept in the session scratchpad (not in the repo):
- **Screenshots:** `…/scratchpad/ux/out/shots/` (94 page loads) and `…/scratchpad/ux/probe/shots/`.
- **Raw measurements:** `…/scratchpad/ux/out/walk.json`.
- **Scripts:** `…/scratchpad/ux/walk.mjs` and `…/scratchpad/ux/probe.mjs`.
- **Seed:** `…/scratchpad/ux/seed.mjs`, run against the throwaway database `marketing_portal_uxaudit`, which was dropped afterwards.
