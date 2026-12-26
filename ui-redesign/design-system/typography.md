# Typography

## One family

**Plus Jakarta Sans** is the only family for the interface, in both directions. It is already loaded by `apps/web/index.html` (Google Fonts, weights 300-800) and is the Tailwind `font-sans`.

Today, the header, rail and drawer use the system font while the content uses Jakarta. The audit saw two families on one screen. The proposal drops the system font from the shell.

**One exception, for content:** Malayalam text in the Writing Studio and Design workspace uses **Manjari** (body) and **Gayathri** (headings), as `index.css` l.592-595 does today. These fonts are for the user's own writing, not the interface around it. The mockups load them the same way the app does.

Numbers in tables and counters use `font-variant-numeric: tabular-nums`, so columns line up.

## Scale

Six sizes, no others. This is the brief's 12/14/16/20/24/32.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `--fs-32` | 32 / 40 | 700 | Page title on desktop ("Dashboard", "My Work") |
| `--fs-24` | 24 / 32 | 700 | Page title on phones; big numbers in summary tiles |
| `--fs-20` | 20 / 28 | 600 | Section titles ("Needs attention"), modal titles |
| `--fs-16` | 16 / 24 | 600 for a card title, 400 for body | Card titles; **all phone inputs** (stops iOS zoom); phone body text |
| `--fs-14` | 14 / 20 | 400 body, 500 labels and buttons | Desktop body text, table cells, buttons, form labels |
| `--fs-12` | 12 / 16 | 500 | Meta only: chips, timestamps, counts, the badge on a menu item. Never a whole paragraph. |

Rules:
- Nothing is smaller than 12 px. The audit counted 574 uses of 9-11 px. These map to 12 (chips and meta) or 14 (anything a person reads as a sentence).
- On phones, body text is 16 px. Desktop body text is 14 px.
- Four weights: 400 body, 500 labels and buttons, 600 titles, and 700 for page titles and tile numbers only. Drop 800 (today's titles are `font-extrabold`) and 300.
- Letter spacing is 0, except `-0.01em` on 24 and 32.
- Keep text in sentence case. No all-caps labels: today's uppercase micro-labels at 10 px become 12 px sentence case in `--muted`.
- Line length on prose (descriptions, feedback text) is at most 72 characters.

## Malayalam sample (Writing Studio)

```css
.ml-body    { font-family: 'Manjari', 'Plus Jakarta Sans', system-ui, sans-serif; font-size: 20px; line-height: 1.7; }
.ml-heading { font-family: 'Gayathri', 'Plus Jakarta Sans', system-ui, sans-serif; font-size: 24px; line-height: 1.5; font-weight: 700; }
```

Malayalam needs taller lines than Latin text, because of stacked conjuncts and vowel signs below the line. Its body uses the 20 px step with a line height of 1.7 (34 px), inside the writing area only; the interface around it stays on the scale above. Phase B mocks the Writing Studio with a real Malayalam script excerpt.
