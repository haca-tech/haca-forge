# Content Calendar Preparation: Complete Guide

How a content calendar is prepared, checked, submitted and approved in HACA Marketing OS. It covers:

- Every field, rule and validation message.
- What causes each error, and how to fix it.

Every rule here is taken from the code, so error messages are quoted word for word. To find out what an error means, search this page for its text.

**One rule set.** All row checks, date parsing, deadlines, owner rules and auto-assign live in one place (`@mmp/shared`, `planRows.ts`):

- The browser runs it live as you type.
- The API runs it again, as the authority, when rows are saved and submitted.

So the messages on screen are the messages the API gives.

**Contents**

1. [Who does what](#1-who-does-what)
2. [Calendars and who approves them](#2-calendars-and-who-approves-them)
3. [Plans: monthly and individual](#3-plans-monthly-and-individual)
4. [The preparation flow, step by step](#4-the-preparation-flow-step-by-step)
5. [The working copy: nothing is lost](#5-the-working-copy-nothing-is-lost)
6. [Row fields](#6-row-fields)
7. [Deliverable types](#7-deliverable-types)
8. [Workflows, steps and deadlines](#8-workflows-steps-and-deadlines)
9. [Owners: who can be assigned, and auto-assign](#9-owners-who-can-be-assigned-and-auto-assign)
10. [Dates](#10-dates)
11. [Quick fixes for dates](#11-quick-fixes-for-dates)
12. [The Excel template and uploading](#12-the-excel-template-and-uploading)
13. [Validation reference: errors and warnings](#13-validation-reference-errors-and-warnings)
14. [Statuses](#14-statuses)
15. [Submitting and reviewing](#15-submitting-and-reviewing)
16. [After approval](#16-after-approval)
17. [Individual work](#17-individual-work)
18. [Troubleshooting: common problems](#18-troubleshooting-common-problems)
19. [What changed](#19-what-changed)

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
| Created from | The plan grid (the first row saved into the plan creates it) or *New plan* | *Add individual work* on the Calendar header, or *+ New Deliverable* on the dashboard |

- **Plan code:** `PLAN-YYYY-MM-001`, numbered in order within the month.
- **Default title:** `<Calendar name> <Month> <Year>`, e.g. *SM Calendar December 2026*.
- **One monthly plan per calendar per month.** Creating a second plan for the exact same period is blocked (`EXACT_DUPLICATE_PERIOD`). A period that only overlaps another plan gives a warning (`OVERLAPPING_PERIOD`).
- **If a month already has more than one plan** (created before this rule), the grid asks you to choose one first (`PLAN_SELECTION_REQUIRED`).
- **Approved plans keep their dates** (`INVALID_PLAN_STATUS`).

---

## 4. The preparation flow, step by step

```text
 Plan grid (calendar + month)
   │  1. Add rows: upload the Excel template, paste from Excel, or type in the grid
   │     → rows land in your working copy, checked live (Ready / Needs fixes / Warning)
   │  2. Fix: edit cells, use the quick fixes, pick owners; everything autosaves
   │  3. "Save N ready rows to plan": ready rows become Draft rows; the rest stay in the working copy
   ▼
 Draft rows ──► 4. Submit ──► Submitted rows ──► 5. Approver reviews
                                                ├─ Approve (all or selected) ──► Approved: steps are created and assigned
                                                └─ Request changes (one row, several, or all) ──► Changes requested
                                                                                      │
                                      6. SM Manager fixes the rows and resubmits ◄────┘
```

1. **Open the plan grid.** Go to *Calendar → Plans*, pick the calendar and month.
2. **Add rows** in one of three ways:
   - **Upload** the Excel template. The file is read once into your working copy.
   - **Paste** rows from Excel or Google Sheets (*Paste from Excel*).
   - **Type** them into the grid's blank row. A typed row saves straight into the plan once it is complete and valid; until then it stays in your working copy.
3. **Fix what is marked.**
   - **Live checks.** Every row is checked as you type: cell errors appear and clear at once, and each row shows **Ready**, **Needs fixes** or **Warning**.
   - **Summary bar.** It shows "N ready · N need fixes · N warnings", with *All / Needs fixes / Ready* filters and **Next error**.
   - **Quick fixes.** One-click fixes repair past and too-close dates ([section 11](#11-quick-fixes-for-dates)).
4. **Check owners and deadlines.** Blank owners are picked for you and blank deadlines are worked out; both are marked **Auto**. Change either and yours is kept.
5. **Save the ready rows.**
   - **"Save N ready rows to plan."** The API checks them again; rows that pass become Draft rows in the plan, and the first ever row creates the month's Draft plan.
   - **Rows with errors** stay in the working copy.
   - **"Discard upload"** removes the working copy, after asking. Rows already in the plan are not touched.
6. **Submit the plan.** Every Draft and *changes requested* row is sent for review at once. The approver for that calendar gets a notification. Rows still in your working copy are not part of the plan and are not sent.
7. **The approver decides:** approve all or selected rows, request changes on single rows (with a message and optional suggested values), or send every submitted row back with one message.
8. **Fix and resubmit** any rows sent back.
9. **On approval**, the row's steps are created as work, assigned to their owners, and appear in each owner's My Work.

---

## 5. The working copy: nothing is lost

Rows not yet in the plan are your **working copy**: uploaded rows, pasted rows, and typed rows that cannot be saved yet. Each SM Manager has one per calendar and month.

| What happens | What you see |
|---|---|
| Any change | Kept in this browser at once, and saved to the server about 0.8 s after you stop typing ("Saving… / Saved"). |
| Reload, close the tab, or open another page | The working copy is there when you come back. |
| No connection, or the server cannot be reached | "Offline: kept on this device, will retry", with a banner. It is sent when the connection returns. |
| Two tabs open on the same month | A save from an older tab is refused, and that tab takes the newer copy (any unsent rows are added on top). |
| Leaving with changes not yet on the server | The browser asks first. Changes are also kept on this device. |
| "Save N ready rows to plan" | Uses the copy stored on the server (the file is never uploaded again). |
| "Discard upload" | Removes the working copy after a confirm. |

The working copy is checked with the same rules as the plan. Duplicates and workload also count the rows already in the plan.

---

## 6. Row fields

| Field | Required | Format / values | Notes |
|---|---|---|---|
| **Posting Date** (F) | Yes | A date ([section 10](#10-dates)). Not in the past. | Every step deadline is worked out from this date. |
| **Topic** | Yes | At least 2 characters | Together with posting date and type, it must be unique in the plan. |
| **Type** | Yes | One of the 15 types ([section 7](#7-deliverable-types)) | Decides which steps the row has. |
| **Workflow** | No | Reel: *Full*, *Shoot + Edit*, *Edit only*. Static / Carousel Post: *With content*, *Design only*. | Blank = *Full* for reels, *With content* for Static and Carousel posts. Other types have fixed steps; leave it blank. |
| **Script Owner** | No | The person's exact name | On reels this is the Script owner. On design rows it sets the **Content** owner. |
| **Content Owner** | No | Exact name | Older column, still read. When both are given, it wins over Script Owner. |
| **Shoot Owner / Edit Owner** | No | Exact name | Reels only. |
| **Design Owner** | No | Exact name | Design rows only. |
| **Posting Owner** | Required for postable types | Exact name of a **poster** on this calendar | Blank = the calendar's first active poster. |
| **Source Video Link** | Required for **Edit only** reels | A file uploaded in the app, or any `https://` link (Google Drive, Docs, Zoho, Dropbox, …) | Non-https links are rejected. |
| **Remarks** | No | Free text | |
| **Brief** | Yes, at submit | Free text | Blank = "Brief for *topic*". Template column, or the row panel. |
| **Publish Time** | No | 24-hour `HH:MM`, e.g. `18:00` | Blank = 18:00. Template column, or the row panel. |
| **Priority** | No | `Normal` or `Urgent` | Blank = Normal. Older values (Low, Medium, High) are not accepted. |
| **Program / Event** | No | Free text | Template column, or the row panel. Reference link: the row panel. |
| **Step deadlines** | No | Dates | Blank = automatic. A deadline you set stays fixed until you clear it. |

**Grey columns** in the grid and template are filled by the app and ignored on upload: Script/Shoot/Edit Status, Done Dates, Approval Status/Date, Published Date and Turnaround (Days).

---

## 7. Deliverable types

There are 15 types. **Postable** types have a **Post** step and need a posting owner.

| Type | Postable | Workflow choice |
|---|---|---|
| Reel | Yes | Full / Shoot + Edit / Edit only |
| Static Post | Yes | With content / Design only |
| Carousel Post | Yes | With content / Design only |
| Story | Yes | Fixed |
| **Print Poster**, Brochure, Flyer, Banner, Standee, Certificate, ID Card, Presentation, Newsletter, Merchandise, Other | No | Fixed |

**Words accepted when typed, pasted or uploaded:**

| You write | It becomes |
|---|---|
| `Reel`, `Reels` | Reel |
| `Carousel`, `Carousal` | Carousel Post |
| `Story` | Story |
| **`Poster`** | **Static Post** (the Excel word for a social post) |
| **`Print Poster`** | Print Poster (no Post step) |
| Any exact type name, case-insensitive | That type |

The type list and the template's Type dropdown name the print type **Print Poster**. Records saved earlier as the print "Poster" keep working and are shown as Print Poster. Anything else is rejected: "Unknown type "…". Use Reel, Static Post (or Poster), Carousel Post (or Carousal), Story, Print Poster, or pick from the list."

---

## 8. Workflows, steps and deadlines

The type and workflow decide the steps. The **usual** deadlines are counted back from the posting date **F**, in calendar days (weekends included):

| Type · Workflow | Steps, with usual deadline | Minimum lead time* |
|---|---|---|
| Reel · **Full** (default) | Script F−8 → Shoot F−5 → Edit F−2 → Post F | 3 days |
| Reel · **Shoot + Edit** | Shoot F−5 → Edit F−2 → Post F | 2 days |
| Reel · **Edit only** | Edit F−2 → Post F (needs a Source Video Link) | 1 day |
| Static / Carousel Post · **With content** (default) | Content F−5 → Design F−2 → Post F | 2 days |
| Static / Carousel Post · **Design only** | Design F−2 → Post F | 1 day |
| Story | Content F−5 → Design F−2 → Post F | 2 days |
| Non-postable types (Print Poster, Brochure, …) | Content F−5 → Design F−2 | 2 days |

\* **Minimum lead time** is one day per production step. A posting date sooner than that (but not in the past) is a **Tight schedule** warning, not an error. The row can still be saved and submitted.

**Automatic deadlines never fall before today.**
- When the usual offsets would put a step in the past, the steps are **spread evenly from today to the posting date, in step order**. Several steps may share a day when there are fewer days than steps.
- Post is always the posting date.
- Automatic deadlines show an **Auto** chip.
- A deadline you set by hand is **never changed automatically**. It is checked, and kept when the posting date, type or workflow changes.

**Example (Reel · Full, posting 20 Dec):** Script 12 Dec, Shoot 15 Dec, Edit 18 Dec, Post 20 Dec. **The same reel posting 4 Dec, on 30 Nov:** Script 30 Nov, Shoot 1 Dec, Edit 2 Dec, Post 4 Dec.

**Changing the posting date, type or workflow** recalculates the row's automatic deadlines and auto-picked owners at once, in the browser.

**Deadline rules**, checked on every save:

- No deadline in the past.
- No deadline after the posting date ("… deadline is scheduled after posting date F.").
- Each deadline is on or after the previous step's ("… deadline must be later than or equal to preceding stage deadline."). Equal is fine.
- If the last production step is due less than one day before posting, you get a warning: "Tight buffer: …".

**Owner names on steps the row doesn't have** are an error, not ignored: "Reel · Edit only has no Shoot step. Change Workflow, or clear the name."

---

## 9. Owners: who can be assigned, and auto-assign

### Who can own each step

| Step | Who can own it |
|---|---|
| Script, Content | Executives with job role **Writer** or **All Rounder** |
| Shoot | **Cinematographer** or **All Rounder** |
| Design | **Graphic Designer** or **All Rounder** |
| Edit | **Video Editor** or **All Rounder** |
| Post | A **poster** on the row's calendar (by default every SM Manager, within their calendar limit) |

The person must also be **active**. These rules are the same in the grid dropdown, auto-assign, the Excel upload and the final save check.

**Job role is required.** An Executive with no job role, or a leadership title such as "Creative Manager (TL)", can own no production step and never appears in the dropdowns:
- **When approving or inviting such a person,** the admin sees a warning and must tick "Approve anyway" or "Invite anyway".
- **Team Directory** marks them **Can't own steps**.

### Work preferences

- **Preferences narrow the choice, they never add steps.** If a worker has set preferences, auto-assign prefers them for those steps.
- **No preferences set** means every step their job role allows. Approving an access request or inviting someone fills in the job role's steps automatically.
- **Your own picks always count.** Preferences never make a person you chose by hand invalid.

### Auto-assign

For every blank owner cell, the app picks someone from the eligible people:
- It prefers people who chose that step in their preferences.
- It balances workload, counting steps already planned in this plan and in your working copy.
- It marks the cell **Auto** and shows why that person was picked.
- **Picks are stable.** Auto owners are picked again only when the posting date, type or workflow changes, or a step has no owner. Editing the topic or a remark never reshuffles them.

Each person has an **active step limit** (default **4**). Going over it is only a **warning** (`WORKLOAD_SATURATION`). In an upload or working copy it says "…, including rows in this upload."

### Typing owner names (grid, paste, Excel)

- Names must match **exactly**, as the name appears in the app.
- **Close names.** When a name matches nobody, up to 3 close active names are suggested: "No active person is named exactly "Riya K". Did you mean Riya Krishnan?". Click **Use Riya Krishnan** to apply it.
- **Shared names.** If two active people share a name, pick from the dropdown instead.
- Older 23-column files that use owner **emails** still work.

### Posting owner

- **Postable rows need a posting owner who is a poster on this calendar.** Otherwise:
  - "Posting owner is required for postable type "…"" (`MISSING_POSTING_OWNER`), or
  - "*Name* is not a poster on *Calendar*, so they cannot own its Post step."
- **If a calendar has no active poster at all,** the row still saves with a warning: "Nobody can post on this calendar yet. The Post step will wait for an owner."

---

## 10. Dates

**"Today" is the IST calendar day** (Asia/Kolkata), on the server and in the browser, whatever the machine's own time zone. Dates are compared as IST days, so a date never shifts by one in a message or a check.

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

- **A posting date in the past is the row's one date error:** "Posting date 27 Nov 2026 is in the past." Its deadlines are not reported separately.
- **Hand-set deadlines** must be today or later.
- **Automatic deadlines** can't be in the past ([section 8](#8-workflows-steps-and-deadlines)), including on Draft rows saved earlier: they are spread again from today when you save or submit.
- **A posting date outside the plan's month** is only a **warning** (`MONTH_MISMATCH`).
- **On time** means by 11:59 PM IST on the due day.

---

## 11. Quick fixes for dates

Rows with date problems show one-click fixes under their posting date (grid) or problem list (phone):

| Problem | Fixes offered |
|---|---|
| Posting date in the past | **Move to *date*** (today + one day per production step), **Remove row** |
| Tight schedule (sooner than the minimum lead time) | **Move to *date***, **Use *shorter workflow*** (only those that make the date fit, e.g. *Use Shoot + Edit*, *Use Edit only*, *Use Design only*), **Remove row** |
| A hand-set deadline has passed | **Use automatic deadlines**, **Remove row** |

**In bulk** (working copy):
1. Click **Select rows with date problems**, or tick rows by hand.
2. Then **Move selected to earliest valid dates** or **Remove selected**.

**Before Submit,** the grid shows "**N rows now have dates in the past**" for the plan's Draft rows, with **Fix all: move to the earliest valid dates**. Each row also shows its own fixes.

---

## 12. The Excel template and uploading

**Download:** the plan grid's *Template* button gives `haca-calendar-plan-template.xlsx`.

**Sheet "Calendar Plan", in column order** (black header = fill in; grey = filled by the app, leave blank):

| # | Column | Fill? |
|---|---|---|
| 1 | Posting Date | ✅ |
| 2 | Topic | ✅ |
| 3 | Type (dropdown of the 15 types; the print type is "Print Poster") | ✅ |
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
| 23 | Brief (optional) | ✅ |
| 24 | Publish Time (optional) | ✅ |
| 25 | Priority (optional) | ✅ |
| 26 | Program / Event (optional) | ✅ |

The second sheet, **"How to fill"**, repeats the main rules.

**Upload rules:**

- **File types.** Excel (`.xlsx`) or CSV, with the header in row 1.
- **Older templates still upload.** That includes the 22-column template without columns 23–26, and the 23-column template with owner emails.
- **Header detection.** The file is recognised when at least two headers match the template's names (letter case and extra spaces are ignored). Unknown columns are ignored.
- **Size.** At most **500 rows** per upload or paste (`TOO_MANY_ROWS`).
- **Where rows go.** They land in your **working copy**, are checked live, and are saved into the plan only with "Save N ready rows to plan".
- **An upload never changes saved rows**: uploaded rows are always added as new rows. Change an approved row in the grid or its row panel.

**Filling the template from a source calendar** (by hand or with an AI tool):
- **Keep the layout.** Don't rename, reorder, add or remove columns.
- **Type:** keep to the dropdown values.
- **Dates:** write real Excel dates, or the month as a word (`2 Dec 2026`).
- **Owners:** use people's exact app names.
- **Grey columns:** leave them empty.

---

## 13. Validation reference: errors and warnings

**Errors** stop a row from saving, or stop the plan from submitting. **Warnings** are shown, but the row still saves. Dates in messages are written like *27 Nov 2026*.

### Row errors (checked live, on save and at submit)

| Code | Message (as shown) | Cause → fix |
|---|---|---|
| `MISSING_REQUIRED_FIELDS` | "Posting Date (F) is required." / "Topic is required." / "Deliverable type is required." | Fill the field. Topic needs at least 2 characters. |
| `MISSING_REQUIRED_FIELDS` (submit only) | "Brief is required before submitting for review." | Rare: blank briefs are filled automatically. Add a brief. |
| `UNKNOWN_TYPE` | "Type "…" is not one of the 15 supported deliverable types." | Use a listed type ([section 7](#7-deliverable-types)). |
| `PAST_DATE` | "Posting date 27 Nov 2026 is in the past." | **Move to *date*** or **Remove row** ([section 11](#11-quick-fixes-for-dates)). |
| `PAST_DATE` | "*Step* deadline 29 Nov 2026 is in the past." | A deadline you set by hand has passed: **Use automatic deadlines**, or set a new one. |
| `DEADLINE_AFTER_POSTING` | "*Step* deadline is scheduled after posting date F." | Set the deadline on or before the posting date. |
| `OUT_OF_ORDER_DEADLINES` | "*Step* deadline must be later than or equal to preceding stage deadline." | Keep deadlines in step order. |
| `DUPLICATE_ROW` | "Duplicate row with same posting date, topic, and type as Row N." | Change the topic, or remove the duplicate. |
| `MISSING_SOURCE_VIDEO` | "Edit only needs a source video link: a file uploaded here, or an https link." / "Source video link: Use a file uploaded here, or an https link (Google Drive, Docs, Zoho, ...)." | Add the footage link, or change Workflow to *Shoot + Edit*. |
| `MISSING_POSTING_OWNER` | "Posting owner is required for postable type "…"." | Choose a poster for this calendar. |
| `INVALID_STAGE_OWNER` | "Assigned owner for *Step* is not an active team member." | The person is suspended or gone. Choose someone else. |
| `INVALID_STAGE_OWNER` | "*Name* cannot own *Step* steps (job role: …)." | Wrong job role for that step ([section 9](#9-owners-who-can-be-assigned-and-auto-assign)). |
| `INVALID_STAGE_OWNER` | "*Name* is not a poster on *Calendar*, so they cannot own its Post step." | Choose a poster for that calendar, or adjust posters in Access & Approvals. |
| `INVALID_STAGE_OWNER` | "*Name* is suspended, so they cannot own steps." | Choose an active person. |

### Cell errors (grid, paste and upload)

| Cell | Message | Fix |
|---|---|---|
| Date | "Date is required." / ""…" is not a real date." / ""…" is not a recognised date. Use 2 Nov, 2026 or 16/11/2026." / ambiguous-date message | See [section 10](#10-dates). |
| Type | "Type is required." / "Unknown type "…"…" | Use a listed type. |
| Workflow | "Unknown workflow "…". Use …" / "*Type* has no workflow choice. Leave Workflow blank." / "*Type* can't use "…". Use …" | Use a workflow the type has, or leave it blank. |
| Owner | "No active person is named exactly "…". Did you mean …?" / "More than one active person is named "…". Pick the owner from the list." / "That person is not an active team member." | Click a suggested name, use the exact app name, or pick from the list. |
| Owner on a missing step | "*Type* · *Workflow* has no *Step* step. Change Workflow, or clear the name." | Clear the name, or change the workflow. |
| Deadline on a missing step | "This row has no *Step* step." | Clear it. |
| Publish time | "Use 24-hour time, e.g. 18:00." | `HH:MM`. |
| Priority | "Priority must be Normal or Urgent." | Use Normal or Urgent. |
| Older Needs Script / Needs Shoot columns | "Use Yes or No." | Yes or No. |
| Row | "This row is not in the selected plan." / "Only SM Manager and Admin can add or edit rows that are not approved yet." | Refresh the grid; approvers can change approved rows only. |

### Warnings (row still saves)

| Code | Message | Meaning |
|---|---|---|
| `TIGHT_SCHEDULE` | "Tight schedule: Reel · Full usually needs 3 days; this posts in 2 days." | Sooner than one day per production step. Quick fixes: move the date, or a shorter workflow. |
| `MONTH_MISMATCH` | "Posting date is outside the plan period (YYYY-MM)." | The row posts in another month. |
| `TIGHT_CREATION_BUFFER` | "Tight buffer: final creation stage is due on or after F-1 …" | The last production step is due less than a day before posting. |
| `WORKLOAD_SATURATION` | "Over limit: *Name* has N due this week." (in an upload: "…, including rows in this upload.") | That person is over their active step limit that week. |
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
| `TOO_MANY_ROWS` | "Paste at most 500 rows at a time." / "A working copy holds at most 500 rows." | Split the paste or upload. |
| `NO_ROWS` / `FILE_REQUIRED` | "The file has no plan rows under the header row." / "Choose an Excel or CSV file." | Check the file. |
| `UNREADABLE_FILE` | (the file could not be read) | Save it again as `.xlsx` from Excel or Google Sheets. |
| `VERSION_CONFLICT` | "This working copy was changed in another tab." | Handled for you: the newer copy is taken and your unsent rows are added. |
| `NOTHING_TO_SAVE` | "There is nothing in the working copy to save." | Add rows first. |
| `FORBIDDEN_ROLE` | "Only SM Manager and Admin can create or edit plans." | Planning permission needed. |

### Review errors (approver side)

| Code | Message | Cause → fix |
|---|---|---|
| `FORBIDDEN_APPROVAL` | "Plan rows can be reviewed only by a Creative Manager, a Marketing Growth Manager or an Admin." | Or the wrong lead for this calendar: Ads goes to the Growth Manager. |
| `SELF_DECISION` | "You added or submitted … Another approver decides …" | Another approver must decide. |
| `MESSAGE_REQUIRED` | "Write what should change." / "Write what should change in this plan." | A change request needs a message. |
| `NOTHING_WAITING` / `ROW_NOT_SUBMITTED` | "No row of this plan is waiting for review." / ""…" is not waiting for review." | Rows must be submitted first, or someone else already decided them. |

---

## 14. Statuses

**Row status:** `draft` (saved, not submitted) → `submitted` → `changes_requested` (sent back with a message, maybe suggested values) or `approved` (its steps are created; the row can still be edited, see below). Rows in your working copy have no status yet; they show **Ready / Needs fixes / Warning**.

**Plan status** (from its rows):

| Plan status | When |
|---|---|
| Draft | No rows, or only draft rows |
| Submitted | Some rows submitted, none sent back or approved |
| Changes requested | Some rows sent back, none approved |
| Approved with pending rows | Some approved, others still draft, submitted or sent back |
| Approved | Every row approved |

---

## 15. Submitting and reviewing

**What Submit fixes automatically before checking:**

- Normalises type names, e.g. "Carousel" becomes Carousel Post.
- **Automatic deadlines that have passed** since the row was saved are spread again from today. Hand-set ones are not touched.
- **Reel with no shoot and no source video:** switched to **Full** (Script + Shoot + Edit).
- **Blank brief:** filled from Remarks, the content link, or "Brief for *topic*".
- **Postable row with no posting owner:** gets the calendar's first active poster.

**What is checked at submit** is the same as on save, plus the brief and the row count. A posting date that has passed since saving blocks the submit; the grid warns before you click Submit ([section 11](#11-quick-fixes-for-dates)).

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

## 16. After approval

- **Each step becomes a work item**, assigned to its planned owner and due on its deadline. Owners get a notification. If a planned owner can no longer own the step, it is created **without an owner** and a "needs an owner" alert is sent.
- **Editing an approved row** (SM Manager, Admin, and this calendar's approvers) in the grid, the row panel, or the Plans tab (individual work: **Edit approved row**). The Plans tab form sends only the owners and deadlines changed in it, so it never undoes a Tracker reassign. The row stays approved and its steps follow:
  - Topic, brief, links, priority and other details: saved; step titles and priority follow, and each step owner gets a "Post details changed" notice.
  - A step owner or deadline: changed on the step, as in the Tracker. The new owner is notified, and the previous owner gets "Step reassigned" (work already done stays with the step).
  - The publish date: the steps that have not started move by the same number of days; started and finished steps keep their deadlines. The date cannot move before a started step's deadline: move that deadline first (or in the same edit).
  - Finished steps (approved or posted) keep their owner and deadline.
  - Type or workflow: only while no step has started; the old steps are replaced by the new workflow's and their owners are told. After work starts: "Work has started on this post, so its type or workflow can't change."
  - Each edit is listed in the row history as **Edited after approval**.
  - Approvers can edit approved rows only; adding rows, and editing rows not yet approved, stays with the SM Manager and Admin.
- **Deleting:** a row or plan can be deleted only while none of its steps has started. Once any step has started: "This post has started work and can't be deleted."
  - Deleting an **approved** row (or a plan that has approved rows) notifies every active Creative Manager, Marketing Growth Manager, Marketing Head, Production Head and Admin ("Approved post removed from the plan" / "Plan with approved posts deleted"), as well as the owners of the removed steps. The person deleting is not notified.
- **Turnaround and status columns** fill in as the work progresses.

---

## 17. Individual work

For a single piece outside the monthly plan:

1. Use *Add individual work* (Calendar header) or *+ New Deliverable* (dashboard).
2. Pick the calendar, then enter date, type, **workflow**, topic and brief:
   - Reel: *Full*, *Shoot + Edit*, *Edit only*. *Edit only* asks for the source video link.
   - Static or Carousel Post: *With content*, *Design only*.
   It is created as a one-row plan.
3. Submit it like a monthly plan. The same approver and the same validation apply.

It is listed in that month's plan grid and in the review grid with an **Individual** badge, and is edited from its own plan. **Type defaults to Static Post** if you leave it empty.

---

## 18. Troubleshooting: common problems

| Symptom | Likely cause | Fix |
|---|---|---|
| "Posting date … is in the past" | The posting date has passed (also for drafts saved earlier) | **Move to *date*** or **Remove row**; in bulk, **Select rows with date problems**. |
| "Tight schedule: …" warning | Posting sooner than one day per production step | Allowed. To clear it: **Move to *date*** or **Use *shorter workflow***. |
| "*Step* deadline … is in the past" | A deadline **you set by hand** has passed | **Use automatic deadlines**, or set a new date. (Automatic deadlines are never in the past.) |
| Rows disappeared after a reload | They shouldn't: the working copy is kept | Reopen the same calendar and month. If you were offline, the copy is on that device. |
| "Offline: kept on this device" | No connection, or the server is down | Keep working; it saves when the connection returns. |
| A worker is missing from a step's owner dropdown | No worker job role, or suspended | Team Directory → set a worker job role (they show **Can't own steps**); check they're active. |
| "No active person is named exactly …" | Name in Excel differs from the app | Click the suggested **Use *name***, or pick from the list. |
| Uploaded "Poster" rows got a Post step | Typed or uploaded `Poster` means **Static Post** | Use **Print Poster** for the printed poster. |
| Date read wrongly, or "could be … or …" error | Number-only date like `02/12/2026` | Write `2 Dec 2026`, or use real Excel dates. |
| "Edit only needs a source video link…" | Reel with Workflow *Edit only* and no footage link | Add a Drive / Docs link or upload, or change Workflow. |
| "Posting owner is required…" / "… is not a poster on …" | No poster chosen, or the SM Manager is limited to other calendars | Pick a poster for this calendar; check calendar limits in Access & Approvals. |
| "This month has more than one plan. Choose one first." | Two monthly plans exist for the month | Choose the plan in the selector, or delete the empty duplicate. |
| Approver can't approve an **Ads** plan | Ads is decided by the Marketing Growth Manager | Growth Manager (or Admin) approves. |
| Growth Manager got no **email** for a submitted plan | Plan submissions notify **in the app only** | Check the bell icon / Review Hub → Plans. |
| Upload says "The file has no plan rows under the header row." | Header row missing, or headers renamed | Use the downloaded template; row 1 = headers. |

---

## 19. What changed

The calendar upload workspace (December 2026) closed every gap this guide used to list:

| Gap | Now |
|---|---|
| 1. Automatic deadlines could land in the past | Never: spread evenly from today to the posting date when the usual offsets would be past ([section 8](#8-workflows-steps-and-deadlines)). |
| 2. Drafts went stale before submit | Passed automatic deadlines are spread again at save and submit; the grid warns "N rows now have dates in the past" with one-click fixes. |
| 3. "Poster" meant two types | The print type is **Print Poster** in the type list and template; "Poster" typed or uploaded means Static Post. Stored records keep working. |
| 4. No Brief, Publish Time, Priority, Program / Event in the template | Optional columns 23–26; older templates still upload. |
| 5. Individual Reels were always Full | The individual-work form has the Workflow choice. |
| 6. Workers without a worker job role were silently left out | Approve / invite warning to confirm; Team Directory shows **Can't own steps**. |
| 7. "Today" used the server clock | "Today" and every date comparison use the IST day; messages print the day you typed. |

Also new: the [working copy](#5-the-working-copy-nothing-is-lost) (uploads and unsaved rows autosave and resume), live checks with Ready / Needs fixes / Warning, close-name suggestions for unknown owners, stable auto-assign, a single error for a past posting date, and the **Tight schedule** warning. The old upload dialog on the Plans tab (`/calendar-plans/preview` and `/commit`) was removed: uploads go through the plan grid's working copy.
