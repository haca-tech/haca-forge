# Calendar plan rules — audit (read-only)

## 0. Applied: creation uses 10 rules only (2026-12-30)

The audit below is kept as it was written. The FINAL DECISION brief has since been applied to **creating** a calendar (all 5 calendars, monthly and individual plans; typing, paste, upload, save, submit and resubmit).

**Hidden error (F1), cause and fix.**
- **Cause:** in the January file, Publish Time in grid rows 19 and 20 is an Excel time cell. `cellText` turned it into `1899-12-30`, which failed the 24-hour time rule on `publishTime`. That field has no grid column and no panel field, so the row showed "Needs fixes" with no message.
- **Why it seemed to stay red:** the status was recalculated after every edit, but the bad value was kept in the saved working copy, so it came back every time the page was opened. There was no stale stored status.
- **Fix:** `cellTime` reads time cells as HH:mm with no IST/UTC shift. An empty or invalid publish time becomes 18:00, and there is no publish-time rule any more.

**The only rules that can mark a row red or block save/submit** (`PLAN_ROW_MESSAGES` in `shared/planRows.ts`):

| # | Rule | Message |
|---|---|---|
| 1 | Posting date selected and real | Select a valid posting date. |
| 2 | Posting date not in the past (today allowed, India time) | The posting date is in the past. |
| 3 | Topic filled in | Enter a topic. |
| 4 | Type selected; "Other" needs a step | Select a type. / Select at least one step. |
| 5 | Workflow fits the type | Select a workflow for this type. |
| 6 | Every step has an owner (empty owners filled first; a step nobody on the calendar can own, Post included, is allowed with no message) | Select an owner for STEP. |
| 7 | Owner is one active worker | NAME is not an active worker. Select someone else. / Select the owner from the list. |
| 8 | Every step has a real deadline (empty deadlines filled first) | Select a valid deadline for STEP. |
| 9 | Step deadline not in the past (skipped when rule 2 shows) | The STEP deadline is in the past. |
| 10 | Not a duplicate: same posting date, topic (any case) and type as another row in the plan. The later row in grid order is marked on Topic, N is the grid's row number. Not checked on approved-row edit requests. | This is a duplicate of row N. |

**Removed from creation:**
- 17, 22, 23, 26, 27, 29, 30, 39, 40, 65 and 79–85.
- Every warning, the "Needs attention" block, the stale-deadline banner, the "N missing" and over-limit chips, and the "tight deadline" quick fix.
- Step order and gaps are free, and same-day steps are allowed.
- Owners or deadlines for steps the row doesn't have are ignored and never saved.
- Unknown priority becomes Normal.

**Kept on purpose (STOP raised): 33 and 34** (owner can't do this step / can't work on this calendar).
- When a plan is approved, step creation drops a planned owner who fails these checks, so the worker would never get the step.
- They show on the owner cell, so a red row still always shows its message.

**Also kept:** the unsafe-link check (31, only when a link was entered), the plan and month checks (45, 46, 54–57), the two-tab conflict check (43), the DB required fields, the locks, and the approval side.

**How errors show now:**
- A row is red only when a message is visible on it. The same list drives the colour and the messages.
- Messages show under the exact cell in Detailed view, in the "Team & deadlines" cell in Simple view, and in the row panel.
- Saved draft and sent-back rows are checked again when opened.
- A failed save, submit or resubmit lists "Row N · Column: message"; clicking a line goes to the cell.
- Submit checks only draft and sent-back rows. Resubmit uses the same rules. Submit and resubmit compare against all the plan's rows for duplicates.

**Upload and paste:**
- "Script/Shoot/Edit Done Date" and "… Deadline" headers become step deadlines. On design types, Script becomes Content and Edit becomes Design.
- File and manager dates are never replaced.
- One neutral note lists the columns that were not used.

**Found while checking, and fixed:**
- **Live check ignored picked steps:** it ignored the steps picked for "Other" rows and checked them with the default steps.
- **Approved-row edit requests:** an edit (e.g. a topic rename) was refused with "Select an owner for …" when the stored step plan had no entry for a step. A step left empty now counts as unchanged.
- **Key collision after reopening:** after a page reload, a row restored from the working copy with key `new-1` shared the key of the fresh empty line. The empty line showed that row's messages, and one restored row disappeared from the grid. New-line keys are now unique across page loads.

