# HACA Team-Space — UI & Design System Reference

**Authority:** Single source of truth for visual design, shared controls, layout shell, role screens and workspaces.
**Scope:** All 8 roles (`admin`, `creative_head` Marketing Head, `production_head`, `creative_lead` Creative Manager, `growth_lead` Marketing Growth Manager, `sm_manager`, `executive`, `viewer`). Who sees what: [ROLES_AND_FEATURES.md](ROLES_AND_FEATURES.md).
**Current as of:** 26 December 2026 (docs refresh, Phase D). Describes the app as built today.
**Redesign:** the proposed Flat SaaS redesign (new tokens, labelled sidebar, at most 8 menu items, tabs for Team, Work and Admin) is **not built**. It lives in [`/ui-redesign`](../ui-redesign/README.md); nothing in this file describes it.
**Code is the reference:** tokens live in `apps/web/src/index.css` (`:root`) and `apps/web/tailwind.config.js`; status, role and band mapping lives in `apps/web/src/lib/statusTone.ts`. If this document and the code disagree, the code wins and this file should be corrected.

---

## 1. Design tokens (final)

Defined as CSS variables on `:root` in `index.css`. Solid colours are stored as RGB channels so Tailwind can apply alpha (`bg-ui-ink/10`). Use `--ui-*` in CSS and `ui-*` in class names.

| Token | Value | Tailwind | Use |
|---|---|---|---|
| `--ui-canvas` | `#DDE2EB` | `bg-ui-canvas` | Page background (cool grey-blue) |
| `--ui-canvas-deep` | `#CDD5E5` | `bg-ui-canvas-deep` | Recessed areas (editor backdrop, preview wells) |
| `--ui-panel` | `rgba(255,255,255,0.38)` | `bg-ui-panel` | Frosted grouping panel |
| `--ui-panel-border` | `rgba(255,255,255,0.65)` | `border-ui-panel-border` | Panel and modal edge |
| `--ui-card` | `#F3F5F9` | `bg-ui-card` | Near-white card |
| `--ui-card-hover` | `#FAFBFD` | `bg-ui-card-hover` | Hover on clickable cards |
| `--ui-line` | `rgba(39,50,71,0.12)` | `border-ui-line` | Hairlines, dividers, field borders |
| `--ui-ink` | `#0B0B0D` | `bg-ui-ink`, `text-ui-ink` | Primary actions, active states, current stage, headings |
| `--ui-text` | `#1B1F27` | `text-ui-text` | Body text |
| `--ui-muted` | `#586170` | `text-ui-muted` | Secondary text (5.7:1 on card, 4.8:1 on canvas) |
| `--ui-blue` / `--ui-blue-soft` | `#7FA3DC` / `#DCE6F6` | `ui-blue`, `ui-blue-soft` | Meaning only: progress, in-progress, healthy load, chart data |
| `--ui-coral` / `--ui-coral-soft` | `#D86A68` / `#F8DFDD` | `ui-coral`, `ui-coral-soft` | Meaning only: attention, changes, blocked, overload |

Rules:
- Blue and coral are never used for text under 18px; they appear as fills, dots, bars and icons. Text on those meanings uses the status classes below, which carry AA-safe foregrounds.
- No purple, indigo or violet, and no decorative gradients, anywhere in page content.
- Rating stars may stay amber (`amber-400/500` fill); the score is always also shown as text.

Shape and depth:

| Token | Value | Tailwind |
|---|---|---|
| `--ui-radius-panel` | `32px` | `rounded-ui-panel` |
| `--ui-radius-card` | `24px` | `rounded-ui-card` |
| `--ui-radius-control` | `9999px` | `rounded-ui-control` |
| `--ui-shadow-panel` | `0 18px 40px -24px rgba(45,58,82,0.28), inset 0 1px 0 rgba(255,255,255,0.7)` | `shadow-ui-panel` |
| `--ui-shadow-card` | `0 10px 24px -18px rgba(45,58,82,0.3)` | `shadow-ui-card` |
| `--ui-shadow-modal` | `0 32px 64px -24px rgba(45,58,82,0.38), inset 0 1px 0 rgba(255,255,255,0.8)` | `shadow-ui-modal` |

