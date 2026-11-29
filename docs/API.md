# EnterpriseX API Contract (v1)

**Source of truth:** `apps/api/src/modules/*.ts`, `apps/api/src/server.ts`, `apps/api/src/middleware.ts`, and `services/finance/app/main.py`. This document describes routes as they exist in the current snapshot. Where the issued brief requires a route that is **not** present (for example `POST /finance/journals`), it is listed in the "Not in this snapshot" subsection with the closest implemented behaviour — do not claim it as working.

## 1. Conventions

| Item | Value |
| --- | --- |
| Express base URL | `http://localhost:4000/api` (`NEXT_PUBLIC_API_URL`) |
| Express liveness | `GET /health` and `GET /api/health` (no auth; plain JSON, no envelope) |
| FastAPI base URL | `http://localhost:8001` |
| Content type | `application/json`, 1 MB body limit |
| Authentication | `Authorization: Bearer <accessToken>` for all Express `/api` routes except auth public endpoints and health |
| Versioning header | Clients SHOULD send `X-API-Version: 1`; v1 is implicit under `/api`. **Current gap:** neither service validates or echoes this header yet. It is accepted and ignored. |
| Request IDs | Send `X-Request-ID: <uuid>`; Express lowercases the header name on output (`x-request-id`) and FastAPI returns `X-Request-ID`. Both put it in `meta.requestId`. |
| Rate limit | Express `/api`: 1,000 requests / 15 min / IP, `RateLimit-*` draft-7 headers, `429 RATE_LIMITED`. In-memory per process; FastAPI has no rate limit. |

### 1.1 Success envelope

`packages/shared/src/index.ts`, `apps/api/src/lib/response.ts`, `services/finance/app/schemas.py`:

```json
{
  "success": true,
  "data": { "id": "clx123", "status": "APPROVED" },
  "meta": { "requestId": "mabc123-xyz", "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
}
```

List endpoints use `paginate(page, limit, total, requestId)`; single-resource responses only include `meta.requestId`. The web client (`apps/web/lib/api.ts`) unwraps `data` and preserves pagination in a non-enumerable `__meta`.

### 1.2 Error envelope

`apps/api/src/middleware.ts` (`errorHandler`), `apps/api/src/lib/errors.ts`, `services/finance/app/main.py`:

```json
{
  "success": false,
  "error": {
    "code": "BUSINESS_RULE_VIOLATION",
    "message": "Over-receipt for SKU 'MOUSE-01'",
    "details": { "ordered": 20, "alreadyReceived": 18, "requested": 5 }
  },
  "meta": { "requestId": "mabc123-xyz" }
}
```

