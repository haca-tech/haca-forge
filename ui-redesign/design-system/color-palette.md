# Colour palette

All ratios are WCAG 2.1 contrast ratios, worked out from the hex values (sRGB relative luminance). AA requires **4.5:1** for text, **3:1** for large text (≥24 px, or ≥18.7 px bold) and **3:1** for UI boundaries and icons that carry meaning.

## Why this palette, against the Tile H brand

The Tile H mark and the HACA Team-Space lockup are **black on white** (`apps/web/public/brand/mark.svg`, `haca-teamspace-lockup.png`); there is no brand colour beyond black. So:

1. **Ink is the brand.** Primary buttons, the active menu item and the logo all use near-black `#111318`. This is the same black family as the mark, softened slightly so large dark areas are less harsh than `#000`.
2. **One accent, used for function only.** Links, focus rings, selected tabs and the selected calendar day use `#2F5BEA`. It does not compete with the logo, because it never fills large areas or primary buttons.
3. **Status colours carry the meaning.** Everything else stays neutral, so an amber "Waiting for approval" chip or a red "Blocked" chip stands out without decoration.
4. Today's soft blue `#7FA3DC` and coral `#D86A68` stay as **tints and dots only**. Both fail as text on white (2.57 and 3.40).

## Neutrals (shared by both directions)

| Token | Hex | Use | On `#FFFFFF` | On canvas |
|---|---|---|---|---|
| `--ink` | `#111318` | Headings, primary button, active menu item | 18.58 | 17.33 (flat) / 14.29 (glass) |
| `--text` | `#1F2430` | Body text | 15.52 | — |
| `--text-2` | `#4B5563` | Secondary text, labels | 7.56 | 7.05 / 5.81 |
| `--muted` | `#5B6472` | Meta text: dates, counts, "Updated just now" | 5.98 | 5.58 / 4.60 |
| `--border` | `#E4E7EC` | Card and table dividers (decorative only) | — | — |
| `--border-input` | `#8A93A3` | Input, select and checkbox outlines | **3.10** (meets the 3:1 UI rule) | — |
| `--surface` | `#FFFFFF` | Cards, tables, modals | — | — |
| `--surface-2` | `#F9FAFB` | Table header, hover row | — | — |

Today, input outlines are `rgba(...)` borders of about 1.5:1, which fails the 3:1 rule for UI boundaries (WCAG 1.4.11). `--border-input` fixes this.

The current muted grey `#586170` (6.25 on white) stays close: `#5B6472` is the same hue, tuned so it still passes on the glass canvas (4.60).

## Direction canvases

| | Direction 1 "Refined glass" | Direction 2 "Flat SaaS" |
|---|---|---|
| Page background | `#DDE2EB`, the current canvas, kept | `#F6F7F9` |
| Panels | `rgba(255,255,255,.72)` with a 16 px blur; text sits on an opaque `#FFFFFF` card inside it | none: cards sit on the canvas |
| Cards | `#FFFFFF`, 1 px `rgba(255,255,255,.9)` edge, shadow level 1 | `#FFFFFF`, 1 px `--border`, no shadow |
| Muted text on canvas | 4.60 (passes, with little margin; only page subtitles sit straight on canvas) | 5.58 |

The glass direction never puts small text on a translucent layer. The audit measured text on 38 %-white blur panels varying with what is behind it, so text always sits on a solid card.

## Accent and system messages

| Token | Text / bg | Ratio | Use |
|---|---|---|---|
| `--accent` | `#2F5BEA` on `#FFFFFF` | 5.52 | Links, selected tab underline, focus ring (2 px + 2 px offset) |
| `--accent` on `--accent-soft` `#EAF0FE` | | 4.83 | Selected filter chip, selected row |
| `#FFFFFF` on `--accent` | | 5.52 | Not used for buttons (primary is ink); kept for the focus badge only |
| `--danger` | `#B42318` on `#FFFFFF` / on `#FDECEA` | 6.57 / 5.75 | Error text, danger button, "1 day overdue" text |
| `--warning` | `#8A5A00` on `#FFF4DB` | 5.42 | Warning banner ("Could not refresh; showing the last figures.") |
| `--success` | `#1E6B45` on `#E6F4EC` | 5.71 | "Saved" toast, success banner |

The accent is **not** used for presence. There are no green online dots anywhere; see the Live Status note in [component-guidelines.md](component-guidelines.md#presence).

## Step status colours: kept from the code

These come from `apps/web/src/index.css` (status tones, about l.346-353), unchanged except where marked.

| Status | Background | Text | Ratio | Change |
|---|---|---|---|---|
| Locked | transparent, dashed border | `#586170` | 6.25 | none |
| Not started | `rgba(39,50,71,.08)` (≈`#EEF0F3`) | `#3A4150` | 8.96 | none |
| In progress | `#DCE6F6` | `#23457C` | 7.54 | none |
| Waiting for approval | `#F3E7CF` | `#684811` | 6.79 | none |
| Changes requested | `#F8DFDD` | `#8B2D2A` | 6.62 | none |
| Approved / Done | `#DBEEE2` | `#1E5A3C` | 6.71 | none |
| Blocked / Paused | `#D86A68` | `#0B0B0D` | 5.79 | none to the colour; see "Overdue" below |
| Posted | `#FFFFFF`, ink border | `#0B0B0D` | 19.66 | none |

**One proposed change: "N days overdue" stops being a chip.** Today, overdue uses the solid coral Blocked chip, so a card can show two loud red chips ("Blocked", "1 day overdue"), and on the old dashboard most cards showed one. In the proposal, overdue is **text with a clock icon in `--danger`** after the due date: "Due 25 Dec · 1 day overdue". It is just as visible, and it no longer looks like a second status. Only Blocked and Paused stay as the solid chip.

The step-status chip never wraps ("Approv/ed" in the audit). Chips are `white-space: nowrap`, and the row wraps around them instead.

## Role badge colours: kept from the code

Same values as `apps/web/src/index.css` (about l.446-461). All pass AA:

| Role (display title) | Bg | Text | Ratio |
|---|---|---|---|
| Admin | `#E6E2F2` | `#46376F` | 8.11 |
| Marketing Head | `#E1E5EC` | `#2B3240` | 10.18 |
| Production Head | `#E3E7EE` | `#33405A` | 8.37 |
| Creative Manager | `#F2E3D6` | `#76401C` | 6.64 |
| Marketing Growth Manager | `#F3E6CF` | `#6A4710` | 6.75 |
| SM Manager | `#DCE6F6` | `#23457C` | 7.54 |
| Executive | `#DBEEE2` | `#1E5A3C` | 6.71 |
| Viewer | `#E8E8E4` | `#45453D` | 7.87 |

Note: the SM Manager badge uses the same colours as "In progress", and Executive the same as "Approved". The shapes differ (a role badge is a square-cornered tag with no dot; a status chip is a pill with a dot), so the meanings don't mix up. Colour is never the only signal: both always carry their text.

## Calendar colours: kept

| Calendar | Dot |
|---|---|
| SM Calendar | ink `#111318` |
| Sales Calendar | blue `#7FA3DC` |
| Ads Calendar | coral `#D86A68` |
| Academics & Management Calendar | grey `#5B6472` |
| Other | outline only |

The dots are decorative and always sit next to the calendar name, so their 2.6:1 is acceptable. Where a calendar appears without its name, as in a calendar-grid cell, the cell shows the short name ("SM", "Sales", "Ads", "A&M", "Other").