Typography: body uses Plus Jakarta Sans (`font-sans`, loaded in `index.html`); the header and sidebar keep the system UI font (`.shell-scope`). Page titles `28–32px font-extrabold tracking-[-0.02em] text-ui-ink`; section titles `14–16px font-semibold/bold`; labels `13px font-medium text-ui-muted`, sentence case. No uppercase micro-labels and no `font-black`. Minimum text size: 11px on desktop (about 570 uses of `text-[9px]`–`text-[11px]` remain in the code); below 1024px they are raised to 12px (§7.3). Malayalam fonts: `.font-manjari`, `.font-gayathri`.

---

## 2. Surface hierarchy

Four levels, back to front. Class names keep the old "glass" names; the values below are the current code values.

1. **Canvas** — `body { background: var(--ui-canvas) }`. No gradients or glows.
2. **Panel** (`.glass-panel`) — groups content on the canvas. `background: var(--ui-panel)` (white 38%), `backdrop-filter: blur(20px) saturate(140%)`, `border: 1px solid var(--ui-panel-border)`, `box-shadow: var(--ui-shadow-panel)`. Radius comes from the call site (usually `rounded-ui-panel`).
3. **Card** (`.glass-card`) — opaque near-white `var(--ui-card)`, `border: 1px solid transparent`, `border-radius: 24px`, `box-shadow: var(--ui-shadow-card)`. No blur and no hover lift; only clickable cards (`a`, `button`, `[role=button]`, `.cursor-pointer`) change to `--ui-card-hover`. Use `outline` (not `ring`) for a selected card, because the card already uses `box-shadow`.
4. **Modal / popover** (`.glass-modal`) — `rgb(var(--ui-card-hover-rgb) / 0.94)`, `blur(24px) saturate(160%)`, `border: 1px solid var(--ui-panel-border)`, `border-radius: 32px`, `box-shadow: var(--ui-shadow-modal)`. Behind it: `.ui-scrim` (`rgb(var(--ui-text-rgb) / 0.32)`). Side drawers use `.ui-drawer`.

Inside cards, sub-areas use `bg-white/60` (wells) or `bg-white` (inputs, list rows). Do not put every tool in its own card; dense tools sit together in one card.

**Media stage (exception):** video players, image/pin viewers and clip thumbnails stay on a dark neutral surface (`bg-black`, `neutral-900/950`) so footage and designs are not tinted. Controls on the stage are white/neutral. The A4 document page (`.a4-page`) is always white.

---

## 3. Shared controls and status rules

### 3.1 Controls (`@layer components` in `index.css`)
| Class | Rule |
|---|---|
| `.ui-btn` + `.ui-btn-primary` | Ink fill, white text, pill, `min-height: 44px`. One primary action per area. |
| `.ui-btn` + `.ui-btn-secondary` | White 60% fill, `--ui-line` border, `--ui-text`. All other actions. |
| `.ui-icon-btn` | 44×44 circle, outlined. Icon-only controls must have `aria-label`. |
| `.ui-tabs` / `.ui-tab` | Pale track, 44px tabs; active tab is ink (`aria-selected="true"` or `.is-active`). Tab buttons expose `aria-pressed` (or `role="tab"` + `aria-selected`). Legacy aliases: `.glass-pill-container` / `.pill-active`. |
| `.ui-input`, `.ui-select` | Pill field, 44px, `--ui-line` border, ink focus outline. `.ui-select` draws its own chevron. |
| `.ui-input .ui-textarea` | Multi-line field. **Always combine with `.ui-input`**: `.ui-textarea` only sets height, padding and the 16px radius; fill, border and focus come from `.ui-input`. |
| `.ui-scrim`, `.ui-drawer` | Overlay backdrop and side drawer. |
| `.ui-media-range` | Video scrubber on the dark stage: white thumb with an ink ring. |