| HTTP | `error.code` | Meaning |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` / `BAD_REQUEST` | Zod validation (`details` = `flatten()`), missing organization, invalid identifier |
| 401 | `UNAUTHORIZED` | Missing/invalid/expired access token, inactive user, bad refresh token |
| 403 | `FORBIDDEN` | Role lacks the required module; resource in another warehouse |
| 404 | `NOT_FOUND` | Unknown route or entity |
| 409 | `CONFLICT` | Duplicate `code`/number/idempotency key |
| 422 | `BUSINESS_RULE_VIOLATION` | Illegal state transition, over-receipt, insufficient stock, unbalanced journal, approval limit |
| 429 | `RATE_LIMITED` | Rate limit exceeded (body currently lacks `meta.requestId`) |
| 500 | `INTERNAL_ERROR` | Unhandled error |

FastAPI uses `VALIDATION_ERROR` for Pydantic errors (422), `NOT_FOUND` for 404, and `HTTP_ERROR`/`INTERNAL_ERROR` otherwise.

### 1.3 Pagination

List endpoints accept `page` (≥1, default 1) and `limit` (1–100, default 20). `data` is an array. `meta` carries `page`, `limit`, `total`, `totalPages`, `requestId`. Filters are documented per group. Defaults sort by `createdAt desc` except vendors (`createdAt desc`), accounts/items (`code`/`sku` asc), periods (`startDate desc`).

### 1.4 Auth, roles and modules

Auth middleware (`apps/api/src/middleware.ts`): `authenticate` verifies a JWT with `type: 'access'`, loads the active user, then `requireModule(...)` checks `ROLE_MODULES` from `packages/shared/src/index.ts`. `assertApprovalLimit` in `lib/workflow.ts` allows ADMIN/DEPARTMENT_MANAGER any amount and caps others at **100,000**.

| Module | Roles (from `ROLE_MODULES`) | Guarded route groups |
| --- | --- | --- |
| `vendor` | ADMIN, PROCUREMENT_OFFICER | `/vendors` |
| `finance` | ADMIN, FINANCE_OFFICER, DEPARTMENT_MANAGER, PROCUREMENT_OFFICER, SALES_USER | `/accounts`, `/finance` |
| `procurement` | ADMIN, PROCUREMENT_OFFICER, WAREHOUSE_OPERATOR, FINANCE_OFFICER, DEPARTMENT_MANAGER | `/procurement`, `/approvals`, P2P workflow |
| `inventory` | ADMIN, WAREHOUSE_OPERATOR, SALES_USER | `/inventory` |
| `sales` | ADMIN, SALES_USER, FINANCE_OFFICER, DEPARTMENT_MANAGER | `/sales`, O2C workflow |
| `reporting` | all six roles | `/reports` |
| `executive` | all six roles | `/audit`, `/integrations`, `/workflows` (plus module checks on individual workflow/integration routes) |

Warehouse scoping: `resolveWarehouse()` rejects a non-ADMIN user whose `warehouseId` differs from the requested one. Vendors/warehouses/departments are referenced by **code** (or id in some lookups), not always by UUID.

## 2. Implemented routes

### 2.1 Auth — `/api/auth`

| Method | Path | Auth | Module | Notes |
| --- | --- | --- | --- | --- |
| POST | `/auth/register` | Public | — | Role defaults `PROCUREMENT_OFFICER`; `orgCode` defaults `ENTERPRISEX`; audit `USER_REGISTERED` |
| POST | `/auth/login` | Public | — | Issues access + rotating refresh token; audit `USER_LOGIN` |
| POST | `/auth/refresh` | Refresh token in body | — | Revokes old token, issues new pair |
| POST | `/auth/logout` | Bearer | — | Revokes supplied refresh token; audit `USER_LOGOUT` |
| GET | `/auth/me` | Bearer | — | User + organization context |
| GET | `/auth/csrf` | Public | — | `{ "csrfToken": "not-required-for-jwt-bearer-auth" }` |

```json
POST /api/auth/login
{ "email": "admin@enterprisex.dev", "password": "Password123!" }
```

```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiJ9...",
    "user": { "id": "clx...", "email": "admin@enterprisex.dev", "name": "ERP Administrator",
      "role": "ADMIN", "orgId": "clx...", "orgName": "EnterpriseX Demo Organization",
      "branchId": "clx...", "branchName": "Head Office",
      "warehouseId": "clx...", "warehouseName": "Main Warehouse" }
  },
  "meta": { "requestId": "mabc123-xyz" }
}
```

Register: `{ "email", "password", "name", "role"?, "orgCode"? }` → `201` with `{ id, email, name, role, orgId }`.

### 2.2 Vendors — `/api/vendors` (module `vendor`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/vendors?page=1&limit=20&search=acme&isActive=true` | Paginated; includes `_count.purchaseOrders`, `_count.invoices` |
| POST | `/vendors` | Unique `code`; audit `VENDOR_CREATED` |
| GET | `/vendors/:id` | 404 if missing |
| PATCH | `/vendors/:id` | Partial update; duplicate code → 409; audit `VENDOR_UPDATED` |
| DELETE | `/vendors/:id` | **Soft deactivate** (`isActive=false`), no row deletion; audit `VENDOR_DEACTIVATED` |

```json
{ "code": "VEND-004", "name": "Example Stationery Co.", "email": "billing@example.test",
  "phone": "+91 22 0000 0000", "taxId": "GSTIN27AAAAA0000A1Z5", "isActive": true }
```

```json
{
  "success": true,
  "data": { "id": "clxvend004", "code": "VEND-004", "name": "Example Stationery Co.", "isActive": true },
  "meta": { "requestId": "mabc123-xyz" }
}
```