**Behaviour changes to note:**
- **Rule 6 exception widened (your decision, 2026-12-30):** a step nobody on the calendar can own waits unowned with no message, as Post already did. The "needs an owner" alert handles it after approval.
- **Individual plans:** empty owners and deadlines are filled at submit.
- **Approved-row edit requests:** these use the same validator, so they follow the same rules (except the duplicate rule).
- **Correction to item 90 of the earlier chat list of rules:** owner emails in the old template are resolved to the right person, so that item was wrong.

**January file in the demo app (today = 29 Dec 2026):**
- 27 rows uploaded, 0 red.
- 27 saved and submitted.
- Every posting date and every Script/Shoot/Edit date from the file was kept as the step deadline, and every step got an owner.

---

Date: 2026-12-29. Nothing was fixed, changed or removed in the code. No database was written to or connected to.

Test file: `Calendar Plan - HACA Tech School January 2027 (FINAL).xlsx` (27 rows: 19 Reels, 8 Static Posts; sheet "Untitled"). It was not at `./january-2027.xlsx`; the copy in the user's Downloads folder was used.

How the file was checked: the real API parser (`parseBufferToGridInput`, with no database connection) turned the file into cells. Then the real browser live check (`checkWorkingRows`, which calls the shared `parseGridRow`, `buildRowStagePlan`, `suggestOwners` and `validatePlanRows`) ran on those cells with an in-memory team. "Today" was 2026-12-29 unless a row says otherwise. The temporary scripts were deleted afterwards.

Short answer: in this file, **"Needs fixes" has one real cause**. Rows 20 and 21 have a Publish Time typed as an Excel time. The parser turns it into the text `1899-12-30`, which fails the 24-hour time rule. The user cannot see or fix that error anywhere in the UI. Two more false errors appear in normal use: uploading after the month has started, and submitting a plan with rows that are already approved.

---

## 1. Flow map

Paths: `shared` = `packages/shared/src`, `api` = `apps/api/src/modules/calendar`, `web` = `apps/web/src/pages/calendar`.

### 1a. Upload an Excel/CSV file (working copy)

| Step | Where |
|---|---|
| UI: Upload button | `web/plan-grid/useWorkingCopy.ts:259` → `POST /api/calendar-plans/working-copy/upload?calendar&month` |
| Route + file limit (10 MB, memory, no type filter) | `api/plan.routes.js:17-20`, `:82` |
| Controller | `api/plan.controller.js:340` |
| Service: permission, calendar, month | `api/workingCopy.service.js:25-27`, `:96` |
| File → rows | `api/planGrid.service.js:1149` `fileToGridRows` → `api/import.service.js:286` `parseBufferToGridInput` |
| xlsx vs CSV guess | `api/import.service.js:211` `looksLikeCsv` |
| Cell text (dates → `YYYY-MM-DD`) | `api/import.service.js:232-244` `cellText` |
| Headers → columns | `shared/index.ts:4018` `HEADER_TO_COLUMN`, `:4037` `isNewPlanLayout` |
| Stored | Working copy (`ImportDraft`), **cells only, no status** (`api/workingCopy.service.js:47-53` limits: 500 rows, unique keys, size) |
| Status shown ("Ready" / "Warning" / "Needs fixes") | Computed **in the browser only**: `web/plan-grid/liveCheck.ts:177`, badge `web/plan-grid/PlanGrid.tsx:366-372` |

### 1b. Save ready rows (working copy → draft plan rows)

| Step | Where |
|---|---|
| UI: "Save ready" | `web/plan-grid/useWorkingCopy.ts:271` → `POST /working-copy/save-ready` |
| Service | `api/workingCopy.service.js:113` `saveReadyRows` → `api/planGrid.service.js:845` `saveGridRows` |
| Who may save | SM Manager only (`editsPlans`), `api/planGrid.service.js:848` |
| Parse row | `shared/planRows.ts:489` `parseGridRow` (via `planGrid.service.js:936`) |
| Auto-fill owners and deadlines | `api/planGrid.service.js:943-956`, `api/autofill.service.js` |
| Post owner forced to a poster | `api/planGrid.service.js:961-967` |
| Validate (draft) | `api/validation.js:18` → `shared/planRows.ts:812` `validatePlanRows` (`isSubmitting: false`) at `planGrid.service.js:1012` |
| Stored | `ContentPiece` rows (`rowStatus: draft`); a draft plan is created on the first valid row |