Accessibility rules that apply to every control:
- 44px minimum target. The only exceptions are positioned media markers (see 6.6), which have a 44px keyboard equivalent.
- Visible focus: `main :focus-visible`, `.glass-modal :focus-visible` and `[role=dialog] :focus-visible` get a 2px ink outline.
- Clickable things are real `<button>`/`<a>` elements. If a card contains other controls, the card keeps its mouse click and a separate button inside it provides the keyboard path.
- Every visible label is tied to its control (`htmlFor`/`id`), or the control has `aria-label`.
- Every modal and drawer uses `useDialogFocus` (`src/lib/useDialogFocus.ts`): focus moves in, Escape closes, Tab stays inside, focus returns to the opener. Do not also use `autoFocus` inside such dialogs (it hides the opener from the hook); pass `initialFocusRef` instead.
- Reduced motion: pulse, bounce and ping animations stop; use `motion-safe:` for any new animation.

### 3.2 Status (8 step statuses)
Status colours come from shared **web** classes in `index.css` and the helper in `src/lib/statusTone.ts` (not from `@mmp/shared`). Map a raw status with `statusTone(status, isLocked)` and render with `statusClass(tone)`.

| Tone class | Background | Text | Used for |
|---|---|---|---|
| `.status-locked` | transparent, dashed border | `#586170` | Locked steps |
| `.status-not-started` | `rgba(39,50,71,0.08)` | `#3A4150` | Not started |
| `.status-in-progress` | `#DCE6F6` | `#23457C` | In progress |
| `.status-waiting` | `#F3E7CF` | `#684811` | Waiting for approval, submitted |
| `.status-changes` | coral-soft | `#8B2D2A` | Changes requested, escalations |
| `.status-approved` | `#DBEEE2` | `#1E5A3C` | Approved |
| `.status-blocked` | coral | ink | Blocked, overdue |
| `.status-posted` | white, ink border | ink | Posted / published |

Render as `.status-chip` (pill), `.status-tint` (larger block) or `.status-dot`. All pass WCAG AA (5.7:1–19.7:1).

### 3.3 Roles, bands and calendars
- **Roles:** `.role-badge` + `roleClass(role)` → `.role-<key with dashes>`, one class per role: `.role-admin`, `.role-creative-head`, `.role-production-head`, `.role-creative-lead`, `.role-growth-lead`, `.role-sm-manager`, `.role-executive`, `.role-viewer` (desaturated, AA; an unknown role falls back to `.role-executive`). The badge text is the display title from `ROLE_LABELS`, never the key.
- **Workload bands (step counts, no percentages):** `bandClass(band)` maps the shared bands to the classes: **Available** → `.band-healthy` (blue), **Busy** → `.band-high` (neutral ink), **Over** → `.band-overloaded` (coral). Use `.band-chip`, `.band-tint`, `.band-bar`, or `<BandChip>` (`src/lib/workload.tsx`), which always prints the band name. Figures read "3 in progress · 2 due this week" (`countsText`); counts are real and never capped. Bands: Available = 2 or fewer due this week, Busy = up to the person's limit (default 4), Over = above it (`workloadBand` in `@mmp/shared`).
- **Calendars:** `.cal-dot` + `.cal-sm` (ink), `.cal-sales` (blue), `.cal-ads` (coral), `.cal-academics_management` (muted), `.cal-other` (hollow ring). The calendar name is always shown beside the dot.

---

## 4. Pipeline rules

- `PipelineStepper` (`src/components/PipelineStepper.tsx`) is shown on **Work Detail** (`/work/:id`) only. It is not on My Work cards.
- It is read-only and shows the whole content piece: step number, step name and owner per stage.
- The current stage is the near-black (ink) card. Passed stages show a check; locked stages are dashed with a lock; changes and blocked stages show their icon. Connectors are thin lines with small nodes.
- The overall status chip above the steps uses `statusTone`/`statusClass`.
- Layout: vertical on phones, horizontal scrolling grid from `md`.
- Each worker sees their own step timing only (due date, their own work time). There are no shared countdowns.

---

## 5. Layout shell: header and sidebar (current)

