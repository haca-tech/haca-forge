# Team-Space UI redesign (proposal)

This is a design proposal for the Team-Space web app (`apps/web`). It contains only static HTML mockups, screenshots and documents. Nothing in `apps/` or `packages/` changes, and the mockups add no npm dependencies.

- **Branch:** `ui-redesign`. Not merged and not pushed.
- **Audit it answers:** `docs/UI_UX_AUDIT_REPORT.md` on `develop`.
- **Start here:**
  - [recommendations/redesign-summary.md](recommendations/redesign-summary.md): the summary, the improvements, old against new, the components, the implementation plan, and the list of bugs and gaps.
  - [review.html](review.html): open it in a browser to see every page new and old, desktop and phone, with captions.

## Folders

| Folder | What it holds |
|---|---|
| [design-system/](design-system/) | `tokens.css` (colours, type, spacing, radii); [color-palette.md](design-system/color-palette.md); [typography.md](design-system/typography.md); [component-guidelines.md](design-system/component-guidelines.md) (menus, paging, states, fairness rules); [roles.md](design-system/roles.md) (the 8 roles in the code and what each sees) |
| `mockups/desktop/`, `mockups/mobile/` | One HTML file and one PNG per page, at 1440 × 900 and 390 × 844. `mockups/mockup.css` is the shared stylesheet. |
| `old/` | Captures of the current app, taken from local demo data, for side-by-side comparison |
| [recommendations/](recommendations/) | `redesign-summary.md` |
| `tools/` | Node scripts that generate the mockups, the screenshots and the gallery |

## What is drawn

**Phase A: dashboards and My Work** (`tools/build.mjs`)
- Creative Manager dashboard
- SM Manager dashboard
- Admin dashboard
- Marketing Head dashboard (read-only)
- Executive My Work

**Phase B: 52 pages and states in 4 batches** (`tools/batch1.mjs` to `tools/batch4.mjs`)
1. **Batch 1:** Calendar (month, plans, tracker), plan grid and review, work items, work detail, Issues & Blockers.
2. **Batch 2:** Review Hub, Review Studio (video, image, script, shoot), and the Writing, Design, Shoot, Edit and Post workspaces.
3. **Batch 3:** Team Directory and Workload, the worker profile (6 tabs and the admin view), My Profile, Edit Profile, avatar crop, Settings.
4. **Batch 4:** Chat (list, thread, read-only), Notifications, Reports, Published, Admin (three tabs and two modals), the sign-in and password pages, and the loading, error, empty and no-access states.

Gallery captions mark anything the code could not confirm as **VERIFY**.

## Regenerate

Run these from the repository root with Node 20 or later. Chrome is needed for the screenshots.

```sh
node ui-redesign/tools/build.mjs     # Phase A HTML
node ui-redesign/tools/phaseb.mjs    # Phase B HTML, and tools/pages.json
node ui-redesign/tools/shoot.mjs     # PNG screenshots of every mockup (headless Chrome, port 9361)
node ui-redesign/tools/review.mjs    # review.html
```

- `shoot.mjs` takes the Chrome path and port as optional arguments: `node ui-redesign/tools/shoot.mjs "<chrome.exe>" 9361`.
- To shoot only some pages, set `ONLY` to a regular expression on file names, for example `ONLY=chat`.
- For each page, `shoot.mjs` reports horizontal overflow and the number of text elements under 12 px. Both should be false or 0.

## Rules the mockups follow

- **Menus:** at most 8 items per role, plain words, no nested dropdowns.
- **Read-only roles:** no action buttons. Contact details are hidden where the code hides them.
- **Fairness:**
  - No leaderboards or rankings.
  - Rating averages only after 3 ratings.
  - Workers see their own due date and their own time since Start, never a shared countdown.
  - No presence dots.
- **Accessibility:** touch targets of 44 px or more; body text 14 px on desktop and 16 px in phone inputs; nothing under 12 px; WCAG AA contrast.
- **Content:** every feature in the code is kept, and none is invented.
