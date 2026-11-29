# EnterpriseX Database Design

**Source of truth:** `apps/api/prisma/schema.prisma` (Prisma 6, PostgreSQL provider, `env("DATABASE_URL")` with `directUrl = env("DIRECT_URL")`). This document describes that schema as it exists in the current snapshot; proposed indexes are labelled as proposals and are **not** in the schema yet.

## 1. Modeling principles

- PostgreSQL is the single system of record. Money is `Decimal @db.Decimal(14, 2)` (tax rate `Decimal(5,2)`); never use `Float` for amounts.
- IDs are `cuid()` strings. Human-facing numbers (`poNumber`, `grNumber`, `soNumber`, `invoiceNumber`, `paymentNumber`, `journalNumber`, `Vendor.code`, `Account.code`, `FinancialPeriod.code`) are `@unique` and are the natural idempotency anchors.
- `DocumentStatus` is a shared enum covering the PO, receipt, sales and invoice lifecycles: `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `PARTIALLY_RECEIVED`, `RECEIVED`, `CONFIRMED`, `SHIPPED`, `INVOICED`, `POSTED`, `PAID`, `PARTIALLY_PAID`, `VOID`, `CANCELLED`, `CLOSED`, `REVERSED`. Not every value applies to every entity — the owning module must validate the allowed subset.
- `StockLedger` is append-only: each movement stores a resulting `balanceQty` and `balanceValue`; never UPDATE a ledger row to correct stock.
- Soft references (`referenceType`/`referenceId`, `sourceType`/`sourceId`, `entityType`/`entityId`) are intentional polymorphic links; they cannot be enforced by foreign keys and require application-level validation.
- `AuditLog` writes are best-effort (`apps/api/src/lib/audit.ts` catches failures) so auditing never aborts a business transaction. This is a deliberate trade-off that must be compensated by operational alerting.

## 2. Entity relationship diagram

```mermaid
erDiagram
  Organization ||--o{ Branch : "has branches"
  Organization ||--o{ Department : "has departments"
  Organization ||--o{ Warehouse : "has warehouses"
  Organization ||--o{ User : "employs"
  Branch ||--o{ Department : "scopes"
  Branch ||--o{ Warehouse : "hosts"
  Branch ||--o{ User : "assigns"
  Department ||--o{ User : "assigns"
  Warehouse ||--o{ User : "assigns"
  User ||--o{ RefreshToken : "owns"
  User ||--o{ AuditLog : "generates"
  User ||--o{ Approval : "decides"
  User ||--o{ PurchaseOrder : "created_by"
  User ||--o{ PurchaseOrder : "approved_by"
  User ||--o{ GoodsReceipt : "received_by"
  User ||--o{ SalesOrder : "created_by"

  Vendor ||--o{ PurchaseOrder : "supplies"
  Vendor ||--o{ Invoice : "billed_on"
  Warehouse ||--o{ PurchaseOrder : "delivers_to"
  Department ||--o{ PurchaseOrder : "cost_center"
  PurchaseOrder ||--|{ PurchaseOrderItem : "contains"
  PurchaseOrder ||--o{ GoodsReceipt : "received_by"
  PurchaseOrder ||--o{ Approval : "approval_tasks"
  Warehouse ||--o{ GoodsReceipt : "receives_at"
  GoodsReceipt ||--|{ GoodsReceiptItem : "contains"
  PurchaseOrderItem ||--o{ GoodsReceiptItem : "is_received_as"

  Warehouse ||--o{ InventoryItem : "stocks"
  Warehouse ||--o{ StockLedger : "records_movements"
  InventoryItem ||--o{ StockLedger : "movements_for_sku"
  Warehouse ||--o{ SalesOrder : "fulfils"
  SalesOrder ||--|{ SalesOrderItem : "contains"
  SalesOrder ||--o{ Invoice : "billed_by"

  Invoice ||--|{ InvoiceItem : "contains"
  Invoice ||--o{ Payment : "settled_by"
  FinancialPeriod ||--o{ JournalEntry : "contains"
  JournalEntry ||--|{ JournalLine : "contains"
  Account ||--o{ JournalLine : "is_posted_to"

  Organization {
    String id PK
    String code UK
    String name
    DateTime createdAt
  }
  Branch {
    String id PK
    String orgId FK
    String code
    String name
  }
  Department {
    String id PK
    String orgId FK
    String branchId FK
    String code
    String name
  }
  Warehouse {
    String id PK
    String orgId FK
    String branchId FK
    String code
    String name
  }
  User {
    String id PK
    String email UK
    String passwordHash
    Role role
    String orgId FK
    String branchId FK
    String departmentId FK
    String warehouseId FK
    Boolean isActive
  }
  RefreshToken {
    String id PK
    String userId FK
    String tokenHash UK
    DateTime expiresAt
    DateTime revokedAt
  }
  Vendor {
    String id PK
    String code UK
    String name
    String email
    String taxId
    Boolean isActive
  }
  Account {
    String id PK
    String code UK
    String name
    AccountType type
    String parentId
    Boolean isActive
  }
  PurchaseOrder {
    String id PK
    String poNumber UK
    String vendorId FK
    String warehouseId FK
    String departmentId FK
    DocumentStatus status
    String currency
    Decimal totalAmount
    String createdById FK
    String approvedById FK
  }
  PurchaseOrderItem {
    String id PK
    String poId FK
    String sku
    String description
    Int quantity
    Int receivedQty
    Decimal unitPrice
    String accountId
  }
  GoodsReceipt {
    String id PK
    String grNumber UK
    String poId FK
    String warehouseId FK
    DocumentStatus status
    String receivedById FK
    DateTime receivedAt
  }
  GoodsReceiptItem {
    String id PK
    String grId FK
    String poItemId FK
    Int quantity
    Decimal unitCost
  }
  InventoryItem {
    String id PK
    String sku UK
    String warehouseId FK
    Int quantity
    Decimal averageCost
  }
  StockLedger {
    String id PK
    String sku
    String warehouseId FK
    MovementType movementType
    Int quantity
    Decimal unitCost
    Int balanceQty
    Decimal balanceValue
    String referenceType
    String referenceId
  }
  SalesOrder {
    String id PK
    String soNumber UK
    String customerName
    String warehouseId FK
    DocumentStatus status
    Decimal totalAmount
    String createdById FK
  }
  SalesOrderItem {
    String id PK
    String soId FK
    String sku
    Int quantity
    Int fulfilledQty
    Decimal unitPrice
  }
  Invoice {
    String id PK
    String invoiceNumber UK
    InvoiceType type
    String referenceType
    String referenceId
    String vendorId FK
    String salesOrderId FK
    String customerName
    DocumentStatus status
    Decimal amount
    Decimal taxAmount
    Decimal totalAmount
    DateTime dueDate
    DateTime postedAt
  }
  InvoiceItem {
    String id PK
    String invoiceId FK
    String description
    Int quantity
    Decimal unitPrice
    Decimal taxRate
    Decimal amount
  }
  Payment {
    String id PK
    String paymentNumber UK
    String invoiceId FK
    Decimal amount
    String method
    PaymentStatus status
    DateTime paidAt
  }
  Approval {
    String id PK
    String entityType
    String entityId
    String approverId FK
    ApprovalStatus status
    Decimal limitAmount
    String comment
    DateTime decidedAt
    String purchaseOrderId FK
  }
  FinancialPeriod {
    String id PK
    String code UK
    DateTime startDate
    DateTime endDate
    PeriodStatus status
  }
  JournalEntry {
    String id PK
    String journalNumber UK
    String periodId FK
    String description
    String sourceType
    String sourceId
    JournalStatus status
    DateTime postedAt
  }
  JournalLine {
    String id PK
    String journalId FK
    String accountId FK
    Decimal debit
    Decimal credit
    String description
  }
  AuditLog {
    String id PK
    String userId FK
    String action
    String entityType
    String entityId
    Json metadata
    String ip
    DateTime createdAt
  }
  IntegrationJob {
    String id PK
    String type
    String idempotencyKey UK
    Json payload
    JobStatus status
    Int attempts
    String lastError
    DateTime completedAt
  }
  Attachment {
    String id PK
    String entityType
    String entityId
    String fileName
    String url
  }
```

Notes on the diagram:

- `Account.parentId` is a plain `String?` in the schema — there is no Prisma self-relation, so the chart-of-accounts hierarchy is a convention, not an enforced FK.
- The FastAPI service (`services/finance/app/db.py`) queries the quoted PascalCase Prisma tables (`"JournalEntry"`, `"JournalLine"`, `"Account"`, `"PurchaseOrder"`, `"SalesOrder"`, `"Invoice"`, `"InventoryItem"`, `"GoodsReceipt"`, `"GoodsReceiptItem"`, `"Payment"`, `"FinancialPeriod"`) with read-only SQLAlchemy Core. It reports `source: "database"` when the connection works and falls back to synthetic `source: "sample"` data only on connection/query failure or when `FINANCE_DISABLE_DB` is set. No data is duplicated into another store.
- `PurchaseOrderItem.accountId` is likewise a plain `String?`; no `Account` relation is declared.
- `User` has two named relations to `PurchaseOrder` (`POCreatedBy`, `POApprovedBy`), shown as two edges above.
- `Approval.entityType/entityId` can point at any entity; `Approval.purchaseOrderId` is the one typed PO link.

## 3. Transaction boundaries

All multi-row changes run in a single `prisma.$transaction(...)` in the owning module. The boundaries below describe the implemented code in `apps/api/src/modules/*.ts` and `apps/api/src/lib/workflow.ts`; the "Period close" row is a target because no period-close endpoint exists yet.

| Operation | Writes inside one transaction | Rollback trigger |
| --- | --- | --- |
| Submit PO for approval | `PurchaseOrder.status`, `Approval` row, audit | Validation error, no approver eligible |
| Approve/reject PO | `Approval.status/decidedAt`, `PurchaseOrder.status/approvedById/approvedAt`, audit | Stale status, approver lacks role/limit |
| Create goods receipt | `GoodsReceipt` + items, `PurchaseOrderItem.receivedQty`, `PurchaseOrder.status`, `InventoryItem.quantity/averageCost`, `StockLedger` IN row, audit | Quantity exceeds outstanding, closed period, negative stock |
| Post purchase/sale invoice | `Invoice.status=POSTED/postedAt`, `JournalEntry` + balanced `JournalLine`s, `SalesOrder.status=INVOICED` (sales) | Debits ≠ credits, closed period, duplicate number |
| Complete payment | `Payment.status=COMPLETED/paidAt`, `Invoice.status=PAID` or `PARTIALLY_PAID`, journal cash/AR lines | Already paid, amount > outstanding, duplicate idempotency key |
| Period close | `FinancialPeriod.status=CLOSED`, reversal entries if allowed | Unposted documents in period (application check) |
| Refresh rotation | Revoke old `RefreshToken`, insert new hashed token | Invalid/expired token |
| Integration job retry | `IntegrationJob.status/attempts/lastError`, downstream effect | Duplicate `idempotencyKey`, permanent failure → `DEAD` |

`writeAudit()` is intentionally outside the critical path (it swallows errors); if a compliance-grade audit trail is required later, move it into the transaction or add an outbox table.

## 4. Concurrency control and idempotency

1. **Optimistic status checks.** Before mutating, read the aggregate's `status` (and version-relevant quantities) inside the transaction and compare with the expected value. If it changed, return `409 CONFLICT` / `422 BUSINESS_RULE_VIOLATION`. Example: only `DRAFT` → `PENDING_APPROVAL`, only `APPROVED` → receipt creation; receipt recalculates `quantity - receivedQty` on every attempt rather than trusting a client-supplied value.
2. **Unique idempotency keys.** Business numbers and `IntegrationJob.idempotencyKey` are `@unique`. A duplicate request should be detected by the unique constraint and mapped to the original resource or `409 CONFLICT` — never create a second document.
3. **Hashed refresh tokens.** `RefreshToken.tokenHash @unique` prevents reuse; refresh rotates by setting `revokedAt` on the old row and creating a new row in the same transaction.
4. **Escalation via `SELECT ... FOR UPDATE`.** Prisma does not expose row locking directly; for high-contention SKUs/POs use `prisma.$queryRaw` with `SELECT ... FOR UPDATE` inside the transaction, or use Postgres advisory locks. This is a recommended enhancement, not current code.
5. **Ledger balance derivation.** `StockLedger.balanceQty/Value` must be derived from the locked current `InventoryItem` row inside the transaction; two concurrent movements must be serialised on that row.
6. **Out-of-order webhooks.** Store the external event ID in `IntegrationJob.idempotencyKey`; return the stored result for replays instead of reapplying side effects.

Target state machine rules (see [API.md](API.md) §4):

- **PO:** `DRAFT → PENDING_APPROVAL → APPROVED → PARTIALLY_RECEIVED → RECEIVED → CLOSED` (with `REJECTED`/`CANCELLED` exits).
- **Invoice:** `DRAFT → POSTED → PAID` (with `PARTIALLY_PAID`, `VOID`, `REVERSED` exits).
- **Payment:** `PENDING → COMPLETED | FAILED` are the enum values, but `POST /finance/payments` currently creates the row directly as `COMPLETED`; there is no separate completion route.
- **Journal:** `DRAFT → POSTED → REVERSED` (schema default is `POSTED`; creators should set `DRAFT` explicitly when a review step is needed).
- **Approval:** `PENDING → APPROVED | REJECTED`.

## 5. Indexes

### Present in the schema

| Model | Index / constraint | Purpose |
| --- | --- | --- |
| `StockLedger` | `@@index([sku, createdAt])` | Ledger-by-SKU and chronological movement queries |
| `AuditLog` | `@@index([entityType, entityId])` | Audit trail lookup by entity |
| All `@unique` fields | B-tree unique indexes including `@@unique([orgId, code])` on Branch/Department/Warehouse | Natural-key lookup and idempotency |

### Proposed (not yet in the schema — add via a new migration after measuring)

| Model | Proposed index | Query it accelerates |
| --- | --- | --- |
| `PurchaseOrder` | `@@index([status, createdAt])`, `@@index([vendorId, status])` | Approval queues, vendor history |
| `PurchaseOrderItem` | `@@index([poId])`, `@@index([sku])` | Receipt matching, SKU demand |
| `GoodsReceipt` | `@@index([poId])`, `@@index([warehouseId, receivedAt])` | Receipt history per PO/warehouse |
| `InventoryItem` | `@@index([warehouseId, sku])` | Stock-on-hand per warehouse |
| `StockLedger` | `@@index([warehouseId, sku, createdAt])` | Valuation by location |
| `SalesOrder` | `@@index([status, createdAt])`, `@@index([warehouseId])` | Fulfilment queue |
| `Invoice` | `@@index([status, dueDate])`, `@@index([vendorId, status])`, `@@index([type, status])` | Aging and AP/AR reports |
| `Payment` | `@@index([invoiceId])`, `@@index([status])` | Settlement lookups |
| `Approval` | `@@index([status, approverId])`, `@@index([entityType, entityId])` | My-approvals queue |
| `JournalEntry` | `@@index([periodId, status])`, `@@index([sourceType, sourceId])` | Period close and source tracing |
| `JournalLine` | `@@index([accountId])`, `@@index([journalId])` | Trial balance |
| `RefreshToken` | `@@index([userId, expiresAt])` | Cleanup of expired tokens |
| `IntegrationJob` | `@@index([status, createdAt])` | Worker polling for pending jobs |

Add indexes with `prisma migrate dev --name <descriptive_name>`; do not hand-edit applied migrations.

## 6. Migration discipline

0. The initial migration is committed at `apps/api/prisma/migrations/20261129082437_init/migration.sql` with `migration_lock.toml`; use `npx prisma migrate status --schema apps/api/prisma/schema.prisma` to verify it is applied.
1. One logical change per migration, reviewed and committed with the code that uses it.
2. Local: `npm run db:generate`, then `npx prisma migrate dev --schema apps/api/prisma/schema.prisma --name <change_name>`. Note the root `db:migrate` script is pinned to `--name init`, so use the explicit CLI after the first migration.
3. Never edit an applied migration. For a correction, add a forward migration (including data backfills with `UPDATE ... WHERE` guarded by row counts).
4. Production: apply with `prisma migrate deploy` as a deployment step **before** starting new API containers; back up `pgdata` first. Avoid `prisma db push` outside throwaway environments.
5. Destructive changes (drop column/table, narrowing a type, adding `NOT NULL` to populated tables) require a documented two-phase rollout: additive migration → backfill → cutover → cleanup migration.
6. Seed data comes only from `apps/api/prisma/seed.ts` and uses `upsert`; it is safe to rerun but must never be used to "repair" production data.
7. Verify migration health with `npx prisma migrate status --schema apps/api/prisma/schema.prisma` and record the output in submission evidence.
8. Do not commit `.env` or database dumps. Restore tests use synthetic data only.