The shell is frozen at its pre-retheme look: retheme phases did not change it.
- **Header** (`Layout.tsx`, `<header className="shell-scope sticky top-0 z-40 ...">`): three opaque `.shell-header` pills on a max-1520px row — brand (logo and page name), a centre pill with Search and Team Chat, and a right pill with notifications and the account menu. Below `lg` a menu button opens a mobile panel. Flyouts use `.shell-popover` / `.shell-menu`.
- **Sidebar** (`lg` and up only): a sticky `glass-panel` rail, 72px wide, expanding to 240px on hover or keyboard focus. Icons with labels revealed on expand; the access-request count badge uses coral with ink text.
- **No app footer.** (The Writing Studio has its own status bar inside the studio.)
- Full-screen tools (Writing Studio, Review Studio, production workspaces) render without the app shell and provide their own back control.

Navigation per role (sidebar and mobile menu, `Layout.tsx`):
- `executive` (5): My Work, Creative Calendar, Published, Review Hub, Notifications.
- `sm_manager` (10): Dashboard, My Work, Creative Calendar, Published, Work, Review Hub, Team Workload, Issues and Blockers, Reports, Team Directory.
- `creative_lead`, `growth_lead`, `creative_head`, `production_head` (9): Dashboard, Creative Calendar, Published, Work, Review Hub, Team Workload, Issues and Blockers, Reports, Team Directory.
- `admin` (12): the same 9 plus **Access Requests** (count badge), **Live Status** and **Access & Approvals**.
- `viewer` (5): Dashboard, Creative Calendar, Published, Work, Reports.

Review Hub shows with `feedback.view_all` or `review.read_all`; Team Workload, Issues and Blockers and Team Directory with `people.view`. Settings is the gear for every role; its page has 3 tabs (Security, Notifications, Preferences).

There is no separate Admin Users screen and no "Users" navigation item. `/admin/users` redirects to `/team`.

### 5.1 Brand (Tile H)

The mark is **Tile H**: seven white rounded tiles forming an H on a black rounded square. The files are in `apps/web/public/` and are used as supplied: never edit, resize or regenerate them. Paths come from `BRAND` in `@mmp/shared` (`packages/shared/src/brand.ts`); never hardcode a brand path.

| File | `BRAND` key | Where it is used |
|---|---|---|
| `brand/haca-teamspace-lockup.png` (1203×128) | `lockup` | Mark + wordmark on light surfaces: header from 640px, mobile menu, sign-in / forgot / reset, Set password, report print views, emails |
| `brand/haca-teamspace-lockup-white.png` | `lockupWhite` | `<BrandLogo invert />` on dark surfaces |
| `brand/mark.svg` (= `favicon.svg`) | `mark` | `<BrandLogo variant="mark" />`: header below 640px |
| `brand/mark-inverted.svg` | `markInverted` | `<BrandLogo variant="mark" invert />` |
| `brand/haca-teamspace-logo.png`, `-logo-white.png` (1035×128) | `logo`, `logoWhite` | Wordmark only, no mark. Kept for layouts where the mark already shows; not used in the app today |
| `favicon.ico` (16/32/48), `favicon.svg`, `favicon-32.png`, `favicon-16.png` | — | Browser tab (`index.html`) |
| `apple-touch-icon.png` (180×180, opaque) | — | iPhone and iPad home screen |
| `icon-192.png`, `icon-512.png` (transparent corners), `icon-512-maskable.png` (full bleed, mark inside the 40% safe zone) | — | `site.webmanifest`: Chrome / Edge install, Android home screen |