### 2.3 Accounts — `/api/accounts` (module `finance`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/accounts?page=1&limit=20&type=ASSET&search=cash&isActive=true` | Sorted by `code`; includes parent account selector |
| POST | `/accounts` | Unique `code`; parent must exist; audit `ACCOUNT_CREATED` |
| GET | `/accounts/:id` | Includes parent |
| PATCH | `/accounts/:id` | Cannot be own parent; duplicate code → 409; audit `ACCOUNT_UPDATED` |

Types: `ASSET | LIABILITY | EQUITY | REVENUE | EXPENSE`. Seeded: 1000 Cash and Bank, 1100 AR, 1200 Inventory, 2100 AP, 2200 GR/IR, 4000 Sales Revenue, 5000 COGS, 6000 Operating Expenses, 7000 Tax Payable.

```json
{ "code": "6100", "name": "Travel Expense", "type": "EXPENSE", "parentId": "clx6000", "isActive": true }
```

### 2.4 Procurement — `/api/procurement` (module `procurement`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/procurement/purchase-orders?page=1&limit=20&status=APPROVED&vendorId=...&search=PO-` | Includes vendor, warehouse, department, items, approvals, receipts |
| POST | `/procurement/purchase-orders` | Creates `DRAFT`; amounts/tax computed server-side |
| GET | `/procurement/purchase-orders/:id` | Full detail |
| POST | `/procurement/purchase-orders/:id/submit` | `DRAFT → PENDING_APPROVAL`, creates pending `Approval` |
| POST | `/procurement/purchase-orders/:id/approve` | `PENDING_APPROVAL → APPROVED`, enforces approval limit |
| GET | `/procurement/goods-receipts?page=1&limit=20&poId=...&status=RECEIVED` | Includes PO/warehouse/items |
| POST | `/procurement/goods-receipts` | Transaction: receipt + items + `receivedQty` + stock + ledger + GR/IR journal |
| GET | `/procurement/goods-receipts/:id` | Includes receipt items and linked PO item |

Create PO (note **codes**, not IDs):

```json
{
  "vendorCode": "VEND-001",
  "warehouseCode": "WH-MAIN",
  "departmentCode": "OPERATIONS",
  "currency": "INR",
  "taxRate": 18,
  "items": [
    { "sku": "MOUSE-01", "description": "Wireless Mouse", "quantity": 20, "unitPrice": 650, "accountCode": "6000" }
  ]
}
```

```json
{
  "success": true,
  "data": { "id": "clxpo001", "poNumber": "PO-MABC123-XYZ", "status": "DRAFT", "totalAmount": 15340,
    "items": [{ "id": "clxpoi1", "sku": "MOUSE-01", "quantity": 20, "receivedQty": 0, "unitPrice": 650 }] },
  "meta": { "requestId": "mabc123-xyz" }
}
```

`POST /purchase-orders/:id/submit` and `/approve` accept `{ "comment": "..." }` and return `{ id, poNumber, status }`.

Create goods receipt (`grNumber` is the caller-supplied idempotency key):

```json
{
  "grNumber": "GRN-2026-0001",
  "poId": "clxpo001",
  "warehouseCode": "WH-MAIN",
  "items": [{ "poItemId": "clxpoi1", "quantity": 20 }]
}
```

```json
{
  "success": true,
  "data": { "id": "clxgr001", "grNumber": "GRN-2026-0001", "status": "RECEIVED",
    "poId": "clxpo001", "journalNumber": "JV-..." },
  "meta": { "requestId": "mabc123-xyz" }
}
```

Rules: PO must be `APPROVED` or `PARTIALLY_RECEIVED`; repeated `grNumber` → `409`; over-receipt → `422` with ordered/alreadyReceived/requested details; full receipt sets PO `RECEIVED`, partial sets `PARTIALLY_RECEIVED`.

**Not in this snapshot:** `PATCH /purchase-orders/:id`, `/reject`, `/close`. Rejection is available through `POST /api/approvals/:id/decide` with `decision: "REJECTED"` (sets PO `CANCELLED`). PO `CLOSED` is reachable only via the documented state machine, not an endpoint yet.

