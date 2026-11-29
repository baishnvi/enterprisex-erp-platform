# EnterpriseX Architecture

**Status (2026-11-29):** design plus source-based description of the implemented system. Sections that describe an intended-but-absent capability are explicitly labelled *target* or *gap*. Source of truth for data: `apps/api/prisma/schema.prisma`. Source of truth for role permissions: `packages/shared/src/index.ts`. Source of truth for routes: `apps/api/src/modules/*.ts` and `services/finance/app/main.py`.

## 1. Service boundaries and entity ownership

The system deliberately keeps **all durable transactional entities in PostgreSQL** behind the Express API. FastAPI is a compute/helper service, not a second book of record. The Next.js UI never writes to PostgreSQL directly.

| Service / boundary | Owns (writes) | Reads / consumes | Does not own |
| --- | --- | --- | --- |
| Express API — identity (`apps/api/src/modules/auth.ts`, `lib/auth.ts`) | `User`, `RefreshToken`, login/logout audit rows | `Organization`, `Branch`, `Warehouse` for token context | Business documents |
| Express API — procurement | `PurchaseOrder`, `PurchaseOrderItem`, `GoodsReceipt`, `GoodsReceiptItem` | `Vendor`, `Department`, `Warehouse`, `InventoryItem` | Inventory valuation (delegated to inventory flow) |
| Express API — inventory | `InventoryItem`, `StockLedger` | `GoodsReceipt`, `SalesOrder` for movement references | Purchase order status (procurement owns it) |
| Express API — sales | `SalesOrder`, `SalesOrderItem` | `InventoryItem`, `Warehouse` | Invoices (finance owns them) |
| Express API — finance | `Invoice`, `InvoiceItem`, `Payment`, `JournalEntry`, `JournalLine`, `FinancialPeriod` | PO/GRN, sales orders, accounts | Tax/exchange-rate authority (no external source) |
| Express API — approvals/workflows | `Approval`, audit trail of decisions | Documents, role limits | Document state (owner module applies it) |
| Express API — audit/integrations | `AuditLog`, `IntegrationJob`, `Attachment` metadata | Request context | External systems |
| FastAPI (`services/finance`) | Nothing durable in the current contract; returns computed results | Reads finance primitives via SQLAlchemy/pg8000 when a database URL is supplied | Document lifecycle, authorization decisions |
| Next.js App Router (`apps/web`) | Browser session state via TanStack Query/cache | All APIs through `NEXT_PUBLIC_API_URL` | Database access, secrets |
| PostgreSQL | All tables (system of record) | — | — |
| Redis (optional) | Ephemeral keys, token/cache/job coordination | — | Durable state |

**Rule:** a status transition is only written by the module that owns the aggregate. Cross-module effects (e.g. GRN → stock movement, invoice → journal) are performed inside a database transaction by that owner, or recorded as an `IntegrationJob` for later processing.

> Snapshot: all routers listed above are implemented in `apps/api/src/modules/` and mounted by `index.ts`. The ownership table is therefore descriptive, not aspirational. [docs/SUBMISSION.md](SUBMISSION.md) records which assessments are complete and which remain partial.

## 2. Request flow

```mermaid
sequenceDiagram
  participant U as Browser (Next.js)
  participant N as Next.js App Router :3000
  participant A as Express API :4000
  participant P as PostgreSQL 16
  participant R as Redis 7 (optional)
  participant F as FastAPI :8001

  U->>N: Render module page / user action
  N->>A: HTTPS REST + Authorization: Bearer <JWT>
  A->>A: requestId -> helmet -> CORS -> JSON body -> rate limit
  A->>A: authenticate() verifies JWT type=access + loads active user
  A->>A: requireModule + resolveWarehouse scope check
  A->>A: Zod validate(body|query|params)
  A->>P: Prisma transaction (owner module writes)
  P-->>A: Rows / optimistic constraint result
  A->>P: writeAudit() (best-effort, never blocks business result)
  opt USE_REDIS=true
    A->>R: cache read/write or enqueue job (idempotency key)
  end
  A-->>N: { success, data, meta.requestId }
  N-->>U: Query cache update + UI state
  opt Tax / reconciliation / analytics
    N->>F: POST /finance/* or GET /analytics/*
    F->>F: Pydantic strict validation + Decimal math
    F-->>N: { success, data, meta.requestId }
  end
```

Cross-cutting middleware order is defined in `apps/api/src/server.ts` and `apps/api/src/middleware.ts`:

1. `helmet()` security headers, `x-powered-by` disabled.
2. CORS restricted to `WEB_URL` (comma-separated list); credentials allowed.
3. `express.json()` 1 MB limit; `requestIdMiddleware` accepts `x-request-id` or generates one.
4. Rate limiter on `/api`: 1,000 requests / 15 min / IP, `RateLimit-*` draft-7 headers.
5. Auth/RBAC/validation per route; `errorHandler` maps `AppError` to the standard envelope.

## 3. Data flow: Procure-to-Pay (P2P)

