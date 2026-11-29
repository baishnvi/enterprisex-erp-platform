# Submission & Assessment Map

**Total: 15 assessments / 1,500 points (100 points each).**

> **Honesty notice.** The repository does not contain the assessment brief, so the 15 items below are the project's working breakdown of the mandated hands-on assessments, derived from the schema, workspace layout and API contract. If your issued brief uses different titles, remap the numbers but keep the evidence links and status labels accurate. Status reflects local verification on **2026-11-29**: migrated PostgreSQL, passing API (10) and Python (11) tests, successful P2P/O2C HTTP smoke runs, a successful production build and browser-rendered login/dashboard pages with no console errors. CI and container runs are still unverified. Re-check before submitting because work may land later.

## Status legend

| Label | Meaning |
| --- | --- |
| **Complete** | Code exists for the stated scope and can be demonstrated; still needs runtime evidence |
| **Partial** | A working subset exists, but named requirements or runtime verification are missing |
| **Mocked** | Behaviour is simulated locally; no external system or durable workflow engine involved |
| **Not started** | No implementation artifact in the snapshot |

**Summary:** 7 complete, 7 partial, 1 complete-as-artifacts (CI/container execution not verified here), 0 mocked as standalone items, 0 not started. Mocked behaviour is confined to integrations inside item 14. Items 12 and 13 now have local build, HTTP and browser evidence. Do **not** claim full points for partial/mocked items.

## 1–15 assessment map

| # | Assessment (working title) | Files / artifacts | Evidence to attach | Status |
| --- | --- | --- | --- | --- |
| 1 | Environment setup & repository structure | `package.json` (npm workspaces), `tsconfig.base.json`, `.env.example`, `.gitignore`, `README.md` | `npm install` transcript; `npm run dev` log | **Complete** |
| 2 | Database design & ER modelling | `apps/api/prisma/schema.prisma` (26 models, enums, unique keys); `apps/api/prisma/migrations/20261129082437_init/migration.sql`; `docs/DATABASE.md` ER diagram | `npx prisma migrate status --schema apps/api/prisma/schema.prisma`; ER diagram screenshot | **Complete** |
| 3 | Seed data & demo roles | `apps/api/prisma/seed.ts` (org, branch, department, warehouse, 9 accounts, period, 6 users, 3 vendors, 3 SKUs) | `npm run db:seed` output; `SELECT email, role FROM "User";` | **Complete** |
| 4 | Authentication (JWT + refresh rotation) | `apps/api/src/modules/auth.ts`, `lib/auth.ts`, `RefreshToken` model | Login/me/refresh/logout HTTP pairs with request IDs | **Complete** |
| 5 | Authorization, RBAC & scoping | `packages/shared/src/index.ts` (`ROLE_MODULES`), `apps/api/src/middleware.ts` (`authenticate`, `requireModule`), `lib/workflow.ts` (`resolveWarehouse`) | One allowed + one denied call per role; 403 response | **Partial** — module RBAC and warehouse scoping work; `requireRoles`/`requireSameScope` helpers are unused and web navigation is not role-filtered |
| 6 | Vendor & account master data | `Vendor`, `Account` models; `apps/api/src/modules/vendors.ts`, `accounts.ts` (list/create/get/update, vendor soft-deactivate) | CRUD request/response pairs | **Complete** |
| 7 | Procurement: PO, approval, GRN, 3-way match | `PurchaseOrder*`, `GoodsReceipt*` models; `apps/api/src/modules/procurement.ts`, `approvals.ts`; state machines in `docs/API.md` §3 | PO status progression JSON, ledger rows, receipt quantities | **Partial** — PO/approval/GRN/stock/journal flow works; no explicit PO↔GRN↔invoice 3-way match, and no `/reject`, `/close` or PO `PATCH` endpoint |
| 8 | Inventory & stock ledger | `InventoryItem`, `StockLedger` models (`@@index([sku, createdAt])`); `apps/api/src/modules/inventory.ts` | Ledger rows after an adjustment; valuation data in `/reports/inventory` | **Complete** for list/ledger/adjustment; no `POST /inventory/items` (items are seeded or created by receipts) |
| 9 | Sales: order to cash | `SalesOrder*` models; `apps/api/src/modules/sales.ts`; O2C flow in `lib/workflow.ts` and `docs/ARCHITECTURE.md` | SO → confirm → fulfil → invoice/payment JSON trail | **Complete** for create/confirm/fulfil and the O2C workflow; no `PATCH /orders/:id` or `/ship` alias |
| 10 | Finance: invoices, payments, journals, periods, reconciliation, exports | `Invoice`, `Payment`, `JournalEntry`, `JournalLine`, `FinancialPeriod` models; `apps/api/src/modules/finance.ts`; `services/finance/app/main.py` | Balanced journal, posting/payment responses, export file | **Partial** — invoices/payments/reconcile/exports work and journals are system-generated; no journal CRUD/reversal, period close, invoice void or payment-completion endpoint |
| 11 | Approvals & workflow compensation | `Approval` model; `apps/api/src/modules/approvals.ts`, `workflows.ts`, `lib/workflow.ts` | Approval decision + failed-workflow `IntegrationJob` and audit rows | **Partial** — approvals and atomic P2P/O2C rollback work; no saga runner, compensating endpoint or reversal documents |
| 12 | Next.js App Router UI (role-based modules) | `apps/web/app/**` (17 routes), `components/**`, `lib/api.ts`, `lib/auth.ts`, `AuthProvider.tsx` | Production build log; browser screenshots of login and dashboard with live data | **Partial** — build and browser render verified; navigation is shown to all signed-in roles and no automated E2E/axe audit was executed |
| 13 | FastAPI analytics/finance service | `services/finance/app/main.py` (10 routes), `schemas.py`, `service.py`, `db.py`, `tests/test_api.py` (11 offline tests) | `/health`, tax/validation/reconcile HTTP pairs; pytest log; `source: "database"` response from live PostgreSQL | **Complete** — all routes and tests pass; DB reads query the Prisma tables and fall back honestly to `source: "sample"` only when unavailable |
| 14 | Reporting, audit & integrations | `apps/api/src/modules/reports.ts` (6 routes), `audit.ts`, `integrations.ts`, `lib/audit.ts`, `IntegrationJob` model | Audit rows from login; job payload with duplicate key rejection | **Partial**; integrations explicitly **Mocked** — no third-party calls, no period-filtered P&L/trial-balance endpoints |
| 15 | Docker, CI/CD, tests & documentation | `docker-compose.yml`, `docker/Dockerfile.*`, `.github/workflows/ci.yml`, `.github/CODEOWNERS`, `README.md`, `docs/*`, `postman/*` | `docker compose config`, image builds, CI PR link, test logs | **Complete as artifacts**; green CI/container run not verified in this snapshot |