### 1c. Manual add / edit in the grid

| Step | Where |
|---|---|
| UI: typing in the grid | live check `web/plan-grid/liveCheck.ts`; save `web/plan-grid/PlanGrid.tsx:582` → `POST /grid/rows` |
| Service | same as 1b (`saveGridRows`) |
| Older "add rows" API | `api/plan.service.js:574` `addRowsToPlan` (validate, draft) |
| Edit one saved row | `PATCH /:id/rows/:rowId` → `api/plan.service.js:781` `updateRow` (submitted rows locked, approved rows → edit request) |

### 1d. Individual plan (one piece of work)

Same grid and save path. Differences in `shared/planRows.ts`: exactly one row at submit (`:820`), every step needs an owner at submit (`:898-913`). Submit uses the plan submit endpoint. On submit, the deadlines are kept as saved: they are not spread again from today (`api/plan.service.js:1152-1155`).

### 1e. Submit plan / resubmit row

| Step | Where |
|---|---|
| UI: "Submit plan" | `web/plan-grid/PlanGrid.tsx:855`, `web/PlansTab.tsx:744` → `POST /:id/submit` |
| Service | `api/plan.service.js:1091` `submitPlan`: re-spreads past auto deadlines (`:1152-1165`), default poster (`:1167-1176`), **reads every row of the plan** (`:1183`), validates with `isSubmitting: true` (`:1191`), blocks with `PLAN_SUBMISSION_BLOCKED` (`:1197-1205`) |
| UI: "Resubmit row" | `web/plan-grid/PlanGrid.tsx:1043`, `web/PlansTab.tsx:886` → `POST /:id/rows/:rowId/submit` |
| Service | `api/plan.service.js:1021` `submitRow`: **no validation at all**, only "not approved" (`:1034-1039`) and the brief auto-fill |

### 1f. Approve / request changes

| Step | Where |
|---|---|
| UI | `web/plan-review/PlanReviewMode.tsx:517` (approve), `:529` (send back); grid `web/plan-grid/PlanGrid.tsx:873` |
| Route + Zod | `POST /:id/review`, `calendarPlanReviewSchema` `shared/index.ts:2385` (each change needs a comment) |
| Service | `api/plan.service.js:1513` `reviewPlan`: no self-approval (`:1565`), rows must be waiting (`:1576-1619`), not already decided (`:1665`). **No row rules run again.** |
| After approval | `api/plan.service.js:1405` `generateStagesForApprovedRow` makes the work items |

---

## 2. Rules table

Kinds: **E** = blocks (error), **W** = warns only. Layers: S = shared rule (browser and API), A = API only, M = database model, U = web UI only.

