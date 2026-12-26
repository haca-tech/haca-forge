# Component guidelines

Values are the tokens in [tokens.css](tokens.css). Where the two directions differ, the difference is noted as **Glass** or **Flat**.

## Spacing: 4-pt grid

`--s-1` 4 · `--s-2` 8 · `--s-3` 12 · `--s-4` 16 · `--s-5` 20 · `--s-6` 24 · `--s-8` 32 · `--s-10` 40 · `--s-12` 48.

- Inside a card: 16 on phones, 20 on desktop. Between cards: 16 on phones, 24 on desktop.
- Between a label and its input: 4. Between form fields: 16.
- Page gutter: 16 on phones, 32 on desktop. Content max width: 1280.

## Radii: three only

| Token | Value | Use |
|---|---|---|
| `--r-sm` | 8 | Inputs, buttons, chips with square corners, role badges, table cells |
| `--r-md` | 12 | Cards, menus, popovers, toasts |
| `--r-lg` | 20 | Modals, drawers, sheets and Glass panels |

Pills (`9999`) are not a radius in this system. Status chips use `--r-sm`, made fully round by their own height; buttons use `--r-sm`. Today's 32 and 24 px card corners are part of what makes dense lists look puffy.

## Shadows: two levels only

| Token | Value | Use |
|---|---|---|
| `--shadow-1` | `0 1px 2px rgba(17,19,24,.06), 0 1px 1px rgba(17,19,24,.04)` | Glass cards; Flat: sticky header when scrolled |
| `--shadow-2` | `0 12px 32px rgba(17,19,24,.16)` | Modals, drawers, menus, toasts (both directions) |

Flat cards have no shadow, only a 1 px `--border`.

## Buttons

| Variant | Look | When |
|---|---|---|
| **Primary** | ink background, white text | The **one** main action of a view: "New plan", "Submit link", "Approve" inside the review modal. One per view, at most. |
| **Secondary** | white, 1 px `--border-input`, ink text | Other actions: "Refresh", "Open", "Request changes" |
| **Ghost** | no border, `--text-2` text, `--surface-2` on hover | Repeated row actions: the "Review" in each attention row, "See all" |
| **Danger** | white, `--danger` text and border; solid `--danger` only inside the confirm dialog | "Delete", "Remove from team" |

- Height: 40 on desktop, **44 on phones**; the hit area is always ≥44×44 on touch. Padding is 16 horizontally, the label 14/500, and icons 16.
- Icon-only buttons carry an `aria-label` and a tooltip, and are 44×44 on phones.
- Read-only roles (Marketing Head, Production Head, Viewer) get **no** action buttons; the button is left out entirely, not disabled. Rows stay openable for reading, through the row link.
- Repeated rows never each get a primary button. Today, Review Hub shows 11 primary buttons and the old phone My Work showed 5 black "Submit link" buttons in a row. In the proposal, a row is a link and its action is a ghost button. The single primary action is "Submit link" on the "Right now" card only.

## Inputs

- Height 40 on desktop, 44 on phones. Text is 14 on desktop and **16 on phones**. The border is 1 px `--border-input` (3.10:1).
- The label sits above the input: 14/500, `--text-2`, never placeholder-only. Help text sits below: 12, `--muted`. The error goes below too: 12/500, `--danger`, with an icon, and the input border turns `--danger`.
- The focus ring is 2 px `--accent` with a 2 px offset, on every focusable element.
- Selects use the same box with a chevron. Search fields have a leading icon and a clear button.

## Cards

- Flat: white, 1 px border, `--r-md`, no shadow. Glass: white, `--shadow-1`, `--r-md`, inside a translucent `--r-lg` panel.
- Card header: title 16/600, optional count in `--muted` 14, and at most one ghost action on the right ("See all").
- Summary tiles: the label is 14 `--text-2`, the number 24/700 tabular, and the meta 12 `--muted`. The whole tile is a button that opens the list drawer (it already does today). It has a fixed height, so the figures arriving does not shift the layout: the dashboard measured CLS 0.64 because the tiles and lists had no reserved size.

## Tables, and the phone card list

