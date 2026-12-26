# Team-Space redesign: summary

The full summary is written in Phase C. Until then this file holds one living section, updated in every batch.

## Bugs and gaps found during the redesign

This list was found while drawing the mockups. It is a report only: no code was changed. Items marked **decided** are fixed after the redesign, in the fix phase of the implementation plan. File references are relative to the repository root. **Status** is one of: *Bug* (the code contradicts itself or the spec), *Gap* (a feature the brief or docs describe that the code does not have), *Change* (a redesign decision that changes behaviour), *Checked* (a question answered from the code, with nothing wrong), *Decision pending*.

| # | Found in | Item | Status |
|---|---|---|---|
| 1 | Batch 1 | Executive sees Calendar Plans and Tracker tabs that the server refuses | Bug |
| 2 | Batch 1 | Steps Blocked without a Blocker record (one API path, one failure path) | Bug, decided |
| 3 | Batch 2 | Caption and hashtag field and counters | Gap, decision pending |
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
| 19 | Batch 4 | No-access pages say "Page Not Found" | Decision pending |
| 20 | Batch 4 | Set password does not use the sign-in shell | Change |

### 1. Executive sees Calendar tabs the server refuses (bug)

- The Calendar menu item and `/calendar` are open to the Executive (`apps/web/src/components/Layout.tsx:534`, `apps/web/src/App.tsx:212-221`).
- The Month tab works and shows only their own items (`apps/api/src/modules/workItems/service.js:936-941`).
- The Plans tab gets 403 (`apps/api/src/modules/calendar/plan.service.js:259-264`). The Tracker tab gets 403 (`apps/api/src/modules/calendar/contentPiece.routes.js:10-14`, shown at `apps/web/src/pages/calendar/TrackerTab.tsx:107`).
- **Fix:** hide the Plans and Tracker tabs by permission (`calendar.view`), the same rule the server uses. The redesign shows the Executive the Month view only.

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

### 3. Caption and hashtag field and counters (gap, decision pending)

- The brief and the docs describe a caption with hashtags and counters, and a copy action for posting. The code has neither.
- The Writing Studio has no caption field or counter.
- The Post workspace has no caption field and no copy action (`apps/web/src/pages/work/workspaces/PostWorkspace.tsx`). The only mention is that captions are written on the Post step (`apps/web/src/pages/work/workspaces/MediaWorkspacePage.tsx:242`).
- The Batch 2 mockups do not draw them; they are marked VERIFY.
- **Decision pending:** where the caption lives (Script or Post), its limits, and whether it is reviewed.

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

### 19. No-access pages (decision pending)

- A role without access gets "Page Not Found / The requested page is not accessible or does not exist." (`apps/web/src/components/RoleBoundary.tsx`). The team API answers 404 on purpose, to hide that the page exists (`apps/api/src/modules/team/routes.js:10-19`).
- The redesign proposes a plain "not part of your role" page with links to what the person can use.
- **Decision pending:** keep hiding existence (then the not-found wording stays, in the same layout), or say it plainly.

### 20. Set password does not use the sign-in shell (change)

- `apps/web/src/pages/SetPasswordPage.tsx` draws its own card. Sign-in uses `apps/web/src/components/auth/AuthShell.tsx`.
- The redesign puts Set password, Reset and Expired link in the same light-glass shell. The copy becomes plainer ("Set your password", "Save password and continue").