| ID | Field | Rule | Applies to | When | E/W | Current message | Layer | file:line | Suggestion |
|---|---|---|---|---|---|---|---|---|---|
| R01 | file | Max 10 MB | upload | upload | E | (multer error) | A | `api/plan.routes.js:19` | KEEP |
| R02 | file | Not a zip → read as CSV; unreadable file fails | upload | upload | E | file could not be read | A | `api/import.service.js:211-261` | KEEP |
| R03 | rows | At most 500 rows | working copy, grid | save | E | "A working copy holds at most 500 rows." | A | `api/workingCopy.service.js:48`, `planGrid.service.js` `GRID_MAX_ROWS` | KEEP |
| R04 | Done Date / Status columns | Read-only columns are dropped silently | upload | parse | — (silent) | none | S | `shared/planRows.ts:495-496`, `shared/index.ts:3964` | CHANGE: use them as planned deadlines (see F2), or at least say "ignored" |
| R05 | postingDate | Must parse (ISO, "2 Nov 2026", d/m/y …) | all rows | live, save, submit | E | "Posting Date (F) is required." / parse message | S | `shared/planRows.ts:500-510`, `:836`; `shared/index.ts:4176` | KEEP |
| R06 | topic | At least 2 characters | all rows | live, save | E | "Topic is required." | S | `shared/planRows.ts:512`, `:837` | KEEP |
| R07 | type | Required and one of 15 types (aliases OK) | all rows | live, save | E | "Deliverable type is required." / "Type "X" is not one of the 15 …" | S | `shared/planRows.ts:514-523`, `:838`, `:846`; `shared/index.ts:4252` | KEEP |
| R08 | workflow | Must fit the type (Reel: Full / Shoot + Edit / Edit only; design types: With content / Design only) | all rows | live, save | E | "Unknown workflow" / "X can't use …" | S | `shared/planRows.ts:532-552`; `shared/index.ts:2047`, `:2103` | KEEP |
| R09 | owners | A name for a step the row does not have | all rows | live, save | E | "This row has no X step." | S | `shared/planRows.ts:575-608` | KEEP |
| R10 | deadlines | A deadline for a step the row does not have | all rows | live, save | E | "This row has no X step." | S | `shared/planRows.ts:610-625` | KEEP, but map Script→Content and Edit→Design for design rows when reading Done Dates (F2) |
| R11 | publishTime | `HH:MM` 24-hour, default 18:00 | all rows | live, save | E | "Use 24-hour time, e.g. 18:00." | S | `shared/planRows.ts:626-627` | CHANGE: accept Excel times in the parser (F1); MAKE WARNING + default 18:00 when unreadable |
| R12 | priority | Normal or Urgent | all rows | live, save, edit | E | "Priority must be Normal or Urgent." | S, A | `shared/planRows.ts:629-633`; `api/plan.service.js:~865` | KEEP |
| R13 | priority (model) | enum Normal/Urgent/High/Medium/Low | stored rows | DB save | E | Mongoose error | M | `api/contentPiece.model.js:57` | CHANGE: model allows 5 values, rules allow 2 (conflict C5) |
| R14 | rows | Plan has at least one row | plan | submit | E | "Add at least one row" | S, A | `shared/planRows.ts:817`; `api/plan.service.js:1183-1189` | KEEP (it is checked twice; harmless) |
| R15 | rows | Individual plan has exactly one row | individual | submit | E | "An individual plan must contain exactly one row (found N)." | S | `shared/planRows.ts:820` | KEEP |
| R16 | brief | Required at submit (falls back to remarks, link, "Brief for <topic>") | all rows | submit | E | "Brief is required before submitting for review." | S | `shared/planRows.ts:841-842` | KEEP (cannot really fail: the fallback always fills it) |
| R17 | postingDate | Before today | all rows **including approved** | live, save, submit | E | "Posting date D is in the past." | S | `shared/planRows.ts:850-851` | CHANGE: skip rows already approved/submitted; at upload treat as error only for new rows (F3, F4) |
| R18 | postingDate | Outside the plan period | all rows | live, save, submit | W | (outside period message) | S | `shared/planRows.ts:853-855` | KEEP |
| R19 | duplicate | Same date + topic + type | all rows | live, save, submit | E | duplicate row message | S | `shared/planRows.ts:857-861` | KEEP |
| R20 | sourceVideoLink | Reel "Edit only" needs a source video link | Reel edit_only | live, save | E | source video link message | S | `shared/planRows.ts:864-867`; `shared/index.ts:2119` | KEEP |
| R21 | postingOwner | No posting owner while a poster exists | postable types | live, save, submit | E | MISSING_POSTING_OWNER | S | `shared/planRows.ts:871-881` | KEEP (autofill and save fill it, `api/planGrid.service.js:961-967`) |
| R22 | postingOwner | Nobody in the team can post | postable types | live, save, submit | W | NO_ACTIVE_POSTER | S | `shared/planRows.ts:871-881` | KEEP, show once per plan, not once per row (27 copies in the test) |
| R23 | schedule | Not enough days between today and posting for the full offsets | all rows | live, save, submit | W | TIGHT_SCHEDULE | S | `shared/planRows.ts:884-895` | KEEP |
| R24 | owners | Every step needs an owner | individual | submit | E | missing owner message | S | `shared/planRows.ts:898-913` | KEEP |
| R25 | deadline | Before today | every step | live, save, submit | E | past deadline message | S | `shared/planRows.ts:915-926` | KEEP for draft; at submit only for rows not yet approved (F4) |
| R26 | deadline | After the posting date | every step | live, save, submit | E | after posting message | S | `shared/planRows.ts:915-926` | KEEP |
| R27 | deadline | Earlier than the previous step (same day is allowed) | every step | live, save, submit | E | order message | S | `shared/planRows.ts:915-926` | KEEP |
| R28 | owner | Owner inactive or not allowed for that step | every step | live, save, submit | E | inactive/invalid owner message | S | `shared/planRows.ts:928-936`; `apps/api/src/modules/workItems/ownerRule.js:68` | KEEP |
| R29 | buffer | Creation buffer below 1 day | all rows | live, save, submit | W | says "on or after F-1" | S | `shared/planRows.ts:945-948` | CHANGE: message and condition disagree (C3) |
| R30 | workload | A person has too much work that week | each owner | live, save, submit | W | WORKLOAD_SATURATION (field `row`) | S | `shared/planRows.ts:952-969` | CHANGE: one summary per person, not one per row (50 copies in the test) |
| R31 | auto deadlines | Offsets back from posting (Reel Script 8 / Shoot 5 / Edit 2; design Content 5 / Design 2), never before today | rows with no deadlines | autofill, submit | — | none | S, A | `shared/planRows.ts:243-255`; `shared/index.ts:2128`; `api/plan.service.js:1152-1165` | KEEP |
| R32 | permission | Only SM Manager saves rows; approvers/Admin get 403 | grid, working copy | save | E | "Only the SM Manager edits plan rows. …" | A | `api/planGrid.service.js:848`; `api/workingCopy.service.js:115` | KEEP |
| R33 | permission | `calendar.plan` for working copy; `calendar.approve` for decisions | routes | any | E | 403 | A | `api/plan.routes.js:76-83`, `:113`, `:143` | KEEP |
| R34 | calendar / month | Known calendar, month `YYYY-MM` | working copy | upload/save | E | "Unknown calendar" / "Month must be YYYY-MM." | A | `api/workingCopy.service.js:26-27` | KEEP |
| R35 | plan period | Exact same monthly period already exists | plan | create | E | "An active monthly plan already exists for this exact period: …" | A | `api/plan.service.js:186-250` | KEEP |
| R36 | plan period | Overlapping period | plan | create | W | OVERLAPPING_PERIOD | A | `api/plan.service.js:186-250` | KEEP |
| R37 | row lock | Submitted row: owners and dates locked | saved rows | edit | E | "This row is submitted for approval; …" | A | `api/plan.service.js:~795` | KEEP |
| R38 | row calendar | Row cannot change calendar alone | saved rows | edit | E | "Move the whole plan to change calendar" | A | `api/plan.service.js:~805` | KEEP |
| R39 | resubmit | Approved row cannot be resubmitted | saved rows | resubmit | E | "Approved rows cannot be resubmitted." | A | `api/plan.service.js:1034-1039` | KEEP |
| R40 | review | No self-approval; row must be waiting; not already decided; change needs a comment | review | approve/send back | E | SELF_DECISION / NOTHING_WAITING / ROW_ALREADY_DECIDED / "Write what should change." | A, S(Zod) | `api/plan.service.js:1565-1665`; `shared/index.ts:2385-2399` | KEEP |
| R41 | stagePlan kind | design / reel_a / reel_b / reel_c, required | stored rows | DB save | E | Mongoose error | M | `api/contentPiece.model.js:207` | KEEP |

