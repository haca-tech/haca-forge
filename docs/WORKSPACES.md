# HACA Team-Space: workspaces and step submission

**Current as of:** 26 December 2026, from the code on `develop`.

**Precedence:**
- Where this file and the code disagree, the code wins.
- **VERIFY** marks what was not confirmed in the code.
- The redesign mockups of the workspaces (Batch 2 in [`/ui-redesign`](../ui-redesign/README.md)) are a proposal and are **not built**.

Related documents:
- Roles and who does which step: [ROLES_AND_FEATURES.md](ROLES_AND_FEATURES.md).
- Calendars, workflows and due dates: [CONTEXT.md](CONTEXT.md) §5.
- Visual rules for the workspace screens: [UI.md](UI.md) §6.

---

## 1. Status: built, but locked

The production workspaces are built but **switched off**. One switch in `@mmp/shared` controls them: `WORKSPACES_LOCKED = true` (`packages/shared/src/index.ts`). The workspaces are the Writing Studio, Shoot, Edit, Design and Post.

| Where | While locked |
|---|---|
| Web | Every workspace route renders `WorkspaceLockedPage` (`apps/web/src/pages/work/workspaces/WorkspaceLockedPage.tsx`): "This workspace is locked for now. Submit this step with a Google Drive link instead." It has two buttons: **Submit with a link** (opens the submit dialog on Work Detail) and **Back to the step**. My Work hides the workspace buttons. |
| API | Workspace-only writes (draft save, clip upload and edits, submit-clips) are refused with `423 WORKSPACES_LOCKED` (`apps/api/src/lib/workspaceLock.js`). Submitting a review step as a workspace version is refused with `409 USE_SUBMIT_LINK` (`transition.service.js`). Reads and every review route stay open. |
| Tests | `setWorkspacesLockedForTests` runs the unlocked code in tests only. |

To unlock, set `WORKSPACES_LOCKED` to `false`. No date has been set for it. **VERIFY** with the owner before relying on any workspace behaviour in §4.

## 2. How a step is submitted today

There is one submit dialog, `apps/web/src/components/StepSubmitDialog.tsx`, opened by the step owner from My Work or Work Detail. The owner first presses **Start**, which records their own `startedAt`. Nothing is sent until they accept the confirmation.

| Step | What the owner gives |
|---|---|
| Script, Content | One https link: Google Drive, Docs, Zoho or any https link. Required. |
| Shoot | An https link, optional ("Shoot done – Submit"; the approver can verify in person). Also the OK shot codes or camera file names, and the shoot done time, which cannot be in the future or before the step started. |
| Edit | One https link, optional |
| Design | Optional; one or more https links, one per slide or file |
| Post | The live post link only. The step is then marked **posted**. |

**Rules for all steps:**
- **Links:** at most 20 per submission (`MAX_SUBMIT_LINKS`). Links must be https (`DRIVE_LINK_ERROR`, `isWebLink`).
- **Late submissions:** the dialog asks why, using one of the `DELAY_REASONS`, with a short note. It suggests "Delayed by previous step" when the step reached its owner late (`GET /api/work/:id/delay-context`).
- **Rework:** a step sent back is resubmitted only after **Start rework**, with **Resubmit link**.

## 3. Review (open while the workspaces are locked)

Review happens in the **Review Hub** (`/feedback`) and the **Review Studio** (`/feedback/review-studio`, `/work/:id/review`). Review stays fully open while the workspaces are locked.

| Part | Behaviour |
|---|---|
| Link submissions | Opened in `LinkOpenerViewer`: every link in the version, with an embedded preview only for platforms that allow it |
| Approve | Needs a 1–5 star rating |
| Request revision | Needs one of the 7 canonical root causes (`CANONICAL_REVISION_ROOT_CAUSES`) and a comment |
| Shoot review | `ShootReviewView`: per-clip decisions (Approve or Reshoot Needed), a per-clip thread, Send Back, and Approve Step with a rating |
| Self-review | Never: nobody decides on their own work |
| Privacy | Comments, pins and rating feedback are visible to the step owner and to roles with `review.read_all`. The Viewer never sees them. |

