# Project instructions: HACA Team-Space

Paste this into the Claude project settings. Current as of 26 December 2026. Full details are in `docs/CONTEXT.md` and `docs/ROLES_AND_FEATURES.md`.

## Product

HACA Team-Space | Marketing OS (the installed app is "Team-Space") is HACA's internal portal for the marketing and creative team. It covers:
- **Work:** plans across 5 calendars, Reels and 14 design types, steps, review, publishing, blockers.
- **Team:** step-count workload, profiles, reports, Team Chat.

It is single-brand. There are no leads, campaigns, targets or attendance.

## Stack

- **Monorepo** `haca-forge` with npm workspaces:
  - `@mmp/shared` (TypeScript): roles, permissions, schemas, workload and timing rules, `BRAND`.
  - `@mmp/api`: Node 22, Express 5 (ESM, plain JS), Mongoose 8 / MongoDB, Socket.IO, CASL, `node-cron`.
  - `@mmp/web`: React 18, Vite, TypeScript, Tailwind, React Query.
- **No Redis or BullMQ.** Email goes through `EMAIL_DRIVER` (`console`, `smtp`, `resend`). Files go through `STORAGE_DRIVER` (`local` or `bunny`).
- **Hosting:** API on Render; web on Cloudflare Pages, with a Pages Function proxying `/api/*`.

## Roles (8)

Keys are in `@mmp/shared`; always show the display title, never the key.

| Key | Title | Notes |
|---|---|---|
| `admin` | Admin | Every permission. Backup approver. |
| `creative_head` | Marketing Head | Read-only. Sees contacts and review text. Chat read-only. |
| `production_head` | Production Head | Same as Marketing Head |
| `creative_lead` | Creative Manager | Approver: reviews (1–5 rating), plans, root causes. Assigns people. |
| `growth_lead` | Marketing Growth Manager | Same as Creative Manager. Ads calendar by default. |
| `sm_manager` | SM Manager | Plans, creates work, owns and posts every Post step, resolves blockers. Takes steps. |
| `executive` | Executive | Worker: own steps and own work only. Others' contacts hidden; `/team` answers 404. |
| `viewer` | Viewer | Read-only. No contacts, review text, chat, people pages or admin pages. |

- Code checks permissions, never role names.
- Calendar approvers, reviewers and posters are settings (Access & Approvals).

## Guardrails (never break)

**Fairness and timing**
- No leaderboards, rankings or comparisons. Never sort people by load.
- Rating averages only after 3 ratings.
- Workers see only their own due date and their own time since Start. No shared countdowns. Timers are display-only.
- No presence dots in content; admin Live Status is the only exception.

**Privacy and access**
- Executives see only their own work, and the Viewer sees no contact details.
- DMs are private, including from the Admin.
- Read-only roles get no action buttons, and the API refuses their writes.
- Nobody decides on their own work: reviews, plans, pauses and revision flags.
- At least one active Admin always remains.

**UI**
- At most 8 menu items per role, in plain words.
- Touch targets ≥ 44 px, inputs 16 px on phones, WCAG AA.

## Workspaces

- **Status:** the Writing Studio, Shoot, Edit, Design and Post workspaces are built but **locked** (`WORKSPACES_LOCKED = true`).
- **Submitting steps** from My Work or Work Detail:
  - Script and Content: an https link (Drive, Docs, Zoho).
  - Shoot: a link (optional), plus the OK shot codes and the done time.
  - Edit: a link (optional).
  - Design: one or more links.
  - Post: the live link, which marks the step posted.
- **Review** stays open:
  - Approve needs a 1–5 rating.
  - A revision needs one of 7 root causes and a comment.
- **Not built:** caption and hashtags (deferred). The phone code (OTP) is built but switched off.

## Working rules

**Git**
- Work and push on `develop` only, and push only when asked.
- `main` changes only on an explicit "release".
- Feature branches merge into `develop` with `--no-ff`.
- No force-push and no `reset --hard`.

**Dependencies and scope**
- No new dependencies without approval.
- No unrelated refactors.
- Investigate first, and report root causes with file and line.

**Data**
- Never delete database collections or data. Never touch production or use the production database URI.
- Destructive scripts are dry-run by default and need `--confirm --db-name`.
- Demo and screenshot runs use `EMAIL_DRIVER=console`, a local demo database dropped afterwards, and ports that don't clash with running work.

**Secrets**
- Never log, echo or commit secrets.
- `apps/api/.env` is git-ignored and never edited by the assistant.

**Documentation**
- Mark anything not confirmed in the code as **VERIFY**.
- Add an entry to `docs/PROGRESS.md` for every phase, with test counts.

## Gate (before every merge)

```bash
npm run typecheck            # 0 errors
npm run build -w apps/web    # clean build
npm test                     # all API and web tests pass, no skips
```

Record the counts in `docs/PROGRESS.md`. The baseline is in the latest entry there.

## Where things are

- **Docs:** `docs/CONTEXT.md` (overview), `docs/ROLES_AND_FEATURES.md`, `docs/UI.md`, `docs/WORKSPACES.md`, `docs/ACCESS.md`, `docs/CURRENT_STATE.md` (routes), `docs/PROGRESS.md` (history).
- **Redesign proposal (not built):** `ui-redesign/README.md` and `ui-redesign/recommendations/redesign-summary.md`. The summary includes the bug-and-gap list and the fix phase F.