---

## 3. Conflicts between rules or layers

| ID | Conflict | Where | Effect |
|---|---|---|---|
| C1 | Submit plan checks **every** row (approved and submitted too); resubmitting one row checks **nothing**. | `api/plan.service.js:1183-1191` vs `:1021-1060` | The same row can be blocked by "Submit plan" and pass through "Resubmit row". |
| C2 | The file has planned "Done Date" columns, but the grid marks them read-only and the parser drops them. | `shared/index.ts:3964`, `shared/planRows.ts:495-496` | The SM's schedule is replaced by automatic dates with no notice (row 24: file Script 7 Jan → app 18 Jan). |
| C3 | TIGHT_CREATION_BUFFER fires when the buffer is below 1 day, but the message says "on or after F-1". | `shared/planRows.ts:945-948` | The message does not match when it appears. |
| C4 | Server error list vs browser display: the row panel reads only server errors; the error summary hides working-copy rows. | `web/plan-grid/PlanGridRowPanel.tsx:339`, `web/plan-grid/PlanGrid.tsx:1557` | Live errors on uploaded rows have no visible text. |
| C5 | Priority: rules allow Normal/Urgent; the model allows also High/Medium/Low. | `shared/planRows.ts:629-633` vs `api/contentPiece.model.js:57` | Old data can hold values the editor now rejects. |
| C6 | Publish Time is read from the file and validated, but there is no Publish Time column or panel field to fix it. | `web/plan-grid/columns.ts:43-60`; no publishTime input in `apps/web/src` | An error the user cannot reach. |
| C7 | Owners are optional on a draft, but a poster missing is an error only when a poster exists (else a warning). | `shared/planRows.ts:871-881` | The same row is "Needs fixes" or "Warning" depending on the team, not on the row. Acceptable, but confusing. |