- **`<BrandLogo>`** (`components/brand/BrandLogo.tsx`): `variant` `full` (lockup) or `mark`; `size` xs 20 / sm 24 / md 32 / lg 48 px tall; `invert` swaps to the `-white` / `mark-inverted` file (no CSS filter). It sets `width` and `height`, so the box is reserved before the file loads.
- **Header:** the mark below 640px, the lockup at `xs` (20px tall, 188px wide) from 640px, inside the 44px home link. The mobile menu keeps `sm` (24px).
- **Cache busting:** the icon links in `index.html` and the icon `src`s in `site.webmanifest` end in `?v=2`; raise it when the icon files change. The manifest link is `?v=3` (raised for the app name); raise it when the manifest changes.
- **Installed app name:** `BRAND.appName` = "Team-Space": manifest `name` and `short_name`, `application-name`, `apple-mobile-web-app-title`, and the installed window title (`usePageTitle`: "<Page> · Team-Space" when `display-mode: standalone` or iOS `navigator.standalone`; "<Page> · HACA Team-Space" in a browser tab). Page `<title>`, emails, sign-in and exports keep `BRAND.name` / `fullName`.
- **Tests:** `__tests__/BrandIcons.test.ts` checks the exact `<head>` links, the manifest (sizes read from the PNG headers), the ICO frames and that the removed files stay gone; `BrandLogo.test.tsx` checks the files per variant.

---

## 6. Screens and workspaces (current rules)