### 2.5 Inventory — `/api/inventory` (module `inventory`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/inventory/items?page=1&limit=20&search=mouse&warehouseId=...&lowStockOnly=true` | Adds `stockValue = quantity × averageCost` |
| GET | `/inventory/ledger?page=1&limit=20&sku=MOUSE-01&warehouseId=...&movementType=IN` | Append-only movement rows with balances |
| POST | `/inventory/adjustments` | Signed quantity; writes ledger row + balancing journal in one transaction |

```json
{
  "sku": "MOUSE-01",
  "warehouseCode": "WH-MAIN",
  "quantity": -2,
  "unitCost": 650,
  "reason": "Cycle count correction"
}
```

```json
{
  "success": true,
  "data": { "referenceId": "ADJ-...", "sku": "MOUSE-01", "quantity": -2,
    "balanceQty": 58, "averageCost": 650,
    "ledger": { "id": "clxled...", "movementType": "ADJUSTMENT", "balanceValue": 37700 } },
  "meta": { "requestId": "mabc123-xyz" }
}
```

`movementType` enum: `IN | OUT | ADJUSTMENT`. Negative resulting stock → `422`. **Not in this snapshot:** `POST /inventory/items` and `GET /inventory/items/:sku`; inventory items are seeded or created by goods receipts.

### 2.6 Sales — `/api/sales` (module `sales`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/sales/orders?page=1&limit=20&status=CONFIRMED&customerName=Demo&search=SO-` | Includes warehouse, creator, items, invoices |
| POST | `/sales/orders` | Creates `DRAFT`; uses `warehouseCode` |
| GET | `/sales/orders/:id` | Full detail |
| POST | `/sales/orders/:id/confirm` | `DRAFT → CONFIRMED` |
| POST | `/sales/orders/:id/fulfill` | Stock OUT + COGS and AR/revenue journals; optional per-item quantities |

```json
{
  "customerName": "Demo Customer Pvt Ltd",
  "customerEmail": "accounts@customer.example",
  "warehouseCode": "WH-MAIN",
  "currency": "INR",
  "taxRate": 18,
  "items": [{ "sku": "LAPTOP-01", "description": "Business Laptop", "quantity": 1, "unitPrice": 55000 }]
}
```

Fulfilment request/response:

```json
{ "items": [{ "soItemId": "clxsoi1", "quantity": 1 }] }
```

```json
{
  "success": true,
  "data": { "id": "clxso001", "soNumber": "SO-...", "status": "SHIPPED",
    "costOfGoodsSold": 45000, "revenue": 55000, "journals": ["JV-...", "JV-..."] },
  "meta": { "requestId": "mabc123-xyz" }
}
```

Partial fulfilment leaves the order `CONFIRMED`; full fulfilment sets `SHIPPED`. `PARTIALLY_RECEIVED` is accepted as a legacy status for continuing fulfilment. **Not in this snapshot:** `PATCH /orders/:id`, `POST /orders/:id/ship` (use `/fulfill`).

### 2.7 Finance — `/api/finance` (module `finance`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/finance/invoices?page=1&limit=20&type=PURCHASE&status=POSTED&search=INV-` | Includes vendor, sales order, items, payments |
| POST | `/finance/invoices` | Creates `DRAFT`; duplicate `referenceId` per type rejected |
| GET | `/finance/invoices/:id` | Full detail |
| POST | `/finance/invoices/:id/post` | `DRAFT → POSTED` + balanced journal |
| GET | `/finance/payments?page=1&limit=20&invoiceId=...&status=COMPLETED` | Includes invoice summary |
| POST | `/finance/payments` | Records payment **as COMPLETED** + journal + invoice `PAID`/`PARTIALLY_PAID` |
| GET | `/finance/journals?page=1&limit=20&sourceType=INVOICE&sourceId=...&periodId=...` | Includes period and accounts |
| GET | `/finance/periods?page=1&limit=20&status=OPEN` | Sorted by start date desc |
| POST | `/finance/reconcile` | Reads DB; compares invoices to invoice journals |
| POST | `/finance/exports` | Body `{ format: "JSON"\|"CSV"\|"XML", periodId?, from?, to? }` |