---

## 4. False errors

### F1 — Publish Time typed as an Excel time (CONFIRMED: rows 20 and 21)

- **Root cause:** ExcelJS reads a time-only cell as a Date on 1899-12-30 (e.g. `1899-12-30T12:00:00Z`). `cellText` turns every Date into its day, `1899-12-30` (`api/import.service.js:232-244`). The publish time rule wants `HH:MM` (`shared/planRows.ts:626-627`) → "Use 24-hour time, e.g. 18:00."
- **Why it looks like a false error:** the user typed a valid time (12:00 and 18:00).
- **Why the user cannot fix it:** no Publish Time column in any grid view (`web/plan-grid/columns.ts:43-60`), no field in the row panel, the panel shows only server errors (`web/plan-grid/PlanGridRowPanel.tsx:339`), "next error" falls back to the Posting Date column (`web/plan-grid/PlanGrid.tsx:830-840`), and the error summary skips working-copy rows (`web/plan-grid/PlanGrid.tsx:1557`). The badge only says "Needs fixes".
- **Suggestion:** in `cellText`, turn a Date whose day is 1899-12-30 (or a cell with a time number format) into `HH:MM`. Make an unreadable time a warning that keeps 18:00. Show live errors in the panel and summary.

### F2 — Planned Done Dates silently ignored (data loss, no error)

- **Root cause:** "Script/Shoot/Edit Done Date" are read-only columns, so `parseGridRow` puts them in `ignoredCells` (`shared/planRows.ts:495-496`). Automatic deadlines are used instead (`shared/planRows.ts:243-255`).
- **Test result:** if they were used as-is, 9 rows would fail: 8× "This row has no Edit step" and 4× "This row has no Script step" (Static Posts have Content/Design, not Script/Edit). With a type-aware mapping (Static: Script→Content, Edit→Design), **0 errors**.
- **Suggestion:** read Done Date columns as planned deadlines with the type-aware mapping, and say in the upload result which columns were ignored.

### F3 — Upload after the month has started

- **Root cause:** a posting date before today is an error (`shared/planRows.ts:850-851`).
- **Test result (today = 3 Jan 2027):** rows 2 and 3 (1 and 2 Jan) become "Needs fixes"; the file did not change.
- **Suggestion:** keep it an error only for rows that would create new work, with a clear "move or remove" action; or warn and let the SM drop those rows on save.

### F4 — Submit plan re-checks rows that are already approved or submitted

- **Root cause:** `submitPlan` loads every row of the plan (`api/plan.service.js:1183`) and runs all rules against today (`:1191`). Approved rows with a past posting date or past deadline now fail R17/R25.
- **Effect:** mid-month, adding one new draft row and pressing "Submit plan" is blocked by old approved rows. The UI shows one long joined message "Cannot submit plan: …; …" (`api/plan.service.js:1197-1199`, shown by `reportError` at `web/plan-grid/PlanGrid.tsx:855-861`) with no link to the rows.
- **Suggestion:** validate only rows in `draft` / `changes_requested`; return the per-row list to the grid.

### F5 — Saved deadlines go stale before submit

