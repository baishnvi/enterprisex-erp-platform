# Verification Evidence Log

Local verification performed on **2026-11-29** in `C:\Users\giriv\project_8`.
These are the commands that were actually executed and their observed results.
Attach fresh transcripts/screenshots when submitting on a clean machine.

## Environment

- Node.js/npm workspaces at the repository root
- PostgreSQL 16/18-compatible server reachable at `localhost:5433` (database `enterprisex`)
- Python 3.14 with the packages in `services/finance/requirements.txt`
- Browser verification through the OpenCode in-app Chromium tab

## Commands and results

| Command | Result |
| --- | --- |
| `npm install` | Exit 0; workspaces linked; npm audit warnings only |
| `npx prisma migrate dev --name init --schema apps/api/prisma/schema.prisma` | Initial migration created and applied |
| `npx tsx apps/api/prisma/seed.ts` | `Seed completed successfully.` |
| `npx tsc --noEmit -p apps/api/tsconfig.json` | Exit 0, no type errors |
| `npm run test -w @enterprisex/api` | 10/10 Vitest/Supertest tests passed against live PostgreSQL |
| `python -m pytest services/finance -q` | 11/11 tests passed |
| `npm run build -w @enterprisex/web` | Production build succeeded; 18/18 static pages generated |
| `npm run dev:api` | `EnterpriseX API listening on http://localhost:4000`; `/api/health` → ok |
| `python -m uvicorn app.main:app --app-dir services/finance --port 8001` | `/health` → ok; reports returned `source: "database"` |
| `npm run dev -w @enterprisex/web` | `GET / 200`; login and dashboard rendered in-browser with live API data and zero console errors |

## Live HTTP smoke checks

- `POST /api/auth/login` with `admin@enterprisex.dev / Password123!` → 200 with access and refresh tokens.
- `GET /api/vendors`, `/api/accounts`, `/api/reports/dashboard`, `/api/finance/journals`,
  `/api/audit`, `/api/workflows` with a bearer token → 200.
- Invalid bearer token against `/api/finance/journals` → 401 `UNAUTHORIZED` (no stack trace).
- `POST /api/workflows/purchase-to-pay` (VEND-001, WH-MAIN, 3 × MOUSE-01, 18% tax)
  → 201 with all five steps `COMPLETED` (PO, GRN, invoice, payment, integration job).
- `POST /api/workflows/order-to-cash` (WH-MAIN, 1 × LAPTOP-01, 18% tax)
  → 201 with all five steps `COMPLETED` (SO, fulfilment, invoice, payment, integration job).
- `GET /finance/reports/deterministic?period=FY2026-01` → `source: "database"`, balanced journal totals.
- `GET /analytics/summary` → `source: "database"` with metrics and series from committed ERP data.

## Extended HTTP smoke

Twenty authenticated GET endpoints returned 200: vendors, accounts,
procurement purchase-orders and goods-receipts, inventory items and ledger,
sales orders, finance invoices/payments/journals/periods, approvals, audit,
integration jobs, workflows and all six report endpoints.

## Browser checks

- Login screen rendered with demo-account shortcuts; no console errors.
- Admin login stored tokens and loaded `/dashboard` with KPI cards and four live charts
  (finance revenue, inventory mix, sales performance, procurement spend) plus finance health signals.
- `/workflows` rendered P2P/O2C cards and the execution table. The **Start workflow** dialog was
  filled in-browser for both workflows: each POST returned 201, a success toast appeared,
  and the execution count increased with a new `COMPLETED` row.
- `/vendors`, `/purchase-orders`, `/inventory`, `/sales-orders`, `/invoices`, `/reports` and `/audit`
  rendered their page headings and data tables with zero console errors.
- Production server (`npm run start -w @enterprisex/web`) served all of the above after a clean build.

## Port-conflict and login-UX fixes (2026-11-29, follow-up)

- Added `npm run stop` (`scripts/stop.ps1`, accepts `-Ports`) plus `predev`, `predev:api`,
  `predev:web` and `predev:finance` hooks, so every start frees its own port automatically.
- The API now prints an actionable `EADDRINUSE` message instead of an unhandled stack trace.
- `dev:finance` reload is scoped to `services/finance` so `node_modules`/`.next` are not watched.
- The login page no longer silently redirects a stored session to `/dashboard`; it shows an
  explicit "Active session" card with **Continue to dashboard** and **Sign out / use another account**.
- Re-verified after a server restart: clean `npm run build` (18/18 pages), `npm test` (10 API +
  11 Python), health checks for all three services, and browser checks showing: clean login has no
  session card, sign-in reaches the live dashboard, revisiting `/` with a token stays on `/` and shows
  the card, and **Sign out** clears `accessToken`/`user` with zero console errors.

## Not executed here

- Playwright E2E specs in `e2e/` (Chromium browser binaries not installed).
- `docker compose up --build` and the GitHub Actions workflow.
- Axe/Lighthouse audit and cross-browser responsive testing.