Create invoice:

```json
{
  "type": "PURCHASE",
  "vendorCode": "VEND-001",
  "referenceType": "GOODS_RECEIPT",
  "referenceId": "clxgr001",
  "dueDate": "2026-12-31",
  "items": [{ "description": "Wireless Mouse", "quantity": 20, "unitPrice": 650, "taxRate": 18 }]
}
```

```json
{
  "success": true,
  "data": { "id": "clxinv001", "invoiceNumber": "PINV-...", "type": "PURCHASE",
    "status": "DRAFT", "amount": 13000, "taxAmount": 2340, "totalAmount": 15340, "postedAt": null },
  "meta": { "requestId": "mabc123-xyz" }
}
```

`POST /finance/invoices/:id/post` returns `{ id, invoiceNumber, status: "POSTED", journalNumber }`.

Payment request/response:

```json
{ "invoiceId": "clxinv001", "amount": 15340, "method": "BANK_TRANSFER", "paymentNumber": "PAY-2026-0001" }
```

```json
{
  "success": true,
  "data": { "id": "clxpay001", "paymentNumber": "PAY-2026-0001", "amount": 15340,
    "status": "COMPLETED", "paidAt": "2026-11-29T...", "journalNumber": "JV-...", "invoiceStatus": "PAID" },
  "meta": { "requestId": "mabc123-xyz" }
}
```

Reconcile response:

```json
{
  "success": true,
  "data": { "checkedInvoices": 2, "checkedJournals": 2, "discrepancyCount": 0,
    "balanced": true, "discrepancies": [] },
  "meta": { "requestId": "mabc123-xyz" }
}
```

Export response (CSV/XML returns `preview`, JSON returns `lines`):

```json
{
  "success": true,
  "data": { "format": "JSON", "generatedAt": "2026-11-29T...", "lineCount": 8,
    "totalDebit": 15340, "totalCredit": 15340,
    "lines": [{ "journalNumber": "JV-...", "postedAt": "2026-11-29T...",
      "accountCode": "2200", "accountName": "Goods Received Not Invoiced",
      "debit": 13000, "credit": 0, "description": "..." }] },
  "meta": { "requestId": "mabc123-xyz" }
}
```

**Not in this snapshot:** `POST /finance/journals`, journal post/reverse, `POST /finance/periods`, period close, invoice void, and `POST /finance/payments/:id/complete`. Journals are created automatically by PO receipt, adjustment, sales fulfilment, invoice post and payment; periods come from seed or `ensureOpenPeriod()`.

### 2.8 Approvals — `/api/approvals` (module `procurement`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/approvals?page=1&limit=20&status=PENDING&entityType=PURCHASE_ORDER&entityId=...` | Includes approver and PO summary |
| POST | `/approvals/:id/decide` | `decision: APPROVED\|REJECTED`; updates linked PO in same transaction |

```json
{ "decision": "APPROVED", "comment": "Within delegated limit" }
```

```json
{
  "success": true,
  "data": { "id": "clxappr001", "entityType": "PURCHASE_ORDER", "entityId": "clxpo001",
    "status": "APPROVED", "comment": "Within delegated limit", "decidedAt": "2026-11-29T..." },
  "meta": { "requestId": "mabc123-xyz" }
}
```

Rejection sets the PO to `CANCELLED`. Approving a PO above the caller's limit → `422`. **Not in this snapshot:** `/approvals/:id/approve` and `/approvals/:id/reject` convenience routes.

### 2.9 Reports — `/api/reports` (module `reporting`, all roles)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/reports/dashboard` | Cross-module counts, inventory value, journal balance |
| GET | `/reports/finance` | Invoice value by type/status, journal totals by account type |
| GET | `/reports/inventory` | Stock on hand, movements, low stock |
| GET | `/reports/procurement` | PO status, spend by vendor, approvals, receiving compliance |
| GET | `/reports/sales` | SO status, revenue by customer/SKU, fulfilment |
| GET | `/reports/audit-summary` | Audit events grouped by entity; writes `REPORT_VIEWED` audit |

Example `/reports/dashboard` data:

```json
{
  "generatedAt": "2026-11-29T...",
  "counts": { "vendors": 3, "purchaseOrders": 1, "goodsReceipts": 1, "salesOrders": 0,
    "invoices": 1, "pendingApprovals": 0, "payments": 15340 },
  "inventory": { "skus": 3, "inventoryValue": 75050 },
  "journals": { "totalDebit": 30680, "totalCredit": 30680, "balanced": true }
}
```

**Not in this snapshot:** period-filtered P&L/trial-balance/balance-sheet and aging endpoints. Use `/reports/finance` plus `/finance/exports` for those views.

### 2.10 Audit — `/api/audit` (module `executive`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/audit?page=1&limit=20&entityType=PurchaseOrder&entityId=...&action=LOGIN&userId=...&from=...&to=...` | Includes user summary; newest first |

```json
{
  "success": true,
  "data": [{ "id": "clxaud001", "userId": "clxuser001", "action": "USER_LOGIN",
    "entityType": "User", "entityId": "clxuser001", "metadata": {},
    "ip": "127.0.0.1", "createdAt": "2026-11-29T...",
    "user": { "id": "clxuser001", "name": "ERP Administrator", "email": "admin@enterprisex.dev", "role": "ADMIN" } }],
  "meta": { "requestId": "mabc123-xyz", "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

Audit writes happen in `lib/audit.ts` for auth, master-data creation/updates, PO/GRN, inventory adjustments, sales, finance, reports, workflows and integrations. Writes are best-effort and never fail the business request.

### 2.11 Integrations — `/api/integrations` (module `executive`; export also `finance`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/integrations/jobs?page=1&limit=20&type=EMAIL&status=COMPLETED` | `IntegrationJob` records |
| POST | `/integrations/email` | Mock email; `idempotencyKey` required; replay returns existing job with `replayed: true` |
| POST | `/integrations/vendor-quote` | Deterministic **mock** quote from SKU hash; default idempotency key `quote:<vendor>:<sku>:<qty>` |
| POST | `/integrations/accounting-export` | Mock accounting export; requires `idempotencyKey`; all calls are local |

Vendor quote request/response:

```json
{ "vendorCode": "VEND-001", "sku": "MOUSE-01", "quantity": 20, "idempotencyKey": "quote-v1" }
```

```json
{
  "success": true,
  "data": { "vendorCode": "VEND-001", "sku": "MOUSE-01", "quantity": 20,
    "unitPrice": 1234.5, "currency": "INR", "leadTimeDays": 7,
    "simulated": true, "timeoutMs": 5000, "latencyMs": 150, "attempts": 2, "retries": 1,
    "retryPolicy": { "maxRetries": 2, "backoffMs": 200 }, "status": "COMPLETED",
    "jobId": "clxjob001", "idempotencyKey": "quote-v1" },
  "meta": { "requestId": "mabc123-xyz" }
}
```

Email request: `{ "to": "buyer@example.test", "subject": "PO approved", "body": "...", "idempotencyKey": "email-1" }`.

**Mock honesty:** no SMTP, no vendor portal, no bank or tax API is contacted. `timeoutMs`, `latencyMs`, `retries` and `retryPolicy` are simulated metadata. **Not in this snapshot:** `POST /integrations/jobs`, `/jobs/:id/retry`, webhooks.

### 2.12 Workflows — `/api/workflows` (module `executive`; run routes also procurement/sales)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/workflows?page=1&limit=20&type=WORKFLOW_P2P` | Lists completed/failed `IntegrationJob` executions |
| GET | `/workflows/:id` | One execution by ID |
| POST | `/workflows/purchase-to-pay` | Full P2P orchestration in one transaction; requires `procurement` module |
| POST | `/workflows/order-to-cash` | Full O2C orchestration in one transaction; requires `sales` module |

P2P request/response fragment:

```json
{
  "vendorCode": "VEND-001",
  "warehouseCode": "WH-MAIN",
  "departmentCode": "OPERATIONS",
  "items": [{ "sku": "MOUSE-01", "description": "Wireless Mouse", "quantity": 2, "unitPrice": 650 }],
  "taxRate": 18
}
```