- **Root cause:** deadlines are checked against "today" at submit (`shared/planRows.ts:915-926`). Auto deadlines are re-spread (`api/plan.service.js:1152-1165`), but **manual** deadlines and **individual** plans are not, so they become "in the past".
- **Suggestion:** at submit, show these as one clear list per row ("deadline passed — pick a new date") instead of a joined message.

### Not a cause (rejected)

| Suspect | Verdict | Evidence |
|---|---|---|
| S1 owners missing | Rejected | Owners are optional on a draft; autofill fills them (`api/planGrid.service.js:943-967`). Required only for individual plans at submit (`shared/planRows.ts:898-913`). |
| S2 deadlines tighter than the offsets | Rejected | No such rule. Offsets are only used to make automatic dates. |
| S3 same-day steps | Rejected | Only "earlier than the previous step" is an error; equal is allowed (`shared/planRows.ts:915-926`). |
| S4 Done Dates treated as deadlines | Rejected as an error cause; see F2 (they are dropped). |
| S5 Done Dates treated as completion | Rejected; dropped silently (F2). |
| S6 workflow names not accepted | Rejected: all four used in the file are valid for their types. |
| S7 Script required for "Shoot + Edit" / "Design only" | Rejected: the steps come from the workflow. |
| S8 date/time conversion | **Confirmed for times** (F1). Whole-day dates have no IST/UTC shift: ExcelJS gives UTC midnight and `cellText` uses that day. |
| S9 duplicate rows on 22 Jan | Rejected: duplicates need the same topic too; the two topics differ. |
| S10 deadlines outside the plan month | Rejected: no such rule; only "before today" and "after posting". |

### Noise that hides real problems

- 50 WORKLOAD_SATURATION warnings on field `row` (no cell to point at) — R30.
- 27 NO_ACTIVE_POSTER warnings when no poster is in the team — R22.
- Simple view's team cell shows "Set automatically when saved" and no errors for unsaved rows (`web/plan-grid/PlanGrid.tsx` `renderTeam`).

---

## 5. Per-row result (team: writer, cinematographer, video editor, graphic designer, SM Manager as poster; today 2026-12-29)

All dates are 2026/2027 `MM-DD`. "Workload" = WORKLOAD_SATURATION warning. Row = Excel row.