Post has no review. The posting owner, an SM Manager, marks it posted.

## 4. The built workspaces (locked)

These screens exist in the code and run when unlocked (tests run them unlocked). Routes: `/work/:id/writing-studio` (also `/write`), `/work/:id/workspace`, `/shoot`, `/edit`, `/design` and `/post`. The step's stage decides which workspace opens. Files are in `apps/web/src/pages/work/writing-studio/` and `apps/web/src/pages/work/workspaces/`.

### 4.1 Writing Studio (Script, Content)

- **Editor:** a Word-style TipTap editor on a white A4 page.
  - Ribbon tabs: Home, Insert, Script, Review, View, File.
  - Fonts, styles, lists, tables and links; Find & Replace (Ctrl+F); version history.
  - Malayalam fonts: Manjari and Gayathri.
- **Sidebar tabs:** Brief, Script Tools, Comments.
- **Script tools:**
  - A scene table (Visual and Audio). Its visual rows feed a shot list.
  - A hook check, spoken-duration estimate with speaking pace, and reel target duration.
  - Snippets.
- **Teleprompter:** full screen.
- **Files:** import `.docx`; export `.docx`, `.txt` and PDF (through the browser's print).
- **Not built:** a caption and hashtag box with platform counters. It is deferred as a separate feature. The proposed design: written and approved on Script, shown read-only with Copy on Post, with Instagram 2,200 and LinkedIn 3,000 counters ([redesign summary](../ui-redesign/recommendations/redesign-summary.md) §12).

### 4.2 Shoot

- Script and shot list reference.
- Clip upload from a phone or computer (`UploadManager`), including recording a clip.
- Clip cards: take, shot link, duration, size and a 9:16 check.
- Each clip opens a player with its own discussion thread (`MediaThread`).
- **VERIFY** whether uploads resume after a dropped connection.

### 4.3 Edit

- Tabs: Master Cut & Live Chat, Upload Cut, Raw Footage, Approved Script, Version History.
- Pre-flight checks: 9:16 and 90 seconds or less.
- A revision checklist, where each comment can be marked addressed.

### 4.4 Design

- The approved copy beside the upload area: headline, subhead, body and call to action.
- Format guides (for example Feed Square and Story / Reel), multi-slide upload and ordering, and multi-page PDF.

### 4.5 Post

- The approved master to download.
- A post asset upload area.
- A pre-publish checklist: tagged handles, link sticker or bio link, cover frame.
- Optional posting notes, and the live URL.
- **No caption or hashtag copy** (not built; see 4.1).

### 4.6 Shared parts

| Part | What it does |
|---|---|
| `EarlierOutputsViewer` | Shows the approved outputs of earlier steps, read-only |
| `VideoPlayer` | Every control is 44 px and named, with timecoded comments as a list |
| Image pins | Include a keyboard "Add pin at centre" path |
| Share to chat | Owners and roles with `chat.share_asset` can share an approved asset as a media card |

Accessibility rules for these screens: [UI.md](UI.md) §6.6.

## 5. Timing in the workspaces

- A worker sees only their own due date and their own time since Start. There are no shared countdowns.
- Work time is the round submission minus the round start, minus blocked, pending and paused time (`submittedWorkTimeMs`).
- Timers are display-only and never trigger escalations.

## 6. Tests

Workspace and submit tests live in:
- `apps/web/src/pages/work/workspaces/__tests__/`
- `apps/web/src/pages/work/__tests__/`
- `apps/web/src/pages/feedback/review-studio/__tests__/`
- `apps/api/test/`, for example `link_submit_locked.test.js` and `media_and_shoot_workspace.test.js`.

The current suite totals are in the Phase D entry of `docs/PROGRESS.md`.
