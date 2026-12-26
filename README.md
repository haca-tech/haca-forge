# HACA Team-Space | Marketing OS

HACA's internal operations portal for the marketing and creative team. It covers two areas:
- **Work:** plans, deliverables, steps, review, publishing, blockers.
- **Team:** step-count workload, profiles, reports, chat.

The installed app is called **Team-Space**.

Project context, roles and rules: [docs/CONTEXT.md](docs/CONTEXT.md).

---

## Monorepo

```
haca-forge/
├── apps/
│   ├── api/        # Express 5 (Node 22, ESM) API, Socket.IO, node-cron scheduled jobs
│   └── web/        # React 18 + Vite + TypeScript + Tailwind CSS
├── packages/
│   └── shared/     # @mmp/shared: roles, permissions, Zod schemas, workload and timing rules, BRAND
├── functions/      # Cloudflare Pages Function: proxies /api/* to the API
├── docs/           # Context, roles, UI, workspaces, progress log
├── ui-redesign/    # Redesign proposal: mockups and recommendations (not built)
├── render.yaml     # API service on Render
└── .nvmrc          # Node 22
```

**Infrastructure:**
- There is no Redis and no BullMQ: both were removed in November 2026. Scheduled jobs run with `node-cron` inside the API process, and email is sent directly.
- MongoDB is the only service you need to run.

## Local development

### 1. Prerequisites

- **Node.js** 22 or later.
- **MongoDB**, either:
  - a local install, started with `npm run db:start` on Windows (runs `mongod` on 127.0.0.1:27017 with `.mongodb_data`); or
  - a MongoDB Atlas database (see [docs/ATLAS.md](docs/ATLAS.md)).

### 2. Install and build the shared package

```bash
npm install
npm run build -w packages/shared
```

### 3. Configure the API

- Create `apps/api/.env`. It is git-ignored; never commit it.
- Required: `MONGODB_URI` and the JWT secrets.
- Optional:
  - `PORT`: default 8080.
  - `FRONTEND_URL`: default `http://localhost:5173`.
  - `EMAIL_DRIVER`: `console` (default), `smtp` or `resend`.
  - `STORAGE_DRIVER`: `local` (default) or `bunny`.
- The full list is in `apps/api/src/config/env.js`.

### 4. Create the first admin

```bash
npm run seed:admin
```

- This creates the admin from `ADMIN_SEED_EMAIL` and `ADMIN_SEED_PASSWORD` in `apps/api/.env`.
- Demo users: `node apps/api/scripts/reset-and-seed.js`. It is a dry run by default and needs `--confirm --db-name=<db>` on a local database.

### 5. Run

```bash
npm run dev
```

- API: `http://localhost:8080`. Health routes: `/api/status`, `/api/health`, `/api/ready`.
- Web: `http://localhost:5173`. Vite proxies `/api` to the API.

## Checks (the gate before every merge)

```bash
npm run typecheck          # @mmp/shared and @mmp/web (tsc --noEmit); the API is plain JS
npm run build -w apps/web  # production web build
npm test                   # API and web test suites (Vitest)
npm run check:syntax       # API syntax check
```

There is no lint script. The latest test counts are in [docs/PROGRESS.md](docs/PROGRESS.md).