| Row | Posting | Type / workflow | Done dates in file (Script/Shoot/Edit) | Deadlines the app used | Status | Error | Warnings | Status if today = 3 Jan 2027 |
|---|---|---|---|---|---|---|---|---|
| 2 | 01-01 | Reel / Full | 12-30/12-30/12-31 | Script 12-29, Shoot 12-29, Edit 12-30, Post 01-01 | Ready | - | - | **Needs fixes** — posting date in the past |
| 3 | 01-02 | Static Post / Design only | -/-/01-01 | Design 12-31, Post 01-02 | Ready | - | - | **Needs fixes** — posting date in the past |
| 4 | 01-04 | Reel / Full | 01-01/01-01/01-02 | Script 12-29, Shoot 12-30, Edit 01-02, Post 01-04 | Ready | - | - | Warning |
| 5 | 01-05 | Static Post / With content | 01-02/-/01-04 | Content 12-31, Design 01-03, Post 01-05 | Ready | - | - | Ready |
| 6 | 01-06 | Static Post / Design only | -/-/01-05 | Design 01-04, Post 01-06 | Warning | - | Workload | Warning |
| 7 | 01-07 | Reel / Full | 01-05/01-05/01-06 | Script 12-30, Shoot 01-02, Edit 01-05, Post 01-07 | Warning | - | Workload | Warning |
| 8 | 01-08 | Static Post / With content | 01-06/-/01-07 | Content 01-03, Design 01-06, Post 01-08 | Warning | - | Workload | Warning |
| 9 | 01-09 | Reel / Full | 01-07/01-07/01-08 | Script 01-01, Shoot 01-04, Edit 01-07, Post 01-09 | Warning | - | Workload | Warning |
| 10 | 01-11 | Reel / Shoot + Edit | -/01-07/01-09 | Shoot 01-06, Edit 01-09, Post 01-11 | Warning | - | Workload | Warning |
| 11 | 01-12 | Reel / Full | 01-07/01-08/01-11 | Script 01-04, Shoot 01-07, Edit 01-10, Post 01-12 | Warning | - | Workload | Warning |
| 12 | 01-13 | Static Post / Design only | -/-/01-12 | Design 01-11, Post 01-13 | Warning | - | Workload | Warning |
| 13 | 01-14 | Reel / Full | 01-07/01-09/01-13 | Script 01-06, Shoot 01-09, Edit 01-12, Post 01-14 | Warning | - | Workload | Warning |
| 14 | 01-15 | Reel / Full | 01-13/01-13/01-14 | Script 01-07, Shoot 01-10, Edit 01-13, Post 01-15 | Warning | - | Workload | Warning |
| 15 | 01-16 | Reel / Full | 01-14/01-14/01-15 | Script 01-08, Shoot 01-11, Edit 01-14, Post 01-16 | Warning | - | Workload | Warning |
| 16 | 01-18 | Reel / Shoot + Edit | -/01-14/01-16 | Shoot 01-13, Edit 01-16, Post 01-18 | Warning | - | Workload | Warning |
| 17 | 01-19 | Reel / Full | 01-16/01-16/01-18 | Script 01-11, Shoot 01-14, Edit 01-17, Post 01-19 | Warning | - | Workload | Warning |
| 18 | 01-20 | Static Post / With content | 01-18/-/01-19 | Content 01-15, Design 01-18, Post 01-20 | Warning | - | Workload | Warning |
| 19 | 01-21 | Static Post / Design only | -/-/01-20 | Design 01-19, Post 01-21 | Warning | - | Workload | Warning |
| 20 | 01-22 | Static Post / With content | 01-20/-/01-21 | Content 01-17, Design 01-20, Post 01-22 | **Needs fixes** | Publish Time: "Use 24-hour time, e.g. 18:00." (file had 12:00) | Workload | **Needs fixes** — same |
| 21 | 01-22 | Reel / Full | 01-20/01-20/01-21 | Script 01-14, Shoot 01-17, Edit 01-20, Post 01-22 | **Needs fixes** | Publish Time: "Use 24-hour time, e.g. 18:00." (file had 18:00) | Workload | **Needs fixes** — same |
| 22 | 01-23 | Reel / Full | 01-21/01-21/01-22 | Script 01-15, Shoot 01-18, Edit 01-21, Post 01-23 | Warning | - | Workload | Warning |
| 23 | 01-25 | Reel / Full | 01-22/01-22/01-23 | Script 01-17, Shoot 01-20, Edit 01-23, Post 01-25 | Warning | - | Workload | Warning |
| 24 | 01-26 | Reel / Full | 01-07/01-09/01-25 | Script 01-18, Shoot 01-21, Edit 01-24, Post 01-26 | Warning | - | Workload | Warning |
| 25 | 01-27 | Reel / Shoot + Edit | -/01-23/01-25 | Shoot 01-22, Edit 01-25, Post 01-27 | Warning | - | Workload | Warning |
| 26 | 01-28 | Reel / Full | 01-25/01-25/01-27 | Script 01-20, Shoot 01-23, Edit 01-26, Post 01-28 | Warning | - | Workload | Warning |
| 27 | 01-29 | Reel / Full | 01-27/01-27/01-28 | Script 01-21, Shoot 01-24, Edit 01-27, Post 01-29 | Warning | - | Workload | Warning |
| 28 | 01-30 | Reel / Shoot + Edit | -/01-28/01-29 | Shoot 01-25, Edit 01-28, Post 01-30 | Warning | - | Workload | Warning |

### Totals per scenario

| Scenario | Ready | Warning | Needs fixes | Errors | Warnings |
|---|---|---|---|---|---|
| Team above, today 29 Dec (file as uploaded) | 4 | 21 | 2 | 2× publish time | 50× workload |
| No one in the team | 0 | 25 | 2 | 2× publish time | 27× no poster |
| Team above, today 3 Jan 2027 | 1 | 22 | 4 | 2× past posting date, 2× publish time | 55× workload, 1× tight schedule, 1× tight buffer |
| Done Dates used as deadlines, as-is | 2 | 16 | 9 | 8× "no Edit step", 4× "no Script step", 2× publish time | 48× workload |
| Done Dates used, type-aware mapping, publish time fixed | 4 | 23 | 0 | none | 48× workload |