Desktop table:
- The header row is 12/500 `--text-2` on `--surface-2`, sticky. Rows are 48 high, 14 text, 1 px `--border` dividers, and `--surface-2` on hover.
- The first column is the link. Actions sit in the last column, as ghost buttons or one overflow menu.
- **Paging is required**: see [Paging: one pattern](#paging-one-pattern). The default sort is newest or soonest first. Today, `/work` loads 1,422 rows oldest first, and the Tracker tab is 110,277 px tall.

Phone, at ≤640 px, the same data becomes a **card list**:
- Line 1: title 16/600. Line 2: calendar dot, calendar name and step, 14 `--text-2`. Line 3: status chip and due date.
- The whole card is the tap target (≥44 high). At most one trailing action.
- Same paging pattern as desktop.

## Paging: one pattern

Every list in the app uses the same pattern, on desktop and phone: tables, card lists, queues, feeds, search results and drawers.

- The first load shows **25** rows.
- Below the list sits a footer line with the total: **"Showing 25 of 312"**, plus the sort in `--muted` when it is not obvious ("soonest deadline first").
- Under it, one secondary button: **"Load more"**. It appends the next 25 and the count updates ("Showing 50 of 312"). While loading, the button shows a spinner and reads "Loading…"; the rows above stay put.
- When everything is shown, the button goes away and the line reads "Showing 312 of 312".
- Lists of 25 or fewer show only the line ("Showing 6 of 6").
- No page numbers and no next/previous arrows. A filter change resets the list to the first 25 and scrolls to its top.
- Keyboard and screen readers: the button is a real `<button>`. After loading, focus moves to the first new row, and the count is announced (`aria-live="polite"`).
- Table headers stay sticky while scrolling through appended rows.

## Tabs

- Underline tabs: 14/500, 44 high on phones. The active tab is ink text with a 2 px ink underline.
- Counts sit in brackets in `--muted`: "Plans (3)".
- On phones, tabs scroll sideways with a fade at the edge, and never wrap to two lines.
- Tabs replace the nested menus: Team (Directory · Workload), Work (All · Issues and Blockers), Admin (Access Requests · Access & Approvals · Live Status).

## Chips

- **Status chip:** 24 high, 12/500, a 6 px dot, `white-space: nowrap`. Colours as in [color-palette.md](color-palette.md).
- **Role badge:** 24 high, 12/500, square corners (`--r-sm`), no dot. The label is always the display title ("Creative Manager", never `creative_lead`).
- **Filter chip:** 32 high (44 hit area on phones), white with a border. Selected: `--accent-soft` with `--accent` text and a check icon.

## Navigation

### Desktop: sidebar

- 240 wide, can collapse to a 72 icon rail. It has the full lockup at the top; on a collapsed rail, the mark.
- Items: 40 high, 16 icon, 14/500 label, with the label always visible when expanded. The active item is ink text on a white pill, with an ink bar on its left edge (Glass), or ink text on `--surface-2` with an ink bar (Flat).
- Settings and Sign out live in the account menu (avatar, bottom of the sidebar), not as a separate rail item. This fixes the Settings double-active bug (`Layout.tsx:950-952`).
- No nested dropdowns, and no group headings that open and close.

### Phone: bottom bar plus "More"

- The bottom bar holds 4 items plus "More". Each is 56 high, the label is 12/500 and always shown, and the icon is 24. It sits above the home indicator (safe-area inset).
- "More" opens a sheet listing the rest of the role's menu, plus the account and Settings.
- The header holds the page title, search, chat and the bell.

### Menu per role, at most 8

The code today gives 9-12 items to most roles ([roles.md](roles.md)). The proposal keeps every page and folds some into tabs:

| Role | Proposed menu (desktop order) | Phone bar (4 + More) |
|---|---|---|
| Executive | My Work · Calendar · Published · Review Hub · Notifications (5) | My Work · Calendar · Review Hub · Notifications · More |
| SM Manager | Dashboard · My Work · Calendar · Published · Work · Review Hub · Team · Reports (8) | Dashboard · My Work · Calendar · Work · More |
| Creative Manager, Marketing Growth Manager | Dashboard · Calendar · Published · Work · Review Hub · Team · Reports (7) | Dashboard · Review Hub · Calendar · Work · More |
| Marketing Head, Production Head | Dashboard · Calendar · Published · Work · Review Hub · Team · Reports (7) | Dashboard · Calendar · Work · Reports · More |
| Admin | Dashboard · Calendar · Published · Work · Review Hub · Team · Reports · Admin (8) | Dashboard · Review Hub · Work · Team · More |
| Viewer | Dashboard · Calendar · Published · Work · Reports (5) | Dashboard · Calendar · Work · Reports · More |

Where each page moved:
- **Team** = Team Directory + Team Workload, as tabs.
- **Work** gains an "Issues and Blockers" tab. Issues are blocked steps of work, so they sit with work.
- **Admin** = Access Requests + Access & Approvals + Live Status, as tabs. The pending count shows on the Admin item.
- "Creative Calendar" shortens to "**Calendar**", the plain word.
- For roles other than Executive, Notifications stays the bell in the header.

### Presence

The brief rules out green online dots. Today, Live Status (admin only) shows "Active now" with a green dot. In the proposal, Live Status keeps the feature but shows plain text: "Active now" or "Last seen 12 min ago", in `--text-2`, with no coloured dot and no avatar ring. Avatars elsewhere (header, chat, assignments) carry no presence indicator.

## Fairness rules carried into every screen

- No leaderboards, rankings, "fastest" or speed comparisons. People are listed alphabetically, never by output.
- A rating average shows only once a person has **3 or more** ratings. Below that: "Not enough ratings yet (2 of 3)".
- A worker sees their **own** due date and their **own** time since they pressed Start ("Working for 1 d 2 h"). No shared countdowns, and no timers counting down to a publish date.
- Read-only roles see no action buttons. Viewer and Executive see no other person's email, phone or WhatsApp (see [roles.md](roles.md)).

## Empty, loading and error states

| State | Pattern | Example copy |
|---|---|---|
| **Empty** | Inside the card: a 24 icon in `--muted`, one line 14/500 `--text`, one line 14 `--muted`, and at most one secondary action | "Nothing needs you right now." / "New reviews and requests will show here." |
| **Empty with a filter** | The same, plus a "Clear filters" ghost button | "No steps match these filters." |
| **Loading** | Skeleton bars the size of the final content, with no spinner on first load; a soft 1.2 s pulse; `aria-busy="true"`. Reserved height means no layout shift. | — |
| **Refreshing** | Content stays; a small spinner replaces the refresh icon; "Updating…" in the meta line | "Updated just now" |
| **Error, nothing loaded** | A card with a `--danger` icon, one line, and a "Try again" secondary button | "Could not load the dashboard." |
| **Error, old data shown** | A warning banner above the content, which stays | "Could not refresh; showing the last figures." |
| **No access** | A full page with the mark, one line, and a link home | "This page is not part of your role." |

The copy is short and plain, and never blames the user.
