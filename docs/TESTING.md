# Testing Guide

**Status snapshot (2026-11-29):** the Python suite contains 11 offline tests in `services/finance/tests/test_api.py` (it forces `FINANCE_DISABLE_DB=1`). The API suite contains 10 Vitest/Supertest integration tests in `apps/api/tests/api.test.ts` and was executed successfully against PostgreSQL. The `--passWithNoTests` flag in the npm script is only a safety net. Playwright specs in `e2e/` require browsers and were not executed in this workspace. Use this guide as the required matrix and record which checks were actually executed in [SUBMISSION.md](SUBMISSION.md).

## 1. Test environment

```bash
npm install
cp .env.example .env          # replace JWT secrets; point at a disposable DB
npm run db:generate
npm run db:migrate
npm run db:seed
```

Use a **disposable** database for tests. Seed data is synthetic and idempotent, but tests that mutate documents should be isolated by organization/prefix or run against a fresh database copy.

Recommended additional test env values in `.env`:

```dotenv
NODE_ENV=test
USE_REDIS=false
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=7d
FINANCE_DISABLE_DB=1
```

`FINANCE_DISABLE_DB=1` makes the FastAPI service use deterministic bundled sample data without attempting a database connection; that is the mode used by its test suite.

## 2. Static and unit checks

```bash
# TypeScript (API + shared)
npx tsc --noEmit -p apps/api/tsconfig.json
npx tsc --noEmit -p packages/shared/tsconfig.json

# API unit/integration tests (Vitest)
npm run test -w @enterprisex/api
npm run test -w @enterprisex/api

# Web build and Python tests
npm run build -w @enterprisex/web
python -m pytest services/finance -q
```

`apps/api/src/lib/prisma.ts` disables Prisma query logging when `NODE_ENV=test`.

Suggested Vitest layout (add under `apps/api/src/**/*.test.ts` or `apps/api/test/` — not present in the snapshot):

| File | Focus |
| --- | --- |
| `auth.test.ts` | bcrypt hashing, JWT type separation, refresh hashing/rotation, `authenticate` rejection cases |
| `rbac.test.ts` | `requireModule` matrix and `resolveWarehouse` scope rejection |
| `response.test.ts` | success/error envelopes, `paginate()` math, request-ID echo |
| `procurement.test.ts` | PO state guards, outstanding-quantity calculation, over-receipt rejection |
| `inventory.test.ts` | weighted-average cost, ledger balance snapshots, negative-stock rejection |
| `finance.test.ts` | balanced journals, invoice posting, payment journal, period guard |
| `workflow.test.ts` | rollback on a failing step, idempotency key reuse, audit entries |

Use Supertest (a dev dependency) against the exported Express `app` from `apps/api/src/server.ts`, and a transactional Prisma client that rolls back per test where possible.

## 3. API integration smoke sequence

These commands exercise the implemented routes. Replace the host/port if Compose is used. Record the `x-request-id` from each response header.