*Implemented by `procurement.ts`, `inventory.ts`, `finance.ts`, `approvals.ts` and `lib/workflow.ts`. The `CLOSED` status on the diagram is a schema value with no endpoint yet (see [API.md](API.md) §3.1).*

```mermaid
flowchart LR
  V[Vendor master] --> PO[PurchaseOrder DRAFT]
  PO -->|submit| PEND[PENDING_APPROVAL]
  PEND -->|Approval APPROVED by DEPARTMENT_MANAGER/ADMIN| APPR[APPROVED]
  PEND -->|REJECTED| DRAFT[DRAFT / CANCELLED]
  APPR --> GR[GoodsReceipt: items, receivedQty, unitCost]
  GR -->|stock movement IN, weighted-average cost| IL[InventoryItem + StockLedger]
  GR --> PO receive status: PARTIALLY_RECEIVED / RECEIVED / CLOSED
  APPR --> INV[Invoice PURCHASE DRAFT -> POSTED -> PAID]
  INV --> PAY[Payment: created as COMPLETED]
  INV --> J[JournalEntry + JournalLine: GR/IR accrual, expense, liability, cash]
  J --> RP[Reports: trial balance, P&L, payable aging]
```

Invariants to enforce in the owning module:

- A goods receipt quantity cannot exceed the outstanding PO quantity (`quantity - receivedQty`).
- `StockLedger.balanceQty` / `balanceValue` are append-only snapshots written in the same transaction as the `InventoryItem` update.
- Invoice posting writes balanced journal lines (sum debit = sum credit) and is only allowed from `DRAFT`.
- `POST /finance/payments` creates a `COMPLETED` payment in one transaction with its journal and moves the invoice to `PAID` or `PARTIALLY_PAID`; there is no separate completion endpoint.
- Idempotency: document numbers (`poNumber`, `grNumber`, `invoiceNumber`, `paymentNumber`, `journalNumber`) and `IntegrationJob.idempotencyKey` are unique.

## 4. Data flow: Order-to-Cash (O2C)

*Implemented by `sales.ts` and `lib/workflow.ts`; `PAID` on a sales order is set by the O2C workflow, not by a standalone sales route.*

```mermaid
flowchart LR
  SO[SalesOrder DRAFT] -->|confirm| CONF[CONFIRMED / SHIPPED]
  CONF -->|stock OUT movement with expense recognition| IL[InventoryItem + StockLedger]
  CONF --> INV[Invoice SALE DRAFT -> POSTED -> PAID]
  INV -->|AR + revenue journal| J[JournalEntry]
  INV --> PAY[Payment completed]
  PAY -->|invoice status PAID| RP[Reports: revenue, receivable aging]
```

Invariants: fulfilment cannot exceed `quantity - fulfilledQty`; stock cannot go negative; revenue is recognised only on posting, not on order creation.

## 5. Redis usage

`ioredis` is installed in the API and `REDIS_URL` / `USE_REDIS` are configured in `.env.example`. Default is `USE_REDIS=false`, so the API runs without Redis. Intended uses when enabled:

| Use | Key shape (proposed) | TTL | Notes |
| --- | --- | --- | --- |
| Read-through cache for report aggregations | `report:{type}:{period}:{orgId}` | 60–300 s | Invalidate on document post/void |
| Short-lived idempotency marker | `idem:{key}` | 24 h | Durable source remains `IntegrationJob.idempotencyKey` |
| Job queue coordination | `job:{id}` / `queue:integrations` | until ack | Workers not implemented yet |
| Rate-limit state (optional) | `rl:{ip}` | 15 min | Current limiter is in-memory |

Redis is never the system of record: losing it must only cause recomputation or a retried job. Do not put JWT secrets or PII in cache keys.

## 6. External integrations — honest status

There are **no live external integrations** in the current snapshot.

| Integration | Current behaviour | Evidence |
| --- | --- | --- |
| Bank/payment gateway | None. `Payment.method` is a string; no network call. | `Payment` model; `POST /api/finance/payments` |
| Tax/GST authority | None. Tax is computed locally from `taxRate` by FastAPI schemas. | `services/finance/app/schemas.py` (`CalculateTaxRequest`, `TaxResult`) |
| Bank statement import / reconciliation | Not implemented. Reconciliation is a local comparison of supplied totals. | `ReconcileRequest` / `ReconciliationResult` |
| ERP/webhook export | Outbound calls are **mocked**: payloads are persisted in `IntegrationJob` with a unique idempotency key. | `IntegrationJob` model; `POST /api/integrations/accounting-export` |
| Email/SMS notifications | **Mocked** locally: a job row is created; no SMTP or SMS provider is contacted. | `POST /api/integrations/email` |
| FastAPI database reads | Read-only queries target the quoted Prisma tables (`"JournalEntry"`, `"JournalLine"`, `"Account"`, `"PurchaseOrder"`, …) and return `source: "database"` when PostgreSQL is reachable; sample data is an explicit fallback for outages/offline tests. | `services/finance/app/db.py`; `apps/api/prisma/schema.prisma` |
| Object storage for attachments | URL-only metadata | `Attachment` model |

