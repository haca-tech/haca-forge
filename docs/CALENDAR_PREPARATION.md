# Content Calendar Preparation: Complete Guide

How a content calendar is prepared, checked, submitted and approved in HACA Marketing OS. It covers:

- Every field, rule and validation message.
- What causes each error, and how to fix it.

Every rule here is taken from the code, so error messages are quoted word for word. To find out what an error means, search this page for its text.

**Contents**

1. [Who does what](#1-who-does-what)
2. [Calendars and who approves them](#2-calendars-and-who-approves-them)
3. [Plans: monthly and individual](#3-plans-monthly-and-individual)
4. [The preparation flow, step by step](#4-the-preparation-flow-step-by-step)
5. [Row fields](#5-row-fields)
6. [Deliverable types](#6-deliverable-types)
7. [Workflows, steps and deadlines](#7-workflows-steps-and-deadlines)
8. [Owners: who can be assigned, and auto-assign](#8-owners-who-can-be-assigned-and-auto-assign)
9. [Dates](#9-dates)
10. [The Excel template and uploading](#10-the-excel-template-and-uploading)
11. [Validation reference: errors and warnings](#11-validation-reference-errors-and-warnings)
12. [Statuses](#12-statuses)
13. [Submitting and reviewing](#13-submitting-and-reviewing)
14. [After approval](#14-after-approval)
15. [Individual work](#15-individual-work)
16. [Troubleshooting: common problems](#16-troubleshooting-common-problems)
17. [Known gaps in the app](#17-known-gaps-in-the-app)

---

## 1. Who does what

| Role | Can do on calendars |
|---|---|
| **SM Manager** | Create plans, add and edit rows, upload Excel, submit. By default, owns every **Post** step. |
| **Creative Manager** | Approves or sends back plans on every calendar **except Ads**. |
| **Marketing Growth Manager** | Approves or sends back plans on the **Ads** calendar. |
| **Admin** | Everything above, on every calendar. Also the fallback approver. |
| **Executive (worker)** | Owns production steps (Script, Content, Design, Shoot, Edit) according to their job role. Cannot see plans. |
| **Marketing Head, Production Head, Viewer** | Can view plans. |

Two fixed rules:

- **Nobody approves their own work.** A plan's creator cannot approve or send back that plan. Rows a person added or submitted are decided by another approver (error `SELF_DECISION`).
- **An SM Manager limited to some calendars** (calendar scope, set in *Access & Approvals*) can only post on those calendars.

---

## 2. Calendars and who approves them

| Calendar | Key | Approved by |
|---|---|---|
| SM Calendar | `sm` | Creative Manager |
| Sales Calendar | `sales` | Creative Manager |
| Ads Calendar | `ads` | **Marketing Growth Manager** |
| Academics & Management Calendar | `academics_management` | Creative Manager |
| Other | `other` | Creative Manager |

Admin can approve on every calendar. Admins can change who reviews, approves and posts per calendar in **Access & Approvals**; the table shows the defaults.

**A row always belongs to its plan's calendar.** You cannot move a single row to another calendar ("Move the whole plan to change calendar", `ROW_CALENDAR_CHANGE`). Move the whole plan instead.

---

## 3. Plans: monthly and individual

| | Monthly plan | Individual work |
|---|---|---|
| Purpose | The month's content calendar | One-off piece outside the monthly plan |
| Rows | Any number (up to 500 per paste or upload) | **Exactly one** (`INDIVIDUAL_PLAN_ROW_LIMIT`) |
| Period | A whole month (`YYYY-MM`) | The posting date |
| Created from | The plan grid (first saved row creates it) or *New plan* | *Add individual work* on the Calendar header, or *+ New Deliverable* on the dashboard |

- **Plan code:** `PLAN-YYYY-MM-001`, numbered in order within the month.
- **Default title:** `<Calendar name> <Month> <Year>`, e.g. *SM Calendar December 2026*.
- **One monthly plan per calendar per month.** Creating a second plan for the exact same period is blocked (`EXACT_DUPLICATE_PERIOD`: "An active monthly plan already exists for this exact period…"). A period that only overlaps another plan gives a warning (`OVERLAPPING_PERIOD`).
- **If a month already has more than one plan** (created before this rule), the grid asks you to choose one first (`PLAN_SELECTION_REQUIRED`: "This month has more than one plan. Choose one first.").
- **Approved plans keep their dates.** You cannot change an approved plan's dates (`INVALID_PLAN_STATUS`).

---

## 4. The preparation flow, step by step

```text
 Plan grid (calendar + month)
   │  1. Add rows: type in the grid, paste from Excel, or upload the Excel template
   │  2. Save: every row is checked; valid rows are saved as Draft, invalid ones show red cells
   │     The first valid row creates the month's Draft plan
   ▼
 Draft rows ──► 3. Submit plan ──► Submitted rows ──► 4. Approver reviews
                                                     ├─ Approve (all or selected) ──► Approved: steps are created and assigned
                                                     └─ Request changes (one row, several, or all) ──► Changes requested
                                                                                         │
                                         5. SM Manager fixes the rows and resubmits ◄────┘
```

1. **Open the plan grid.** Go to *Calendar → Plans*, pick the calendar and month.
2. **Add rows** in one of three ways:
   - Type them into the grid.
   - Paste up to 500 rows from Excel or Google Sheets.
   - **Upload** the Excel template (see [section 10](#10-the-excel-template-and-uploading)).

   Upload and paste first show a **preview**. Nothing is saved until you confirm.
3. **Fix the red cells.** Each cell error says what is wrong. Rows with errors are not saved; valid rows in the same batch are.
4. **Check owners and deadlines.**
   - Blank owners are filled in automatically, marked *auto*.
   - Blank deadlines are counted back from the posting date (see [section 7](#7-workflows-steps-and-deadlines)).
   - You can override either.
5. **Submit the plan.** Every draft and *changes requested* row is sent for review at once. The approver for that calendar gets a notification ("Calendar Plan Submitted for Review").
6. **Approver decides.** They can:
   - Approve all rows, or only selected ones.
   - Request changes on single rows, with a message and optional suggested values.
   - Send every submitted row back with one message.
7. **Fix and resubmit** any rows sent back. Approved rows are not affected.
8. **On approval**, the row's steps are created as work, assigned to their owners, and appear in each owner's My Work.

---

## 5. Row fields

| Field | Required | Format / values | Notes |
|---|---|---|---|
| **Posting Date** (F) | Yes | A date (see [section 9](#9-dates)). Not in the past. | Every step deadline is counted back from this date. |
| **Topic** | Yes | At least 2 characters | Together with posting date and type, it must be unique in the plan. |
| **Type** | Yes | One of the 15 types ([section 6](#6-deliverable-types)) | Decides which steps the row has. |
| **Workflow** | No | Reel: *Full*, *Shoot + Edit*, *Edit only*. Static / Carousel Post: *With content*, *Design only*. | Blank = *Full* for reels, *With content* for Static and Carousel posts. Other types have fixed steps; leave it blank. |
| **Script Owner** | No | The person's exact name | On reels this is the Script owner. On design rows it sets the **Content** owner. |
| **Content Owner** | No | Exact name | Older column, still read. When both are given, it wins over Script Owner. |
| **Shoot Owner / Edit Owner** | No | Exact name | Reels only. |
| **Design Owner** | No | Exact name | Design rows only. |
| **Posting Owner** | Required for postable types | Exact name of a **poster** on this calendar | Blank = the calendar's first active poster. |
| **Source Video Link** | Required for **Edit only** reels | A file uploaded in the app, or an `https://drive.google.com/…` or `https://docs.google.com/…` link | Other link sites are rejected. |
| **Remarks** | No | Free text | |
| **Brief** | Yes, at submit | Free text | **Not in the Excel template.** If left blank it becomes "Brief for *topic*". Edit it in the row panel. |
| **Publish time** | No | 24-hour `HH:MM`, e.g. `18:00` | Default 18:00. Not in the template. |
| **Priority** | No | `Normal` or `Urgent` | Default Normal. Older values (Low, Medium, High) are no longer accepted. |
| **Program / Event, Reference link** | No | Free text / link | Set in the row panel. |
| **Step deadlines** | No | Dates | Blank = automatic. A deadline you set stays fixed until you clear it. |

**Grey columns** in the grid and template are filled by the app and ignored on upload: Script/Shoot/Edit Status, Done Dates, Approval Status/Date, Published Date and Turnaround (Days).

---

## 6. Deliverable types

There are 15 types. **Postable** types have a **Post** step and need a posting owner.

| Type | Postable | Workflow choice |
|---|---|---|
| Reel | Yes | Full / Shoot + Edit / Edit only |
| Static Post | Yes | With content / Design only |
| Carousel Post | Yes | With content / Design only |
| Story | Yes | Fixed |
| Poster, Brochure, Flyer, Banner, Standee, Certificate, ID Card, Presentation, Newsletter, Merchandise, Other | No | Fixed |

**Words accepted when typed, pasted or uploaded:**

| You write | It becomes |
|---|---|
| `Reel`, `Reels` | Reel |
| `Carousel`, `Carousal` | Carousel Post |
| `Story` | Story |
| **`Poster`** | **Static Post** (the Excel word for a social post) |
| Any exact type name, case-insensitive | That type |

> ⚠️ **"Poster" has two meanings.** Typed, pasted or uploaded, `Poster` means **Static Post** (with a Post step). Only **picking "Poster" from the type list in the grid** gives the print *Poster* type (no Post step). See [section 17](#17-known-gaps-in-the-app).

Anything else is rejected: "Unknown type "…". Use Reel, Poster, Carousal, Static Post, Carousel Post, Story or pick from the list."

---

## 7. Workflows, steps and deadlines

The type and workflow decide the steps. Automatic deadlines are counted back from the posting date **F**, in calendar days (weekends included).

| Type · Workflow | Steps, with automatic deadline | Minimum lead time* |
|---|---|---|
| Reel · **Full** (default) | Script F−8 → Shoot F−5 → Edit F−2 → Post F | **8 days** |
| Reel · **Shoot + Edit** | Shoot F−5 → Edit F−2 → Post F | 5 days |
| Reel · **Edit only** | Edit F−2 → Post F (needs a Source Video Link) | 2 days |
| Static / Carousel Post · **With content** (default) | Content F−5 → Design F−2 → Post F | 5 days |
| Static / Carousel Post · **Design only** | Design F−2 → Post F | 2 days |
| Story | Content F−5 → Design F−2 → Post F | 5 days |
| Non-postable types (Poster, Brochure, …) | Content F−5 → Design F−2 | 5 days |

\* **Minimum lead time.** The first step's automatic deadline must not be in the past, so the posting date must be at least this many days after today. Otherwise the save fails with "*Script* deadline … is in the past." To plan closer than this:

- set the early deadlines by hand (today or later, in order); or
- choose a shorter workflow, e.g. *Shoot + Edit* or *Edit only*.

**Example (Reel · Full, posting 20 Dec 2026):** Script 12 Dec, Shoot 15 Dec, Edit 18 Dec, Post 20 Dec.

**Deadline rules**, checked on every save:

- No deadline in the past.
- No deadline after the posting date ("… deadline is scheduled after posting date F.").
- Each deadline is on or after the previous step's ("… deadline must be later than or equal to preceding stage deadline.").
- If the last production step is due less than one day before posting, you get a warning: "Tight buffer: …".

**Owner names on steps the row doesn't have.** An owner name on a step the row lacks is an error, not ignored. Example: "Reel · Edit only has no Shoot step. Change Workflow, or clear the name."

---

## 8. Owners: who can be assigned, and auto-assign

### Who can own each step

| Step | Who can own it |
|---|---|
| Script, Content | Executives with job role **Writer** or **All Rounder** |
| Shoot | **Cinematographer** or **All Rounder** |
| Design | **Graphic Designer** or **All Rounder** |
| Edit | **Video Editor** or **All Rounder** |
| Post | A **poster** on the row's calendar (by default every SM Manager, within their calendar limit) |

The person must also be **active**, not suspended. These rules are the same in the grid dropdown, auto-assign, the Excel upload and the final save check.

**Job role is required.** An executive with no job role, or any other title, cannot own any production step and never appears in the dropdowns. Set it in **Team Directory → profile**.

### Work preferences

- **Preferences narrow the choice, they never add steps.** If a worker has set preferences, auto-assign prefers them for those steps.
- **No preferences set** means every step their job role allows. Approving an access request or inviting someone fills in the job role's steps automatically.
- **Your own picks always count.** Preferences never make a person you chose by hand invalid.

### Auto-assign

For every blank owner cell, the app suggests someone from the eligible people:

- It prefers people who chose that step in their preferences.
- It balances workload, counting steps already planned in this plan.
- It marks the cell **auto** and shows why that person was picked.

Each person has an **active step limit** (default **4**, adjustable from 1 to 20 per person). Going over it is only a **warning** (`WORKLOAD_SATURATION`), not an error.

Your own owner choice is kept until you clear it. Changing the type resets the auto picks.

### Typing owner names (grid, paste, Excel)

- Names must match **exactly**, as the name appears in the app (spaces at either end are ignored). Otherwise: "No active person is named exactly "…"."
- If two active people share a name, pick from the dropdown instead ("More than one active person is named "…". Pick the owner from the list.").
- Older 23-column files that use owner **emails** still work.

### Posting owner

- **Postable rows need a posting owner who is a poster on this calendar.** Otherwise:
  - "Posting owner is required for postable type "…"" (`MISSING_POSTING_OWNER`), or
  - "*Name* is not a poster on *Calendar*, so they cannot own its Post step."
- **If a calendar has no active poster at all,** the row still saves with a warning: "Nobody can post on this calendar yet. The Post step will wait for an owner." The Post step then waits without an owner.

---

## 9. Dates

**Accepted formats** (posting dates and deadlines):

| Format | Example |
|---|---|
| Day, month name, year | `2 Dec 2026`, `2 Dec, 2026`, `2 December 2026` |
| Month name, day, year | `Dec 2, 2026` |
| ISO | `2026-12-02` |
| Day/month/year with `/`, `-` or `.` | `16/12/2026`, `16-12-2026`, `16.12.2026` |
| A real Excel date cell | (any display format) |

**The app never guesses which number is the day.**

- If only day-first reads as a real date, it is used: `16/12/2026` = 16 Dec 2026.
- If both readings are real dates (`02/12/2026` could be 2 Dec or 12 Feb), it is accepted only when **exactly one reading falls in the grid's month**. Otherwise you get: "*"02/12/2026" could be 2 Dec 2026 or 12 Feb 2026… Write the month as a word, e.g. 2 Dec, 2026.*"
- If only the month-first reading is real, e.g. `12/31/2026`, it is rejected: "…reads as … only month-first… Use day/month/year."

**Safest format:** write the month as a word (`2 Dec 2026`), or use real Excel dates.

**Other date rules:**

- The posting date and every step deadline must be **today or later**. This is checked on every save **and again at submit**, so a draft saved last week can fail at submit once a date has passed.
- A posting date outside the plan's month is only a **warning** (`MONTH_MISMATCH`).
- Dates are calendar days in India time; a step due on a day counts as on time until 11:59 PM IST.

---

## 10. The Excel template and uploading

**Download:** the plan grid's *Download template* button gives `haca-calendar-plan-template.xlsx`.

**Sheet "Calendar Plan", in column order** (black header = fill in; grey = filled by the app, leave blank):

| # | Column | Fill? |
|---|---|---|
| 1 | Posting Date | ✅ |
| 2 | Topic | ✅ |
| 3 | Type (dropdown of the 15 types) | ✅ |
| 4–5 | Script Status, Script Done Date | grey |
| 6 | Script Owner | ✅ (Script on reels, Content on design rows) |
| 7–8 | Shoot Status, Shoot Done Date | grey |
| 9 | Shoot Owner | ✅ reels |
| 10–11 | Edit Status, Edit Done Date | grey |
| 12 | Edit Owner | ✅ reels |
| 13–15 | Approval Status, Approval Date, Published Date | grey |
| 16 | Posting Owner | ✅ postable types |
| 17 | Turnaround (Days) | grey |
| 18 | Remarks | ✅ |
| 19 | Content Owner (optional, older) | ✅ |
| 20 | Design Owner (optional) | ✅ design rows |
| 21 | Workflow (optional, dropdown) | ✅ |
| 22 | Source Video Link (optional) | ✅ Edit-only reels |

The second sheet, **"How to fill"**, repeats the main rules.

**Upload rules:**

- **File types:** Excel (`.xlsx`) or CSV. The first row must be the header row.
- **Header detection:** the file is recognised when at least two headers match the template's names. Matching ignores letter case and extra spaces. Unknown columns are listed and ignored.
- **Size:** at most **500 rows** per upload or paste (`TOO_MANY_ROWS`). Empty rows are skipped.
- **Preview:**
  - The upload shows every row as valid or with cell errors before saving.
  - Only valid rows are saved; you can fix the others in the preview.
- **Which plan it goes into:**
  - Rows go into the plan for the calendar and month open in the grid.
  - If that month has no plan yet, the first valid row creates the Draft plan.
- **Approved rows cannot be changed by an upload** ("Approved rows cannot be edited.").
- **Not in the template:** Brief, publish time, priority, program/event and reference link. Set them in the row panel after uploading.

**Filling the template from a source calendar** (by hand or with an AI tool):

- Don't rename, reorder, add or remove columns.
- Keep Type to the dropdown values.
- Write dates as real Excel dates or as `2 Dec 2026`.
- Use people's exact app names.
- Leave the grey columns empty.

---

## 11. Validation reference: errors and warnings

**Errors** stop a row from saving, or stop the plan from submitting. **Warnings** are shown, but the row still saves.

### Row errors (checked on save and at submit)

| Code | Message (as shown) | Cause → fix |
|---|---|---|
| `MISSING_REQUIRED_FIELDS` | "Posting Date (F) is required." / "Topic is required." / "Deliverable type is required." | Fill the field. Topic needs at least 2 characters. |
| `MISSING_REQUIRED_FIELDS` (submit only) | "Brief is required before submitting for review." | Rare: blank briefs are filled automatically. Add a brief. |
| `UNKNOWN_TYPE` | "Type "…" is not one of the 15 supported deliverable types." | Use a listed type ([section 6](#6-deliverable-types)). |
| `PAST_DATE` | "Posting date YYYY-MM-DD is in the past." | Move the posting date to today or later. |
| `PAST_DATE` | "*Step* deadline YYYY-MM-DD is in the past." | The posting date is too close for the workflow (see minimum lead time in [section 7](#7-workflows-steps-and-deadlines)). Set that deadline by hand, use a shorter workflow, or move the posting date later. |
| `DEADLINE_AFTER_POSTING` | "*Step* deadline is scheduled after posting date F." | Set the deadline on or before the posting date. |
| `OUT_OF_ORDER_DEADLINES` | "*Step* deadline must be later than or equal to preceding stage deadline." | Keep deadlines in step order. |
| `DUPLICATE_ROW` | "Duplicate row with same posting date, topic, and type as Row N." | Change the topic, or delete the duplicate. |
| `MISSING_SOURCE_VIDEO` | "Edit only needs a source video link: a file uploaded here, or a Google Drive / Docs link." / "Source video link: Use a file uploaded here, or an https link on drive.google.com or docs.google.com." | Add the footage link, or change Workflow to *Shoot + Edit*. |
| `MISSING_POSTING_OWNER` | "Posting owner is required for postable type "…"." | Choose a poster for this calendar. |
| `INVALID_STAGE_OWNER` | "Assigned owner for *Step* is not an active team member." | The person is suspended or gone. Choose someone else. |
| `INVALID_STAGE_OWNER` | "*Name* cannot own *Step* steps (job role: …)." | Wrong job role for that step ([section 8](#8-owners-who-can-be-assigned-and-auto-assign)). Choose someone else, or fix their job role. |
| `INVALID_STAGE_OWNER` | "*Name* is not a poster on *Calendar*, so they cannot own its Post step." | Choose a poster for that calendar, or adjust posters in Access & Approvals. |
| `INVALID_STAGE_OWNER` | "*Name* is suspended, so they cannot own steps." | Choose an active person. |

### Cell errors (grid, paste and upload)

| Cell | Message | Fix |
|---|---|---|
| Date | "Date is required." / ""…" is not a real date." / ""…" is not a recognised date. Use 2 Nov, 2026 or 16/11/2026." / ambiguous-date message | See [section 9](#9-dates). |
| Type | "Type is required." / "Unknown type "…"…" | Use a listed type. |
| Workflow | "Unknown workflow "…". Use …" / "*Type* has no workflow choice. Leave Workflow blank." / "*Type* can't use "…". Use …" | Use a workflow the type has, or leave it blank. |
| Owner | "No active person is named exactly "…"." / "More than one active person is named "…". Pick the owner from the list." / "That person is not an active team member." | Use the exact app name, or pick from the list. |
| Owner on a missing step | "*Type* · *Workflow* has no *Step* step. Change Workflow, or clear the name." | Clear the name, or change the workflow. |
| Deadline on a missing step | "This row has no *Step* step." | Clear it. |
| Publish time | "Use 24-hour time, e.g. 18:00." | `HH:MM`. |
| Priority | "Priority must be Normal or Urgent." | Use Normal or Urgent. |
| Older Needs Script / Needs Shoot columns | "Use Yes or No." | Yes or No. |
| Row | "Approved rows cannot be edited." / "This row is not in the selected plan." | Approved rows are locked; refresh the grid. |

### Warnings (row still saves)

| Code | Message | Meaning |
|---|---|---|
| `MONTH_MISMATCH` | "Posting date is outside the plan period (YYYY-MM)." | The row posts in another month. |
| `TIGHT_CREATION_BUFFER` | "Tight buffer: final creation stage is due on or after F-1 …" | The last production step is due less than a day before posting. |
| `WORKLOAD_SATURATION` | (names the person and the week) | That person is over their active step limit that week. |
| `NO_ACTIVE_POSTER` | "Nobody can post on this calendar yet. The Post step will wait for an owner." | Add a poster in Access & Approvals. |
| `OVERLAPPING_PERIOD` | "Plan period (…) overlaps with …" | Another monthly plan overlaps these dates. |

### Plan and request errors

| Code | Message | Cause → fix |
|---|---|---|
| `PLAN_EMPTY_ROWS` | "Add at least one row" | Add rows before submitting. |
| `PLAN_SUBMISSION_BLOCKED` | "Cannot submit plan: …" (lists each row error) | Fix the listed rows, then submit again. |
| `INDIVIDUAL_PLAN_ROW_LIMIT` | "An individual plan must contain exactly one row (found N)." | Individual work has one row. |
| `EXACT_DUPLICATE_PERIOD` | "An active monthly plan already exists for this exact period: …" | Open the existing plan instead. |
| `PLAN_SELECTION_REQUIRED` | "This month has more than one plan. Choose one first." | Pick a plan in the grid's plan selector. |
| `PLAN_NOT_IN_MONTH` | "That plan is not a monthly plan for this calendar and month." | Refresh, then choose the right month. |
| `INVALID_PERIOD` | "Month must be YYYY-MM." / "Period end cannot be before period start." | Fix the period. |
| `INVALID_PLAN_STATUS` | "Approved plans cannot have their top-level dates modified." | Dates are fixed after approval. |
| `ROW_ALREADY_APPROVED` | "Approved rows cannot be edited directly." | Approved rows are locked. |
| `ROW_CALENDAR_CHANGE` | "Move the whole plan to change calendar" | Move the plan, not the row. |
| `ROW_HAS_STARTED_WORK` / `PLAN_HAS_STARTED_WORK` | "This post has started work and can't be deleted." | Work has begun on it; it can't be deleted. |
| `TOO_MANY_ROWS` | "Paste at most 500 rows at a time." | Split the paste or upload. |
| `NO_ROWS` / `FILE_REQUIRED` | "The file has no plan rows under the header row." / "Choose an Excel or CSV file." | Check the file. |
| `FORBIDDEN_ROLE` | "Only SM Manager and Admin can create or edit plans." | Planning permission needed. |

### Review errors (approver side)

| Code | Message | Cause → fix |
|---|---|---|
| `FORBIDDEN_APPROVAL` | "Plan rows can be reviewed only by a Creative Manager, a Marketing Growth Manager or an Admin." | Or the wrong lead for this calendar: Ads goes to the Growth Manager. |
| `SELF_DECISION` | "You added or submitted … Another approver decides …" | Another approver must decide. |
| `MESSAGE_REQUIRED` | "Write what should change." / "Write what should change in this plan." | A change request needs a message. |
| `NOTHING_WAITING` / `ROW_NOT_SUBMITTED` | "No row of this plan is waiting for review." / ""…" is not waiting for review." | Rows must be submitted first, or someone else already decided them. |

---

## 12. Statuses

**Row status:**

| Status | Meaning |
|---|---|
| `draft` | Saved, not yet submitted |
| `submitted` | Waiting for the approver |
| `changes_requested` | Sent back with a message (and maybe suggested values) |
| `approved` | Locked; its steps have been created |

**The plan's status is worked out from its rows:**

| Plan status | When |
|---|---|
| Draft | No rows, or only draft rows |
| Submitted | Some rows submitted, none sent back or approved |
| Changes requested | Some rows sent back, none approved |
| Approved with pending rows | Some approved, others still draft, submitted or sent back |
| Approved | Every row approved |

---

## 13. Submitting and reviewing

**What Submit fixes automatically before checking:**

- Normalises type names, e.g. "Carousel" becomes Carousel Post.
- **Reel with no shoot and no source video:** switched to **Full** (Script + Shoot + Edit). An edit-only reel without footage becomes a full reel.
- **Blank brief:** filled from Remarks, the content link, or "Brief for *topic*".
- **Postable row with no posting owner:** gets the calendar's first active poster.

**What is checked at submit** is the same as on save, plus the brief and the row count. Dates are checked against **today**, so rows saved earlier may now fail (`PAST_DATE`).

On success, every draft and changes-requested row becomes **submitted**, and the approver for that calendar is notified.

**Review actions** (the approver's Review list or grid):

| Action | Effect |
|---|---|
| Approve all | Every submitted row → approved |
| Approve selected | The chosen rows → approved |
| Request changes (per row) | Each chosen row → changes requested, with its own message and optional suggested values the SM Manager can apply in one click |
| Request changes on all | Every submitted row → changes requested, with one message (approved rows untouched) |

If two approvers act at once, the first decision wins; the second is told "already decided".

---

## 14. After approval

- **Each step becomes a work item**, assigned to its planned owner and due on its deadline.
  - Owners get a notification.
  - If a planned owner can no longer own the step (suspended, or no longer a poster), the step is created **without an owner** and a "needs an owner" alert is sent.
- **Approved rows are locked.** They can't be edited from the grid or by upload.
- **Deleting:**
  - A row or plan can be deleted only while none of its steps has started.
  - Steps that haven't started are removed with it.
  - Once any step has started: "This post has started work and can't be deleted."
- **Turnaround and status columns** fill in as the work progresses.

---

## 15. Individual work

For a single piece outside the monthly plan:

1. Use *Add individual work* (Calendar header) or *+ New Deliverable* (dashboard).
2. Enter topic, type, posting date and brief. It is created as a one-row plan on the chosen calendar.
3. Submit it like a monthly plan. The same approver and the same validation apply.

Notes:

- It is listed in that month's plan grid and in the review grid with an **Individual** badge. It is edited from its own plan, not the monthly grid.
- **A Reel created here always uses the Full workflow** (Script + Shoot + Edit), so it needs at least **8 days** lead time, unless you set the deadlines by hand.
- **Type defaults to Static Post** if you leave it empty.

---

## 16. Troubleshooting: common problems

| Symptom | Likely cause | Fix |
|---|---|---|
| "*Script* / *Content* / *Shoot* deadline … is in the past" on a new row | Posting date is closer than the workflow's minimum lead time ([section 7](#7-workflows-steps-and-deadlines)) | Set the early deadlines by hand, pick a shorter workflow (e.g. *Shoot + Edit*, *Design only*), or post later. |
| Plan saved fine last week, **Submit** now fails with past dates | Dates are re-checked against today at submit | Update the dates of the rows listed in the error. |
| A worker is missing from a step's owner dropdown | Wrong or missing **job role**; suspended; or (before the fix in commit `5e76362`) empty work preferences | Team Directory → set a worker job role; check they're active. |
| Owner cell shows blank although auto-assign ran | Same as above (dropdown and auto-assign disagreed) | Fixed in `5e76362`; check the job role. |
| "No active person is named exactly …" on upload | Name in Excel differs from the app (spelling, initials, extra words) | Copy the name exactly from Team Directory, or pick in the preview. |
| "More than one active person is named …" | Two people with the same name | Pick from the dropdown in the preview or grid. |
| Uploaded "Poster" rows got a Post step / posting owner | Typed or uploaded `Poster` means **Static Post** | For a print poster, pick *Poster* from the grid's type list after uploading. |
| Date read wrongly, or "could be … or …" error | Number-only date like `02/12/2026` | Write `2 Dec 2026`, or use real Excel dates. |
| "Edit only needs a source video link…" | Reel with Workflow *Edit only* and no footage link | Add a Drive / Docs link or upload, or change Workflow. |
| "Posting owner is required…" / "… is not a poster on …" | No poster chosen, or the chosen SM Manager is limited to other calendars | Pick a poster for this calendar; check calendar limits in Access & Approvals. |
| "This month has more than one plan. Choose one first." | Two monthly plans exist for the month | Choose the plan in the selector, or delete the empty duplicate. |
| Approver can't approve an **Ads** plan | Ads is decided by the Marketing Growth Manager, not the Creative Manager | Growth Manager (or Admin) approves. |
| "You added or submitted … Another approver decides …" | Self-decision rule | Another approver, or an Admin who didn't add the rows, decides. |
| Growth Manager got no **email** for a submitted plan | Plan submissions notify **in the app only** | Check the bell icon / Review Hub → Plans. |
| Upload says "The file has no plan rows under the header row." | Header row missing, or headers renamed | Use the downloaded template unchanged; row 1 = headers. |
| Excel download opens as an error | The download failed (fixed in `132ccc0`) | Sign in again and download. |

---

## 17. Known gaps in the app

For whoever maintains the app. Each item is a likely source of preparation problems, with a suggested fix.

1. **Automatic deadlines can land in the past.**
   - Problem: offsets are counted back from F without regard to today (`calculateStageDueDate`, `planGrid.service.js#buildStagePlan`). A Reel · Full posted within 8 days, or a design row within 5, fails with `PAST_DATE` on a deadline the user never typed.
   - Suggested fix: clamp automatic deadlines to today, keeping the order. Then only deadlines typed by hand can be in the past.
2. **Drafts go stale before submit.**
   - Problem: rows saved days earlier fail at submit because dates are re-checked against today.
   - Suggested fix: show a "dates now in the past" count on the grid before Submit, ideally with a one-click "move automatic deadlines to today".
3. **"Poster" means two different types.**
   - Problem: the template's Type dropdown offers *Poster* (print, no Post step), but upload reads the word `Poster` as Static Post.
   - Suggested fix: either remove the alias for uploads that come from the template dropdown, or rename the print type (e.g. "Print Poster") so the two can't be confused.
4. **The template has no Brief, Publish time, Priority or Program/Event columns.**
   - Problem: approvers see "Brief for *topic*" unless the SM Manager edits each row afterwards.
   - Suggested fix: add optional columns for these, after Remarks.
5. **Individual Reels are always Full.**
   - Problem: the individual-work form sets Script + Shoot on every reel.
   - Suggested fix: add a Workflow choice, as the grid has.
6. **Workers without a worker job role are silently left out.**
   - Problem: approval allows leadership titles ("Creative Manager (TL)", "Social Media Manager") for an Executive, and those can own no steps.
   - Suggested fix: warn the admin at approval, and flag such people in Team Directory.
7. **Date "today" uses the server clock.**
   - Problem: the API checks past dates against the server's midnight (UTC on Render). Between 00:00 and 05:30 IST, "today" is still yesterday.
   - Suggested fix: compare in Asia/Kolkata, as the rest of the app does.