```json
{
  "success": true,
  "data": { "type": "PURCHASE_TO_PAY", "reference": "PO-...",
    "steps": [
      { "step": "CREATE_PURCHASE_ORDER", "status": "COMPLETED", "entityType": "PurchaseOrder", "entityId": "clxpo..." },
      { "step": "CREATE_GOODS_RECEIPT", "status": "COMPLETED", "entityType": "GoodsReceipt", "entityId": "clxgr..." },
      { "step": "CREATE_PURCHASE_INVOICE", "status": "COMPLETED", "entityType": "Invoice", "entityId": "clxinv..." },
      { "step": "RECORD_PAYMENT", "status": "COMPLETED", "entityType": "Payment", "entityId": "clxpay..." },
      { "step": "RECORD_WORKFLOW_EXECUTION", "status": "COMPLETED", "entityType": "IntegrationJob", "entityId": "clxjob..." }
    ],
    "totals": { "amount": 1300, "taxAmount": 234, "totalAmount": 1534 } },
  "meta": { "requestId": "mabc123-xyz" }
}
```

O2C request: `{ "customerName": "Demo Customer", "warehouseCode": "WH-MAIN", "items": [{ "sku": "MOUSE-01", "quantity": 1, "unitPrice": 900 }], "taxRate": 18 }`.

**Not in this snapshot:** `/workflows/:key/start`, `/workflows/instances/:id/cancel`, `/workflows/instances/:id/compensate`. Compensation is implemented as transaction rollback (see §4.4), not as a callable compensating endpoint.

### 2.13 FastAPI — `http://localhost:8001`

No JWT auth on FastAPI; CORS allowlist is `http://localhost:3000`, `http://localhost:4000`. Request IDs are supported. All responses use the same envelope.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/health` | `{ status: "ok", service: "finance", version: "1.0.0" }` |
| POST | `/finance/validate-journal` | Strict journal validation; issue codes `MISSING_ACCOUNT_CODE`, `DUAL_SIDED_LINE`, `UNBALANCED` |
| POST | `/finance/calculate-tax` | Exclusive/inclusive tax with `Decimal` math |
| POST | `/finance/reconcile` | Local comparison of supplied journal/invoice/payment totals |
| POST | `/finance/export` | Deterministic `csv`, `json`, `xlsx-json` output |
| GET | `/finance/reports/deterministic?period=FY2026-01` | `source: "database"\|"sample"` |
| GET | `/analytics/summary` | Consolidated metrics/series, `source` field |
| GET | `/analytics/procurement` | Procurement metrics |
| GET | `/analytics/sales` | Sales metrics |
| GET | `/analytics/inventory` | Inventory metrics |

Validate journal + calculate tax:

```json
POST /finance/validate-journal
{ "period": "FY2026-01", "lines": [
  { "accountCode": "1200", "debit": 13000, "credit": 0 },
  { "accountCode": "2200", "debit": 0, "credit": 13000 } ] }
```

```json
{ "success": true,
  "data": { "valid": true, "issues": [], "totals": { "debit": 13000.0, "credit": 13000.0 } },
  "meta": { "requestId": "mabc123-xyz" } }
```

```json
POST /finance/calculate-tax
{ "amount": 13000, "taxRate": 18, "inclusive": false }
```

```json
{ "success": true,
  "data": { "base": 13000.0, "tax": 2340.0, "total": 15340.0, "taxRate": 18.0 },
  "meta": { "requestId": "mabc123-xyz" } }
```

Pydantic schemas are strict: unknown fields rejected (`extra="forbid"`), models frozen, booleans/numeric strings rejected as decimals, tax rate 0–100. When `FINANCE_DISABLE_DB=1` or no DB is available, reports/analytics fall back to deterministic sample data labelled `"source": "sample"`. **Additional gap:** `services/finance/app/db.py` queries snake_case projection tables (`journal_entry`, `purchase_order`, etc.) that do not exist in the Prisma schema (PascalCase tables, no `@@map`), so even with a reachable database these endpoints return `"source": "sample"`. The compute/validate/export routes do not depend on that read path.

## 3. State transitions

### 3.1 Purchase order

```mermaid
stateDiagram-v2
  [*] --> DRAFT : POST /procurement/purchase-orders
  DRAFT --> PENDING_APPROVAL : POST /:id/submit
  PENDING_APPROVAL --> APPROVED : POST /:id/approve or approvals/:id/decide APPROVED
  PENDING_APPROVAL --> CANCELLED : approvals/:id/decide REJECTED
  APPROVED --> PARTIALLY_RECEIVED : partial goods receipt
  APPROVED --> RECEIVED : full goods receipt
  PARTIALLY_RECEIVED --> PARTIALLY_RECEIVED : further partial receipt
  PARTIALLY_RECEIVED --> RECEIVED : final receipt
  RECEIVED --> CLOSED : (contract target; no endpoint yet)