## What is implemented right now

| Capability | File(s) | Demonstrable? |
| --- | --- | --- |
| Express bootstrap: Helmet, CORS allowlist, 1 MB JSON body limit, request IDs, rate limiting, error envelope, 404 handler | `apps/api/src/server.ts`, `apps/api/src/middleware.ts` | Yes |
| Auth: register, login, refresh rotation with hashed tokens, logout, me, csrf | `apps/api/src/modules/auth.ts`, `apps/api/src/lib/auth.ts` | Yes |
| Master data, procurement, inventory, sales, finance, approvals, reports, audit, integrations and workflow routers | `apps/api/src/modules/*.ts`, `apps/api/src/lib/workflow.ts` | Yes, against a migrated database |
| Best-effort audit writes for auth and business actions | `apps/api/src/lib/audit.ts` | Yes |
| Prisma schema (26 models), committed initial migration and idempotent seed | `apps/api/prisma/**` | Yes |
| Next.js App Router dashboard + module pages, shared API client with single-flight token refresh | `apps/web/app/**`, `apps/web/lib/**` | Yes — production build passed (18/18 routes); login and dashboard rendered in-browser with live API data and no console errors |
| FastAPI service with 10 routes and 11 offline tests | `services/finance/**` | Yes — 11/11 offline tests and live DB-backed `source: "database"` responses verified |
| Documentation, deployment manifests, CI workflow and Postman collection | Paths listed in item 15 | Static artifacts plus local HTTP smoke tests; Docker/CI runs not executed in this workspace |

## What is explicitly NOT implemented (do not claim otherwise)

- Explicit 3-way match comparing PO, goods receipt and invoice quantities/prices; invoice posting validates journals, not PO/GRN agreement.
- Saga runner, compensating endpoints, reversal documents and period-close/invoice-void endpoints.
- `POST /finance/journals`, journal post/reverse, `POST /finance/payments/:id/complete`, `POST /inventory/items`, `PATCH /sales/orders/:id`, and period-filtered P&L/trial-balance reports (see [API.md](API.md) "Not in this snapshot" notes).
- Role-filtered web navigation, automated E2E execution and an axe accessibility audit (`e2e/*.spec.ts` specs exist but browsers were not installed here).
- Live payment gateway, tax authority, bank, email/SMS or external ERP integrations — all mocked/local only.
- Redis-backed caching or job workers (`USE_REDIS=false` by default); no rate-limit persistence.
- Container and CI/CD pipeline execution (manifests exist; run `docker compose up --build` and check the GitHub Actions run before submitting).
- Real PII, payment credentials or production secrets.

## Submission steps

1. Update the status column above **from source and from a running system**, not from intention. Link each evidence item (screenshot, HTTP log, CI run URL).
2. Run the commands in [TESTING.md](TESTING.md) on a clean database and attach transcripts.
3. For every **Partial** or **Mocked** item, add one sentence describing exactly what is missing — this is expected and preferable to an inaccurate "complete" claim.
4. Confirm no `.env`, real data, private keys or credentials are staged (`git status`, and the CI secret-scan job).
5. Include `README.md`, all `docs/*.md`, `docker-compose.yml`, the Dockerfiles, the CI workflow, CODEOWNERS and the Postman collection in the submission bundle.
6. If the issued assessment brief differs from the working titles above, add a short mapping table in the submission form so each of the 15 official numbers has one row here.

## Points guidance

Do not self-award 1,500 points. The table is an **evidence map**, not a score sheet. The assessor should award points for behaviour they can run and verify; schema/contract-only or mocked work should be scored as partial according to the issued rubric.