### 6.1 Admin user management (`/team`, `/team/:id`)
- `/team`: admin-only **Invite user** (creates the account; no email is sent — the person sets a password with "Forgot password?").
- `/team/:id` (admin, someone else's profile): **Change role** (two-step, shows current and new role), **Reset password** (blocks sign-in until a new password is set; existing sessions continue), **Force logout** (ends all sessions), plus Suspend/Reactivate, Edit Profile (registered email), Reassign Steps and Edit Operational Details.
- Account actions are hidden on the admin's own profile.
- `/admin/access-requests`: approve, reject or ask for more info on access requests.

### 6.2 Work Detail (`/work/:id`)
Light page. One primary action at a time in the action bar. Request Rework and Approve open dialogs. Approval requires a 1–5 star rating; revision requests use the 7 canonical root causes from `@mmp/shared` (`CANONICAL_REVISION_ROOT_CAUSES`). The rating card is a light card with an ink heading.

### 6.3 Review Hub (`/feedback`) and plan approval
`/feedback` is the Review Hub (`pages/feedback/ReviewHubPage.tsx`, on `GET /api/review-hub/v2`). Its tabs come from the API in two groups, "to do" and "follow" (things waiting on someone else), each with a count; the menu badge is the `/v2/counts` total. Plan approvals open the plan grid in review mode. `/feedback/legacy` redirects to `/feedback`. The Classify Root Cause dialog offers only the 7 canonical causes; legacy values on saved flags are shown as stored and are never rewritten.

### 6.4 Review Studio (`/feedback/review-studio`, `/work/:id/review`)
Light shell (header, sidebar, decision bar) around a dark neutral media stage. The decision bar requires a 1–5 star rating before Approve; Request Revision uses the 7 canonical causes. Sidebar tabs: Comments, Brief, Outputs, Versions. Comments and pins stay private between the step owner and leadership. Shoot submissions open `ShootReviewView` inside the studio.

> **6.5 and 6.6 describe built code that is locked.** `WORKSPACES_LOCKED = true` in `@mmp/shared`: every workspace route shows "This workspace is locked for now" with **Submit with a link**, and steps are submitted with links from My Work and Work Detail. Review Studio (6.4) stays open. See [WORKSPACES.md](WORKSPACES.md).

### 6.5 Writing Studio (`/work/:id/writing-studio`)
Word-style TipTap editor on a white A4 page. Light header, ribbon (tabs: Home, Insert, Script, Review, View, File), docked sidebar (Brief, Script Tools, Comments) and status bar. Below `md` the sidebar stacks under the page. Print stylesheet hides the studio chrome and prints only the A4 page. The Teleprompter keeps its own dark full-screen styling. Document links keep the editor's link class (it is stored in document HTML).

### 6.6 Production workspaces (`/work/:id/workspace`)
Light chrome, dark media stage. All four share the media player (`VideoPlayer.tsx`), clip cards and per-clip discussion (`MediaThread.tsx`).
- **Design:** copy-ready approved text with copy buttons, slide upload and ordering, dimension/size guides, upload states, designer notes.
- **Shoot:** shot list, resumable/phone-friendly uploads (choose files, record clip), clip cards with take, shot link, duration, size and 9:16 check; each clip opens a dialog with the player and its discussion thread (keyboard: the "Open {clip}" button on the thumbnail). Clip review uses **Approve Clip** and **Reshoot Needed**.
- **Edit:** tabs for Master Cut & Live Chat, Upload Cut, Raw Footage, Approved Script, Version History; pre-flight checks (9:16, ≤90s), revision checklist (each item a 44px checkbox button), cut upload states.
- **Post:** the approved master to download, an upload area, a pre-publish checklist (for example tagged handles, link sticker, cover frame), optional posting notes, and the live URL. **No caption or hashtag field and no copy action:** caption and hashtags are not built (deferred; proposed design in the [redesign summary](../ui-redesign/recommendations/redesign-summary.md) §12).
- **ShootReviewView** (Shoot review in the workspace and inside Review Studio): clip gallery, per-clip discussion, Approve Clip / Reshoot Needed, Send Back, and Approve Step with a mandatory 1–5 star rating. Its three dialogs use `useDialogFocus`.

Media controls (workspace player and Review Studio):
- Every player control is 44px and named; the video surface toggles play with Enter/Space as well as click.
- Timeline comment markers keep their 10px dot with a 24px hit area (44px would overlap the seek bar and each other). Each marker is named (author, timecode, text), and a **Timecoded comments** list under the controls gives 44px buttons that seek to each comment.
- Image pins keep their 28px look with a 44px hit area and a full name. Pins are placed by clicking the image; **Add pin at centre** is the keyboard path to the same pin form.
- Timecodes, pin coordinates and media appearance are unchanged by styling.

### 6.7 Dashboard (`/dashboard`, leadership)
`pages/dashboard/DashboardPage.tsx` on `GET /api/dashboard/v2` (the reports engine's rules). Workers are sent to My Work (`/my-work`), which is not month-based.
- **One month at a time** (Phase DM). `?month=YYYY-MM` in the URL; without it (a fresh visit) the current month in Asia/Kolkata, so the view moves on by itself on the 1st. Next month is the latest allowed; the API answers 400 for a bad or later month. Works with the Calendar filter (`?calendar=`).
- **An item's month** is the IST month of its plan's `periodStart` (monthly, individual and project plans alike); a row with no plan uses its posting date (else its publish date); a row with neither counts as the current month.
- **Header:** the subtitle "What is happening in January 2027"; the month switcher next to the Calendar filter: ‹ (previous month), the month name, › (disabled at next month), and **This month** when another month is shown. Every button is 44 px and named ("Previous month, December 2026").
- **Scoped to the month:** the five cards and their list drawers, Needs attention (plan approvals, edit, delete and move requests by their plan's month; a request with no plan and access requests always show), In progress, Coming up, Just completed and Posting today. **Not scoped:** the step-limit line and Workload.
- **Planned work** (between the notes line and Needs attention; `pages/dashboard/parts/PlannedWork.tsx`): `plannedWork` on the dashboard response, the works going live in the month by their IST posting day (rows submitted, sent back or approved; no drafts; carried-over steps not included; unlike `planned`, counted by go-live month, not plan month). Status from `plannedWorkStatus` in `@mmp/shared`: Done (Post posted, or the last step approved when there is no Post), In progress (any step started), Not done; skipped steps ignored. Totals per status. One column per day (three tiles, "+n" past three, weekends hatched, today and the selected day in ink) when every day fits at 30 px in the dashboard area, else a 7-column month grid starting Monday. The first selected day: today, else the first day with work, else the 1st; a day lists its works, and a work opens the work panel. A title that is only a link reads "Untitled design" or "Untitled work". Same for every role, Viewer included. Styled with the app's ui tokens (`--ds-*` in `index.css` point at them; only the status colours and the hatch are its own).
- **Card heads and long lists:** Planned work, Needs attention, In progress, Coming up and Just completed share one head: the 18 px bold section title (`text-ds-section`) and the same padding (24 px; 16 px on phones). Needs attention shows its count in a lime badge beside the title; In progress ("N steps"), Coming up ("Next 3 days") and Just completed ("N today", "N yesterday") show their notes as inset chips on the right. Each In progress stage shows its count in a badge beside its name (ink when it has steps, grey at 0); an empty stage shows a dashed "None" box. Long lists scroll inside their card, never the page, with a thin scrollbar in the app's ink (`.ds-scroll`): Needs attention up to 420 px, each In progress column 360 px, Coming up and Just completed 360 px each. Every item stays in the list; the counts in the heads give the totals.
- **The notes line** under the cards keeps a 44 px height in every month (no layout shift): "No work planned for January 2027 yet." when the month has no planned rows (submitted, sent back or approved); in the current month "N unfinished from earlier months · View" when N > 0; the step-limit line (people with `people.view`).
- **View** opens the Work list at `/work?carriedOver=YYYY-MM` (plus `&calendar=` when filtered): exactly the steps counted (open, not skipped, on approved rows of earlier months; one shared query, `reports/monthScope.js`). The Work list shows "Unfinished from earlier months" with **Clear**.
- Refreshes every 60 s, on window focus and on a new notification, keeping the previous figures on screen. Names only; never contact details; read-only roles see the same month with every attention item marked read-only.

---

## 7. Mobile standards (down to 360px)

Target widths: phones 360, 390 and 414px; tablet 768px; small laptop 1024px. Desktop (1440px) must not change, so every mobile rule is either inside a `max-width` query, a `(pointer: coarse)` / `(hover: none)` query, a below-`sm`/below-`lg` class, or resolves to the desktop value on desktop (`dvh` equals `vh` there and the safe-area insets are 0). The global rules live at the end of `src/index.css` ("Mobile foundation").

Breakpoints are Tailwind's: `sm` 640, `md` 768, `lg` 1024, `xl` 1280. Use them, not new ones (the one exception is the header chat icon at `min-[390px]`).

1. **Viewport.** `width=device-width, initial-scale=1, viewport-fit=cover`. Never block pinch-zoom (no `maximum-scale` or `user-scalable=no`).
2. **No zoom on focus.** Inputs, selects and textareas are 16px below 768px (global rule; do not fight it with `!text-xs`).
3. **Readable text.** Nothing under 12px below 1024px (`text-[9px]`–`text-[11px]` are raised globally). Chart tick labels are the exception.
4. **Full height.** `h-screen`/`min-h-screen` resolve to `100dvh` where supported. For calc heights write both: `h-[calc(100vh-136px)] supports-[height:100dvh]:h-[calc(100dvh-136px)]`.
5. **Safe areas.** The header pads `env(safe-area-inset-top/left/right)`, the body pads the bottom inset, and fixed footers, toasts, drawers and sheets add the inset they touch.
6. **No sideways page scroll.** No fixed widths or `min-w-*` wider than the screen; long words, emails and links wrap below 1024px (`overflow-wrap: anywhere`); a select next to a label is `min-w-0 flex-1 sm:flex-none`. A wide thing (a grid table, a print-size chart) scrolls inside its own `overflow-x-auto` box, never the page.
7. **Side padding.** 16px on phones (`px-4`), as the shell already does.
8. **Menu.** Below 1024px the sidebar is a slide-in drawer (`data-testid="mobile-nav-drawer"`): backdrop, close button, Esc, closes on navigation, locks page scroll. It is rendered outside the header (the header is transformed, which would trap a fixed child).
9. **Header.** Fits 360px. Menu, search, chat and notification buttons are 44px; below 390px chat is reached from the drawer. Popovers anchored in the header open full width under it on phones (`fixed inset-x-3 sm:absolute`).
10. **Dialogs are sheets on phones.** Any centred dialog on a `.fixed.inset-0.ui-scrim.justify-center` backdrop becomes full screen below 640px with its own scroll; a heading row at the top and the last row of two or more buttons stick in view. Keep that markup shape (backdrop > panel > … > button row) so new dialogs get it for free. Full-screen overlays never take a parent's `space-y-*` margin. Side drawers (`.ui-drawer`) are `w-full max-w-*`, so they fill a phone.
11. **Tables.** Below 768px a list is a list of cards (the plan grid has its own phone card view). Where a table must stay a table it scrolls inside its own container.
12. **Tabs and filters.** `[role=tablist]` and `.ui-tabs` scroll sideways inside their bar on phones; tab labels do not wrap.
13. **Popovers and menus** open within the screen and are large enough to tap.
14. **Toasts** are full width with 16px side padding above the home bar on phones.
15. **Touch targets.** 44×44 on touch screens (see 3.1 for the media-marker exception). `.ui-icon-btn`, `.ui-tab` and calendar chips get it globally under `(pointer: coarse)`; for other compact controls add `[@media(pointer:coarse)]:min-h-[44px]` (or `:h-11`) so a mouse keeps the compact size. Grow the padding, not the icon. A row whose link has an `after:absolute after:inset-0` overlay counts as one large target.
16. **Charts** use `ResponsiveContainer` on screen; legends wrap below. Print layouts keep their fixed size inside a scrolling box.
17. **Cards and grids.** One column on phones, two on tablets, as many as before on desktop.
18. **No hover-only actions.** Anything revealed on hover is also visible on touch: add `[@media(hover:none)]:opacity-100` next to `opacity-0 group-hover:opacity-100`, or make the row focusable (`tabIndex={-1}`) so a tap shows `group-focus-within` actions. Do not use `[@media(hover:hover)]:opacity-0`: Tailwind orders media variants after `group-hover`, which hides the action on desktop hover.
19. **The Calendar** opens on the agenda list on phones; Month is one tap away.
20. No presence indicators in content (no online dots or typing indicators); the admin Live Status page is the one exception.

### Mobile check (run before shipping layout changes)

`apps/web/scripts/mobile-check.mjs` signs in as each account you give it and visits every route the role can see at 360, 390 and 768px. It fails on sideways page scroll, an element wider than the screen, an input under 16px below 768px, or a console error, and reports touch targets under 44px (add `--strict-taps` to fail on those too). It uses a globally installed Puppeteer (`npm i -g puppeteer`), so nothing is added to `package.json`.

Run it only against a test API and a disposable database, never port 8080:

```bash
# web on :5199 proxied to a TEST API, both already running
MOBILE_CHECK_BASE=http://127.0.0.1:5199 \
MOBILE_CHECK_ACCOUNTS="admin=admin@example.invalid,sm=sm@example.invalid,worker=writer@example.invalid" \
MOBILE_CHECK_PASSWORD='<test password>' \
node apps/web/scripts/mobile-check.mjs ./mobile-check-out --widths=360,390,768
```

Add `--shots=390,1440` to save screenshots, `--only=/my-work,@work` to check a few routes (`@work` is the first work item, `@team` the first person).

### Real-device check (iPhone Safari and Android Chrome)

1. Start the API as usual, then the web dev server on the local network: `cd apps/web && npm run dev -- --host`. Vite prints a Network URL such as `http://192.168.1.20:5173`.
2. The API checks the page's origin: add that Network URL to the API's `FRONTEND_URL` (comma-separated if your setup allows several) and restart the API. If sign-in fails with a CORS error, this is the cause.
3. With the phone on the same Wi-Fi, open the Network URL and check: login, My Work, Work Detail, Review Studio, Calendar upload, Chat and Settings. Tap into a field on each (no zoom-in), rotate once, and check nothing sits under the notch or the home bar.

---

## 8. Facts that replaced older statements in this file

- FullCalendar is **not** installed; the Creative Calendar uses the app's own grid.
- Status colours come from the web classes and `src/lib/statusTone.ts`, not from `@mmp/shared`.
- Glass values are the current ones in section 2 (the old 0.75/0.82/0.95 white values and lift-on-hover are gone).
- There is no app footer.
- `PipelineStepper` is on Work Detail, not on My Work cards.
- There is no separate Admin Users screen; admin user actions are on `/team` and `/team/:id`.
- Workload bands are step counts (Available / Busy / Over); the old percentage bands (<65 %, 65–85 %, >85 %) are gone from the screens.
- The role classes cover all 8 roles; `.role-team-member` no longer exists.
- The Post workspace has no caption or hashtag copy (not built).