Do not describe any of these as "integrated with a third party" in submission evidence.

## 7. Non-functional requirements (NFRs)

| Category | Target | Current mechanism / gap |
| --- | --- | --- |
| Security | Authenticated, role- and scope-limited access; no secrets in repo | Helmet, CORS allowlist, bcrypt(10), JWT type separation, hashed refresh tokens, `requireModule` + `resolveWarehouse`; **gap:** `requireRoles`/`requireSameScope` helpers are unused, dev JWT secret fallbacks, no key rotation |
| Reliability | Durable writes, auditable decisions, recoverable failures | Prisma transactions in every owner module, best-effort audit, workflow failures persisted as `FAILED` `IntegrationJob` rows; **gap:** no saga runner, compensating endpoint or worker scanning stale `DEAD` jobs |
| Performance | Reports read from indexed projections; p95 target < 500 ms for list endpoints | `Decimal(14,2)`, `@@index([sku, createdAt])`, `@@index([entityType, entityId])`; **gap:** no benchmark run, no read replicas |
| Accessibility | WCAG 2.1 AA for all UI modules | Semantic App Router pages, keyboard-operable controls, contrast-checked MUI theme (design target); **gap:** no automated axe audit |
| Maintainability | One owner per entity, shared envelope and RBAC constants, typed contracts | npm workspaces, Zod schemas, `packages/shared`, Mermaid docs, 11 offline FastAPI tests; **gap:** no API/Vitest tests committed |
| Observability | Correlate logs and errors with `requestId` | `x-request-id` header + envelope `meta.requestId`, Pino dependency, console error fallback; **gap:** no structured log sink configured |
| Compatibility | Node >= 20, Python >= 3.11 | Node 22 / Python 3.13 images |

## 8. Design trade-offs

1. **Single transactional database vs. per-service databases.** Chosen for assessment clarity and true cross-module transactions (GRN → stock → journal). Cost: modules share a schema and must respect ownership rules; a microservice split would need sagas everywhere.
2. **FastAPI as calculator, not writer.** Avoids two sources of truth and distributed commits. Cost: no independent FastAPI persistence demo; finance routes depend on Express for durable state.
3. **JWT bearer + refresh rotation vs. sessions.** Stateless access tokens scale and suit separate web/API origins; refresh tokens are hashed in `RefreshToken`. Cost: revocation is only immediate on refresh/logout, not per-access-token (short 15 m TTL mitigates).
4. **Decimal money vs. float.** Exact arithmetic. Cost: JSON serialisation needs care; FastAPI schemas accept only JSON numbers and convert via `Decimal(str(value))`.
5. **Redis optional.** Keeps local setup simple and honest. Cost: rate limiting is per-process and cache invalidation is not implemented.
6. **Single-transaction sagas vs. a durable workflow engine.** `runPurchaseToPay`/`runOrderToCash` roll everything back on any failure, which is simple and correct for the assessment scale. Cost: no resumable long-running process, no per-step retry and no compensating business documents; reversals need new reversing rows in a future implementation.

## 9. Incident simulation approach

Use these scenarios in a local/Compose environment; record request IDs and audit rows as evidence.

| Scenario | Injection | Expected detection | Expected recovery |
| --- | --- | --- | --- |
| Database unavailable | `docker compose stop postgres`, call `/api/health` then a write | Prisma connection error → `INTERNAL_ERROR` with `requestId`; health fails | `docker compose start postgres`; verify `pg_isready`; retry with same idempotency key |
| Redis unavailable (when enabled) | `docker compose stop redis` | Cache/job calls fail; core writes must continue if Redis is treated as optional | Restart Redis; replay queued `IntegrationJob` rows |
| Invalid state transition | Approve an already-received PO; post a paid invoice | `409 CONFLICT` or `422 BUSINESS_RULE_VIOLATION` | No mutation; audit attempt if implemented; show error in UI |
| Duplicate webhook / double submit | Send same `idempotencyKey` twice | Unique constraint on `IntegrationJob.idempotencyKey` | Second call returns the original result or `409 CONFLICT` |
| Concurrent receipt | Two GRNs for the same PO line near stock limit | Optimistic status check + recomputation of outstanding quantity | One succeeds, the other gets `409 CONFLICT`; no negative stock |
| Unbalanced journal | Submit lines where debits ≠ credits | FastAPI `ValidateJournal` issues / Express `422` | Journal not posted; correct and resubmit |
| Stuck job | Set `IntegrationJob.status=RUNNING` with old `createdAt` | **Target only:** no worker scan exists | Would retry up to `attempts`, then `DEAD` + `lastError`; currently manual inspection of `IntegrationJob` is required |
| Audit write failure | Simulate DB permission error on `AuditLog` | `[audit] failed to write audit log` in logs | Business transaction still succeeds by design; raise a separate ops alert |

For each simulation, capture: timestamp, `x-request-id`, HTTP status, response JSON, relevant Prisma rows before/after, and the remediation note.