```bash
# Health (plain JSON, no envelope)
curl -i http://localhost:4000/health
curl -i http://localhost:4000/api/health

# Login and capture token (Windows PowerShell variant shown below)
TOKEN=$(curl -s http://localhost:4000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@enterprisex.dev","password":"Password123!"}' | jq -r .data.accessToken)

# Authenticated identity and masters
curl -i http://localhost:4000/api/auth/me -H "Authorization: Bearer $TOKEN"
curl -i 'http://localhost:4000/api/vendors?page=1&limit=20' -H "Authorization: Bearer $TOKEN"
curl -i 'http://localhost:4000/api/accounts?page=1&limit=20' -H "Authorization: Bearer $TOKEN"

# Procurement: create PO, submit, approve (replace IDs from responses)
curl -i http://localhost:4000/api/procurement/purchase-orders \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"vendorCode":"VEND-001","warehouseCode":"WH-MAIN","currency":"INR","taxRate":18,"items":[{"sku":"MOUSE-01","description":"Wireless Mouse","quantity":2,"unitPrice":650}]}'
curl -i -X POST http://localhost:4000/api/procurement/purchase-orders/PO_ID/submit \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"comment":"Please approve"}'
curl -i -X POST http://localhost:4000/api/procurement/purchase-orders/PO_ID/approve \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"comment":"Approved"}'

# Goods receipt (grNumber is the idempotency key; find poItemId from the PO response)
curl -i http://localhost:4000/api/procurement/goods-receipts \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"grNumber":"GRN-SMOKE-0001","poId":"PO_ID","warehouseCode":"WH-MAIN","items":[{"poItemId":"PO_ITEM_ID","quantity":2}]}'

# Inventory ledger and adjustment
curl -i 'http://localhost:4000/api/inventory/ledger?sku=MOUSE-01' -H "Authorization: Bearer $TOKEN"
curl -i http://localhost:4000/api/inventory/adjustments \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"sku":"MOUSE-01","warehouseCode":"WH-MAIN","quantity":-1,"unitCost":650,"reason":"Cycle count correction"}'

# Sales: create, confirm, fulfil
curl -i http://localhost:4000/api/sales/orders \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"customerName":"Demo Customer Pvt Ltd","warehouseCode":"WH-MAIN","taxRate":18,"items":[{"sku":"LAPTOP-01","description":"Business Laptop","quantity":1,"unitPrice":55000}]}'

# Finance: invoice, post, pay, reconcile, export
curl -i http://localhost:4000/api/finance/invoices \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"type":"PURCHASE","vendorCode":"VEND-001","referenceType":"GOODS_RECEIPT","dueDate":"2026-12-31","items":[{"description":"Wireless Mouse","quantity":2,"unitPrice":650,"taxRate":18}]}'
curl -i -X POST http://localhost:4000/api/finance/invoices/INVOICE_ID/post \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'
curl -i http://localhost:4000/api/finance/payments \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"invoiceId":"INVOICE_ID","amount":1534,"method":"BANK_TRANSFER","paymentNumber":"PAY-SMOKE-0001"}'
curl -i -X POST http://localhost:4000/api/finance/reconcile -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'
curl -i -X POST http://localhost:4000/api/finance/exports \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"format":"JSON"}'

# Reports, audit, integrations, workflows
curl -i http://localhost:4000/api/reports/dashboard -H "Authorization: Bearer $TOKEN"
curl -i 'http://localhost:4000/api/audit?limit=5' -H "Authorization: Bearer $TOKEN"
curl -i 'http://localhost:4000/api/integrations/jobs?limit=5' -H "Authorization: Bearer $TOKEN"
curl -i 'http://localhost:4000/api/workflows?limit=5' -H "Authorization: Bearer $TOKEN"

# Negative paths
curl -i http://localhost:4000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@enterprisex.dev","password":"wrong"}'
curl -i http://localhost:4000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"not-an-email","password":""}'
curl -i http://localhost:4000/api/does-not-exist
```

PowerShell equivalent for extracting the token:

```powershell
$login = Invoke-RestMethod -Uri 'http://localhost:4000/api/auth/login' `
  -Method Post -ContentType 'application/json' `
  -Body '{"email":"admin@enterprisex.dev","password":"Password123!"}'
$token = $login.data.accessToken
Invoke-RestMethod -Uri 'http://localhost:4000/api/auth/me' -Headers @{ Authorization = "Bearer $token" }
```

For the full endpoint contract, import the Postman collection and run the folder-level checks. Every request uses `{{baseUrl}}` and `{{accessToken}}`; the Login request's test script sets both tokens. The FastAPI folder uses `{{financeUrl}}` and needs no bearer token.

## 4. Python / FastAPI tests

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate    |  macOS/Linux: source .venv/bin/activate
python -m pip install -r services/finance/requirements.txt
python -m pytest services/finance -q
```

The committed suite covers health/envelope/request ID, validation errors, journal validation (balanced and unbalanced), exclusive/inclusive tax, reconciliation, deterministic CSV/JSON/xlsx-json exports, report fallback and analytics shape (`source` marker). Tests force `FINANCE_DISABLE_DB=1` and never contact PostgreSQL or the network. Confirm what ran with `python -m pytest services/finance --collect-only -q`.

Manual FastAPI smoke test (service started with `npm run dev:finance`):

```bash
curl -i http://localhost:8001/health
curl -i http://localhost:8001/finance/calculate-tax \
  -H 'Content-Type: application/json' -d '{"amount":13000,"taxRate":18,"inclusive":false}'
curl -i http://localhost:8001/finance/validate-journal \
  -H 'Content-Type: application/json' \
  -d '{"period":"FY2026-01","lines":[{"accountCode":"1200","debit":13000,"credit":0},{"accountCode":"2200","debit":0,"credit":13000}]}'
