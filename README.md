# EnterpriseX ERP

EnterpriseX is a modular, full-stack ERP reference implementation covering **finance, procurement, inventory, sales, reporting, approvals, integrations and audit**. It is structured as a 15-assessment, 1,500-point hands-on build: PostgreSQL is the system of record, Express supplies the REST API, Next.js App Router supplies the UI, and FastAPI supplies finance calculation and analytics helpers.

> **Status snapshot (2026-11-29).** The Prisma model, initial migration, idempotent seed, shared RBAC rules, Express API (all domain routers), Next.js App Router UI and FastAPI service are implemented and were verified locally: 10 API tests, 11 Python tests, a clean production build, live P2P/O2C workflows and browser-rendered pages all passed. Docker manifests, CI workflow and Postman collection are present but container/CI runs were not executed here. See [docs/VERIFICATION.md](docs/VERIFICATION.md) for the executed commands, [Known limitations](#known-limitations) and [docs/SUBMISSION.md](docs/SUBMISSION.md) for the exact status of each assessment. Re-verify on a clean machine before claiming points.

## Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Quickstart](#quickstart)
- [Demo accounts](#demo-accounts)
- [Scripts](#scripts)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security and responsible use](#security-and-responsible-use)
- [Known limitations](#known-limitations)
- [Submission checklist](#submission-checklist)

## Overview

The system is split by **entity ownership** so that one module writes each aggregate and other modules consume it through APIs or read-only projections:

| Capability | Owner |
| --- | --- |
| Identity, roles, refresh tokens, audit writes | Express API (`apps/api`) |
| Masters (organizations, branches, warehouses, vendors, accounts, periods) | Express API + Prisma |
| Procurement (PO, goods receipt), inventory (stock ledger), sales | Express API + Prisma |
| Finance journals, reconciliation, tax calculation, exports | Express API owns records; FastAPI computes/validates |
| UI and role-to-module navigation | Next.js (`apps/web`) |
| Durable state | PostgreSQL (`pgdata` volume) |
| Optional cache/job coordination | Redis (`USE_REDIS=false` by default) |

Money is stored as `Decimal(14,2)` in PostgreSQL, not floating point. All API responses use a consistent `{ success, data|error, meta.requestId }` envelope.

## Architecture

```mermaid
flowchart LR
  Browser[Browser / Next.js App Router] -->|REST + Bearer JWT| API[Express API :4000]
  Browser -->|analytics/tax helpers| FA[FastAPI :8001]
  API -->|Prisma| PG[(PostgreSQL 16)]
  API -.optional cache/jobs.-> R[(Redis 7)]
  FA -.read-only projections.-> PG
  API -->|audit rows| PG
  subgraph Compose[Docker Compose private network]
    API
    FA
    PG
    R
  end
```

Detailed boundaries, data flows, NFRs and incident simulation are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The database model and ER diagram are in [docs/DATABASE.md](docs/DATABASE.md). The implemented endpoint contract is in [docs/API.md](docs/API.md).

## Tech stack

| Layer | Technology | Notes |
| --- | --- | --- |
| UI | Next.js 15, React 19, TypeScript, Tailwind CSS, MUI, TanStack Query, Recharts | App Router pages under `apps/web/app`; workspace `@enterprisex/web` |
| API | Express 4, TypeScript, Zod, Helmet, CORS, express-rate-limit | workspace `@enterprisex/api`; rate limiter is in-memory |
| Auth | bcryptjs, jsonwebtoken (access + rotating refresh), hashed refresh tokens | RBAC from `packages/shared` |
| ORM / DB | Prisma 6, PostgreSQL 16 | `apps/api/prisma/schema.prisma`, Decimal money, committed initial migration |
| Analytics service | FastAPI, Pydantic v2, SQLAlchemy 2, pg8000, pytest | Python 3.13 image; 11 offline API tests |
| Cache/jobs | Redis 7 via ioredis | Optional; disabled by default |
| Tooling | npm workspaces, tsx, TypeScript, Vitest, concurrently | Root `package.json` |
| Delivery | Docker Compose, multi-stage Dockerfiles, GitHub Actions | Root build context for images; non-root runtime users |

## Prerequisites

- **Node.js >= 20** (Node 22 recommended; images use `node:22-alpine`)
- **Python >= 3.11** (3.13 recommended; finance image uses `python:3.13-slim`)
- **PostgreSQL 14+** (Compose uses `postgres:16-alpine`), reachable at the URL in `.env`
- **Redis 7** — optional; set `USE_REDIS=false` and skip the Redis container if not needed
- **Docker + Docker Compose v2** — optional but recommended for a one-command environment
- A local `.env` created from `.env.example` (never commit it)

## Quickstart

From the repository root, in order:

```bash
npm install
cp .env.example .env
# Edit .env: replace the JWT secrets with long random values.
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

What each step does:

1. `npm install` installs all npm workspaces (`apps/api`, `apps/web`, `packages/shared`).
2. `cp .env.example .env` creates local configuration; `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` **must** be replaced before any non-local use. Code has development fallbacks — do not rely on them outside a local demo.
3. `npm run db:generate` runs Prisma Client generation from `apps/api/prisma/schema.prisma`.
4. `npm run db:migrate` applies the committed initial migration (`prisma migrate dev --name init`) against `DATABASE_URL`.
5. `npm run db:seed` loads the demo org, branch, department, warehouse, chart of accounts, open period, six role-based users, three vendors and three inventory items. It is idempotent (`upsert`).
6. `npm run dev` runs API and web concurrently. API: `http://localhost:4000` (`/health`, `/api/health`, `/api/...`). Web: `http://localhost:3000`.

`npm run dev`, `npm run dev:api`, `npm run dev:web` and `npm run dev:finance` automatically free their own ports before starting (`predev*` hooks), so a stale server from an earlier run cannot cause `EADDRINUSE` or push the web server to port 3001. You can also run `npm run stop` manually to free all four ports. Signing in is always an explicit action: a stored session shows an "Active session" card on the login page with **Continue** and **Sign out** buttons — it never redirects silently.

Start the FastAPI service separately:

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate   |   macOS/Linux: source .venv/bin/activate
python -m pip install -r services/finance/requirements.txt
npm run dev:finance
```

Docker Compose alternative (requires `.env` to exist):

```bash
docker compose up --build
# API http://localhost:4000 | Web http://localhost:3000 | Finance http://localhost:8001 | Postgres localhost:5433
```

Migration command note: `npm run db:migrate` always passes `--name init`. After the first migration, use `npx prisma migrate dev --schema apps/api/prisma/schema.prisma --name <change_name>` for subsequent changes, or edit the root script if you own it (this workspace's scripts are intentionally left unchanged here).

## Demo accounts

Seeded in `apps/api/prisma/seed.ts`. All accounts share the password **`Password123!`** (synthetic demo only).

| Email | Role | Module access (from `packages/shared`) |
| --- | --- | --- |
| `admin@enterprisex.dev` | `ADMIN` | All modules |
| `procurement@enterprisex.dev` | `PROCUREMENT_OFFICER` | procurement, vendor, executive, reporting |
| `warehouse@enterprisex.dev` | `WAREHOUSE_OPERATOR` | inventory, procurement, executive, reporting |
| `sales@enterprisex.dev` | `SALES_USER` | sales, inventory, executive, reporting |
| `finance@enterprisex.dev` | `FINANCE_OFFICER` | finance, reporting, executive, sales, procurement |
| `manager@enterprisex.dev` | `DEPARTMENT_MANAGER` | executive, reporting, procurement, sales, finance |

Quick token check:

```bash
curl -s http://localhost:4000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@enterprisex.dev","password":"Password123!"}'
```

Copy `data.accessToken` into `Authorization: Bearer <token>` for protected routes, or import [postman/EnterpriseX.postman_collection.json](postman/EnterpriseX.postman_collection.json) — its Login request sets `{{accessToken}}` and `{{refreshToken}}` automatically.

## Scripts

| Script | Command | Purpose |
| --- | --- | --- |
| `dev` | `concurrently ... npm:dev:api npm:dev:web` | Run API + web together |
| `dev:api` | `npm run dev -w @enterprisex/api` | API watch mode (`tsx watch`) |
| `dev:web` | `npm run dev -w @enterprisex/web` | Next.js dev server |
| `dev:finance` | `python -m uvicorn app.main:app --app-dir services/finance --reload --reload-dir services/finance --port 8001` | FastAPI dev server (watches only the finance service) |
| `stop` | `powershell -ExecutionPolicy Bypass -File scripts/stop.ps1` | Free ports 3000/3001/4000/8001 before restarting |
| `build` | `npm run build -w @enterprisex/web` | Production Next.js build |
| `start:web` | `npm run start -w @enterprisex/web` | Serve the built frontend (faster than dev mode) |
| `test` | `npm run test -w @enterprisex/api && npm run test:py` | API + Python tests |
| `test:py` | `python -m pytest services/finance -q` | Python tests (11 offline tests) |
| `db:generate` | `prisma generate --schema apps/api/prisma/schema.prisma` | Generate Prisma Client |
| `db:migrate` | `prisma migrate dev --schema apps/api/prisma/schema.prisma --name init` | Create/apply migration |
| `db:push` | `prisma db push --schema ...` | Schema sync for throwaway local DBs |
| `db:seed` | `tsx apps/api/prisma/seed.ts` | Idempotent demo seed |
| `db:studio` | `prisma studio --schema ...` | Browse data locally |
| `start:prod` | `node apps/api/dist/server.js` | Run compiled API (build API first) |
| API `build` | `tsc -p apps/api/tsconfig.json` | Compile API to `dist/` |
| API `test` | `vitest run --passWithNoTests` | API unit/integration tests |

## Testing

```bash
npm run test                                   # API (Vitest) + Python (pytest)
npm run test -w @enterprisex/api
python -m pytest services/finance -q
npx tsc --noEmit -p apps/api/tsconfig.json
npm run build -w @enterprisex/web
docker compose config                          # validate Compose file
```

The API suite in `apps/api/tests/api.test.ts` contains 10 Vitest/Supertest integration tests covering authentication, RBAC, validation, refresh rotation, both workflows and dashboard metrics against live PostgreSQL. The Python suite contains 11 offline tests in `services/finance/tests/test_api.py`; they force `FINANCE_DISABLE_DB=1` and never contact PostgreSQL or the network. See [docs/TESTING.md](docs/TESTING.md) for the test matrix and smoke commands, and [docs/VERIFICATION.md](docs/VERIFICATION.md) for the results actually observed in this workspace.

## Deployment

- **Local/assessment:** `npm run dev` plus `npm run dev:finance`, or `docker compose up --build`. Compose uses a dedicated bridge network and a named `pgdata` volume; only ports 3000/4000/8001/5433/6379 are published.
- **Containers:** build from the **repository root** with `docker build -f docker/Dockerfile.api .` (and the analogous web/finance files). Images do not contain `.env`; inject configuration at runtime with `env_file: .env` and explicit service overrides for container hostnames. Containers run as non-root users.
- **Production hardening required:** real secret manager, TLS termination, restricted CORS origins, `prisma migrate deploy` as a deployment step, backups of `pgdata`, log shipping, and a Redis instance if caching/jobs are enabled. The demo password and placeholder JWT secrets are not production-safe.
- **CI:** [.github/workflows/ci.yml](.github/workflows/ci.yml) runs backend typecheck/tests, the Next.js build, Python tests, a secret scan and all three Docker builds on push/PR. The Docker job depends on backend/frontend/python/security. No cloud credentials are required.

## Security and responsible use

- **Synthetic data only.** All organizations, vendors (`*.example` addresses), SKUs, invoices and amounts are fictional. Do **not** enter real personally identifiable information, bank details, tax identifiers or payment credentials.
- **No real payments or external settlement.** Payment routes record a local status only; there is no payment gateway, bank integration, tax filing or external ERP call. `Payment.method` is a label, and integration jobs are mocked with local payloads and idempotency keys.
- Secrets belong in `.env` (git-ignored) or a secret manager. `.env.example` contains placeholders only. JWT secrets fall back to development constants in code — that fallback must be replaced before deployment.
- JWT bearer auth is used for APIs, so the `/api/auth/csrf` route intentionally reports that a CSRF token is not required. Use HTTPS in any shared environment.
- Role checks are enforced in middleware (`authenticate`, `requireModule`) and with `resolveWarehouse()` for warehouse scoping; role→module permissions live in `packages/shared/src/index.ts`. The web client displays the current role but does not hide navigation per role — the API is the enforcement point.
- This is a teaching/reference system, not audited production accounting software. Do not use it as the book of record for a real business.

## Known limitations

1. **Browser E2E tests are included but not executed here.** `e2e/*.spec.ts` uses Playwright; run `npx playwright install chromium && npm run test:e2e` on a machine with browser support. API integration tests (10) and Python tests (11) are executed and passing.
2. **Container health is not verified in this workspace.** Dockerfile/Compose definitions are provided; run `docker compose up --build` to validate in a Docker-enabled environment.
3. **FastAPI DB reads are verified against the Prisma tables.** `services/finance/app/db.py` queries the quoted PascalCase tables (`"JournalEntry"`, `"JournalLine"`, `"Account"`, `"PurchaseOrder"`, …) and reports `source: "database"` when PostgreSQL is reachable; it falls back to `source: "sample"` only when the database is unavailable or `FINANCE_DISABLE_DB` is set.
4. **Integrations are mocked.** `IntegrationJob` stores idempotency keys and payloads, but no SMTP, vendor portal, bank, tax authority or external ERP is contacted. `timeoutMs`/`latencyMs`/`retries` in vendor quotes are simulated metadata.
5. **Workflow compensation is transaction rollback only.** `runPurchaseToPay`/`runOrderToCash` are single Prisma transactions that roll back all rows on failure. There is no long-running saga runner, compensating endpoint or reversal document UI.
6. **Some contract endpoints are not present.** Notably `POST /finance/journals`, journal post/reverse, period close, invoice void, `POST /finance/payments/:id/complete`, `POST /inventory/items`, `PATCH /sales/orders/:id`, and period-filtered P&L/trial-balance reports. The closest implemented behaviour is documented in [docs/API.md](docs/API.md).
7. **Web navigation is not role-filtered.** All signed-in users see the same sidebar; the API returns `403` for modules the role cannot access. Automated E2E/axe checks are not configured.
8. **Redis is optional and off by default** (`USE_REDIS=false`); there are no queue workers and no rate-limit persistence (1,000 requests / 15 min per process/IP).
9. **`.env.example` points PostgreSQL at host port `5433`**; Compose maps `5433:5432` and overrides service hosts to `postgres:5432`. FastAPI CORS origins are hardcoded in `services/finance/app/main.py` (the Compose `CORS_ORIGINS` variable is currently ignored).
10. **`npm run db:migrate` is hard-coded to `--name init`**; subsequent migrations need an explicit CLI command.
11. Environment, performance and accessibility targets in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) are design targets, not audited results.

## Submission checklist

- [ ] `.env` created locally from `.env.example` with replaced secrets and **not committed**
- [ ] `npm install`, `npm run db:generate`, `npm run db:migrate`, `npm run db:seed` completed and transcript saved
- [ ] API health and login verified with `curl` or Postman; `{{accessToken}}` populated
- [ ] At least one request per API folder in the Postman collection executed with a `meta.requestId`
- [ ] PO and invoice state-transition evidence (before/after JSON) captured
- [ ] One transaction-rollback scenario exercised (or explicitly marked not applicable)
- [ ] `npm run test`, `python -m pytest services/finance -q`, typecheck and `npm run build -w @enterprisex/web` output captured
- [ ] `docker compose config` and all three image builds verified
- [ ] CI workflow green on a pull request
- [ ] Screenshots of role-specific UI modules captured
- [ ] No real PII, payment data or secrets in any committed file
- [ ] [docs/SUBMISSION.md](docs/SUBMISSION.md) updated with truthful completion status for all **15 assessments / 1,500 points**

See [docs/SUBMISSION.md](docs/SUBMISSION.md) for the assessment-to-evidence map.