```

`DocumentStatus` also includes `VOID`, `INVOICED`, `REVERSED`; only the transitions above are enforced by current routes.

### 3.2 Invoice, payment and journal

```mermaid
stateDiagram-v2
  [*] --> DRAFT : POST /finance/invoices
  DRAFT --> POSTED : POST /:id/post
  POSTED --> PAID : POST /finance/payments (full amount)
  POSTED --> PARTIALLY_PAID : POST /finance/payments (partial amount)
  PARTIALLY_PAID --> PAID : further payment
```

`Invoice.status=PAID` is set by payment creation; there is no separate "complete payment" endpoint. `JournalEntry.status` defaults to `POSTED` because all journals are system-generated and balanced; `REVERSED` is a schema value not currently used by an endpoint. `FinancialPeriod.status` is `OPEN|CLOSED`; `ensureOpenPeriod()` selects the latest open period or creates `AUTO-FY<year>`; there is no period-close endpoint yet.

### 3.3 Goods receipt, sales order, approval

- Goods receipt: created with `status=RECEIVED` (no draft-receive step in code).
- Sales order: `DRAFT → CONFIRMED` (`/confirm`) → `SHIPPED` (`/fulfill` all lines) or stays `CONFIRMED` on partial fulfilment; `PAID` set by the O2C workflow.
- Approval: `PENDING → APPROVED|REJECTED` via `/approvals/:id/decide`; PO status is updated in the same transaction.

### 3.4 Workflow compensation behaviour

`runPurchaseToPay` and `runOrderToCash` in `apps/api/src/lib/workflow.ts` wrap **all** business writes in **one Prisma transaction**. Any failure (validation, over-receipt, insufficient stock, duplicate invoice, unbalanced journal) throws before commit; Prisma rolls back the entire set of rows. This is the implemented compensation strategy: **atomic rollback, no partial documents**. Additional behaviour:

1. The failing step name is captured in `WorkflowError.step` and returned as `422 BUSINESS_RULE_VIOLATION` with `error.details.step`.
2. A `WORKFLOW_P2P_FAILED` / `WORKFLOW_O2C_FAILED` audit row is written by the router.
3. `recordFailedWorkflow()` persists a `IntegrationJob` with `status=FAILED`, `attempts=1`, `lastError` and a generated `idempotencyKey` (`<type>:<FAIL-number>`), so the failure is durable.
4. Successful runs persist a `COMPLETED` `IntegrationJob` (`WORKFLOW_P2P`/`WORKFLOW_O2C`) containing the full result and input in `payload`; `GET /workflows` exposes these executions.
5. There is **no compensating endpoint and no long-running saga**: once committed, reversing a document must be done via new reversing rows (schema supports `REVERSED`) in a future implementation.
6. No external side effects exist, so no out-of-band compensation (refund, email recall, bank reversal) is needed.

## 4. Client guidance

- Import [postman/EnterpriseX.postman_collection.json](../postman/EnterpriseX.postman_collection.json) and run **Auth → Login** first; its test script sets `{{accessToken}}` and `{{refreshToken}}`.
- On `401`, call `/auth/refresh` once and retry; the web client already implements this with a single-flight refresh in `apps/web/lib/api.ts`.
- Treat `409`/`422` as terminal for that attempt — they indicate duplicates or broken business rules.
- Always quote `meta.requestId` in bug reports and assessment evidence.
- Send `X-API-Version: 1` and `X-Request-ID: <uuid>` for forward compatibility.