curl -i 'http://localhost:8001/finance/reports/deterministic?period=FY2026-01'
curl -i http://localhost:8001/analytics/summary
```

Expect `"source": "sample"` for report/analytics endpoints: the FastAPI read projections do not match the Prisma tables (see [DATABASE.md](DATABASE.md) §2).

## 5. End-to-end guidance (App Router UI)

No E2E automation is configured. When adding Playwright under the web workspace, cover:

1. **Login as each role** — verify the role chip and that a denied module returns 403 (navigation is currently shown to all signed-in roles).
2. **P2P journey** — create PO as `procurement@…`, approve as `manager@…`, receive as `warehouse@…`, post invoice and payment as `finance@…`. Capture status badges at each step.
3. **O2C journey** — create and confirm sales order as `sales@…`, fulfil it, verify the stock OUT ledger row and journal entries.
4. **Negative path** — attempt to approve a PO as `sales@…`; expect 403 and no mutation.
5. **Conflict path** — reuse a `grNumber` or integration `idempotencyKey`; expect one resource and a 409.
6. **Accessibility spot-check** — keyboard-only navigation and visible focus on primary forms; run `axe` if available.

Manual E2E evidence is acceptable for the assessment if it includes request IDs and screenshots.

## 6. Coverage expectations

| Area | Minimum evidence |
| --- | --- |
| Auth/RBAC | All six roles logged in; one allowed and one denied call per role; refresh and logout verified |
| P2P | PO created → approved → partially received → received; stock ledger rows; invoice posted; payment recorded |
| O2C | SO confirmed → fulfilled → invoiced → paid; no negative stock |
| Finance | Balanced journal posted; unbalanced rejected by FastAPI; reconciliation result; export payload |
| Workflows | One failed transactional run showing rollback (no partial documents) and a `FAILED` `IntegrationJob` (or explicit "no compensating endpoint") |
| Integrations | Duplicate idempotency key rejected; `IntegrationJob` state recorded (mocked, no external call) |
| Errors | One example each of 400, 401, 403, 404, 409, 422, 429, 500 response with request ID (429/500 may be simulated) |
| Containers | `docker compose config`, `docker compose up --build`, health checks green |
| CI | Link to a green PR run, with any skips explained |

No coverage thresholds are enforced today. If `vitest --coverage` / `pytest-cov` are added, record the command and percentage; do not claim coverage that was not measured.

## 7. Evidence to capture for submission

Store evidence outside the repository if it contains screenshots; keep only synthetic data in the repo.

- Command transcript with timestamps for install, migrate, seed, tests, typecheck and web build.
- `npx prisma migrate status --schema apps/api/prisma/schema.prisma` output.
- HTTP request/response pairs (including `x-request-id`) for each flow above; Postman "Export → Collection" or a `curl` log is fine.
- Database queries: `SELECT status, COUNT(*) FROM "PurchaseOrder" GROUP BY status;` and equivalents for `Invoice`, `JournalEntry`, `StockLedger`, `IntegrationJob`.
- Before/after JSON for at least one state transition and one failed workflow rollback.
- Screenshots of role-specific UI modules and of the CI run.
- A short `KNOWN LIMITATIONS` note listing missing endpoints, mocked integrations and the FastAPI sample-data fallback — see [SUBMISSION.md](SUBMISSION.md).

## 8. Troubleshooting

| Symptom | Check |
| --- | --- |
| `P1001` Prisma connection error | Postgres running, `DATABASE_URL` port 5433 locally / 5432 in Compose |
| `401 INVALID/EXPIRED ACCESS TOKEN` | `Authorization: Bearer <token>`, token type `access`, `JWT_ACCESS_SECRET` matches |
| `403 MODULE NOT AVAILABLE` | Role→module matrix in `packages/shared`; use the correct demo account |
| `403 Resource belongs to another warehouse` | `resolveWarehouse()` compares the requested warehouse with `req.user.warehouseId` for non-ADMIN roles |
| `422 VALIDATION_ERROR` | Zod `error.details.flatten()` field errors; FastAPI Pydantic `details` array |
| `409 CONFLICT` | Duplicate `code`, document number or `grNumber` / `idempotencyKey` |
| `429 RATE_LIMITED` | 1,000 req/15 min per IP; wait or split tests across IPs |
| FastAPI reports always show `"source": "sample"` | Expected: DB projections do not match Prisma tables; set `FINANCE_DISABLE_DB=1` for deterministic offline tests |
| FastAPI connection refused | `npm run dev:finance` not started, or port 8001 already in use |
| `next build` fails | Check `NEXT_PUBLIC_API_URL`, TypeScript errors in `apps/web`, and that `npm ci` completed |
