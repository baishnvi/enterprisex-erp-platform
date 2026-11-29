import { randomBytes } from 'crypto';
import {
  ApprovalStatus,
  DocumentStatus,
  JobStatus,
  MovementType,
  Prisma,
  Role,
} from '@prisma/client';
import { prisma } from './prisma';
import { badRequest, conflict, forbidden, notFound, unprocessable } from './errors';

/** Either the root client or an interactive-transaction client. */
export type Db = Prisma.TransactionClient | typeof prisma;

export const APPROVAL_LIMIT = 100000;

const ACCOUNT_FALLBACKS: Record<string, { name: string; type: Prisma.AccountCreateInput['type'] }> = {
  '1000': { name: 'Cash and Bank', type: 'ASSET' },
  '1100': { name: 'Accounts Receivable', type: 'ASSET' },
  '1200': { name: 'Inventory', type: 'ASSET' },
  '2100': { name: 'Accounts Payable', type: 'LIABILITY' },
  '2200': { name: 'Goods Received Not Invoiced', type: 'LIABILITY' },
  '4000': { name: 'Sales Revenue', type: 'REVENUE' },
  '5000': { name: 'Cost of Goods Sold', type: 'EXPENSE' },
  '6000': { name: 'Operating Expenses', type: 'EXPENSE' },
  '7000': { name: 'Tax Payable', type: 'LIABILITY' },
};

export const ACCOUNT_CODES = {
  CASH: '1000',
  AR: '1100',
  INVENTORY: '1200',
  AP: '2100',
  GRNI: '2200',
  REVENUE: '4000',
  COGS: '5000',
  EXPENSE: '6000',
  TAX: '7000',
} as const;

/** Prisma Decimal (or plain number) -> plain JSON-safe number. */
export const toNumber = (value: number | Prisma.Decimal | null | undefined): number =>
  value === null || value === undefined ? 0 : Number(value);

export const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

export const generateNumber = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString('hex').toUpperCase()}`;

export const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

export interface Totals {
  amount: number;
  taxAmount: number;
  totalAmount: number;
}

export const computeTotals = (
  items: Array<{ quantity: number; unitPrice: number }>,
  taxRate = 0,
): Totals => {
  const amount = roundMoney(items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0));
  const taxAmount = roundMoney((amount * (taxRate ?? 0)) / 100);
  return { amount, taxAmount, totalAmount: roundMoney(amount + taxAmount) };
};

export const canApproveAmount = (role: Role, amount: number): boolean =>
  role === 'ADMIN' || role === 'DEPARTMENT_MANAGER' || amount <= APPROVAL_LIMIT;

export const assertApprovalLimit = (role: Role, amount: number): void => {
  if (!canApproveAmount(role, amount)) {
    throw unprocessable(`Approval limit of ${APPROVAL_LIMIT} exceeded for amount ${roundMoney(amount)}`, {
      approvalLimit: APPROVAL_LIMIT,
      requestedAmount: roundMoney(amount),
    });
  }
};

export async function resolveVendor(db: Db, identifier: string) {
  const vendor = await db.vendor.findFirst({
    where: { OR: [{ id: identifier }, { code: identifier }] },
  });
  if (!vendor) throw notFound(`Vendor '${identifier}'`);
  if (!vendor.isActive) throw unprocessable(`Vendor '${vendor.code}' is inactive`);
  return vendor;
}

export async function resolveWarehouse(
  db: Db,
  identifier: string | null | undefined,
  orgId: string,
  userWarehouseId?: string | null,
  role: Role = 'ADMIN',
) {
  if (!identifier) throw badRequest('Warehouse is required');
  const warehouse = await db.warehouse.findFirst({
    where: { orgId, OR: [{ id: identifier }, { code: identifier }] },
  });
  if (!warehouse) throw notFound(`Warehouse '${identifier}'`);
  if (role !== 'ADMIN' && userWarehouseId && warehouse.id !== userWarehouseId) {
    throw forbidden('Resource belongs to another warehouse');
  }
  return warehouse;
}

export async function resolveDepartment(db: Db, identifier: string | null | undefined, orgId: string) {
  if (!identifier) return null;
  const department = await db.department.findFirst({
    where: { orgId, OR: [{ id: identifier }, { code: identifier }] },
  });
  if (!department) throw notFound(`Department '${identifier}'`);
  return department;
}

export async function resolveAccountCode(db: Db, code: string) {
  const fallback = ACCOUNT_FALLBACKS[code] ?? { name: `Account ${code}`, type: 'EXPENSE' as const };
  return db.account.upsert({
    where: { code },
    update: {},
    create: { code, name: fallback.name, type: fallback.type },
  });
}

export async function ensureOpenPeriod(db: Db) {
  const open = await db.financialPeriod.findFirst({
    where: { status: 'OPEN' },
    orderBy: { startDate: 'desc' },
  });
  if (open) return open;
  const year = new Date().getUTCFullYear();
  const period = await db.financialPeriod.upsert({
    where: { code: `AUTO-FY${year}` },
    update: { status: 'OPEN' },
    create: {
      code: `AUTO-FY${year}`,
      startDate: new Date(Date.UTC(year, 0, 1)),
      endDate: new Date(Date.UTC(year, 11, 31, 23, 59, 59)),
      status: 'OPEN',
    },
  });
  if (period.status !== 'OPEN') throw unprocessable('No open financial period is available');
  return period;
}

export interface JournalLineInput {
  accountCode: string;
  debit?: number;
  credit?: number;
  description?: string;
}

/** Creates a balanced posted journal. All amounts are rounded to 2 decimals before persistence. */
export async function createJournal(
  db: Db,
  input: {
    description: string;
    sourceType?: string | null;
    sourceId?: string | null;
    lines: JournalLineInput[];
  },
) {
  const lines = input.lines
    .map((line) => ({
      ...line,
      debit: roundMoney(line.debit ?? 0),
      credit: roundMoney(line.credit ?? 0),
    }))
    .filter((line) => line.debit !== 0 || line.credit !== 0);

  if (lines.length === 0) throw badRequest('A journal requires at least one non-zero line');
  const totalDebit = roundMoney(lines.reduce((sum, line) => sum + line.debit, 0));
  const totalCredit = roundMoney(lines.reduce((sum, line) => sum + line.credit, 0));
  if (Math.abs(totalDebit - totalCredit) > 0.001) {
    throw unprocessable('Journal debits and credits must balance', { totalDebit, totalCredit });
  }

  const period = await ensureOpenPeriod(db);
  const prepared: Array<Prisma.JournalLineUncheckedCreateWithoutJournalInput> = [];
  for (const line of lines) {
    const account = await resolveAccountCode(db, line.accountCode);
    prepared.push({
      accountId: account.id,
      debit: new Prisma.Decimal(line.debit.toFixed(2)),
      credit: new Prisma.Decimal(line.credit.toFixed(2)),
      description: line.description ?? null,
    });
  }

  return db.journalEntry.create({
    data: {
      journalNumber: generateNumber('JV'),
      periodId: period.id,
      description: input.description,
      sourceType: input.sourceType ?? null,
      sourceId: input.sourceId ?? null,
      status: 'POSTED',
      postedAt: new Date(),
      lines: { create: prepared },
    },
    include: { lines: { include: { account: { select: { code: true, name: true } } } } },
  });
}

export interface StockMovementInput {
  sku: string;
  name?: string;
  warehouseId: string;
  movementType: MovementType;
  /** Signed delta: IN is positive, OUT and negative ADJUSTMENT are negative. */
  quantity: number;
  unitCost: number;
  referenceType: string;
  referenceId: string;
}

/** Upserts inventory, maintains weighted average cost and writes one stock ledger row. */
export async function applyStockMovement(db: Db, input: StockMovementInput) {
  if (input.quantity === 0) throw badRequest('Stock movement quantity must not be zero');
  const existing = await db.inventoryItem.findUnique({ where: { sku: input.sku } });
  if (existing && existing.warehouseId !== input.warehouseId) {
    throw conflict(`SKU '${input.sku}' is registered in a different warehouse`);
  }

  const currentQty = existing?.quantity ?? 0;
  const currentAvg = toNumber(existing?.averageCost);
  const nextQty = currentQty + input.quantity;
  if (nextQty < 0) {
    throw unprocessable(`Insufficient stock for SKU '${input.sku}'`, {
      available: currentQty,
      requested: Math.abs(input.quantity),
    });
  }

  let nextAvg = currentAvg;
  if (input.quantity > 0) {
    const incomingCost = input.unitCost > 0 ? input.unitCost : currentAvg;
    nextAvg = nextQty > 0 ? (currentQty * currentAvg + input.quantity * incomingCost) / nextQty : incomingCost;
  } else if (currentQty === 0) {
    nextAvg = 0;
  }

  const averageCost = new Prisma.Decimal(roundMoney(nextAvg).toFixed(2));
  const inventory = await db.inventoryItem.upsert({
    where: { sku: input.sku },
    update: { quantity: nextQty, averageCost },
    create: {
      sku: input.sku,
      name: input.name ?? input.sku,
      warehouseId: input.warehouseId,
      quantity: nextQty,
      averageCost,
    },
  });
  const ledger = await db.stockLedger.create({
    data: {
      sku: input.sku,
      warehouseId: input.warehouseId,
      movementType: input.movementType,
      quantity: input.quantity,
      unitCost: new Prisma.Decimal(roundMoney(input.unitCost).toFixed(2)),
      balanceQty: nextQty,
      balanceValue: new Prisma.Decimal(roundMoney(nextQty * nextAvg).toFixed(2)),
      referenceType: input.referenceType,
      referenceId: input.referenceId,
    },
  });
  return { inventory, ledger, averageCost: roundMoney(nextAvg), balanceQty: nextQty };
}

/** Turns any workflow failure into a durable execution record without masking the original error. */
async function recordFailedWorkflow(type: string, input: unknown, step: string, detail: string) {
  try {
    await prisma.integrationJob.create({
      data: {
        type,
        idempotencyKey: `${type.toLowerCase()}:${generateNumber('FAIL')}`,
        payload: asJson({ input, error: { step, message: detail } }),
        status: JobStatus.FAILED,
        attempts: 1,
        lastError: detail,
      },
    });
  } catch {
    // Never mask the original workflow failure.
  }
}

export class WorkflowError extends Error {
  public readonly step: string;
  public readonly detail?: string;

  constructor(message: string, step: string, detail?: string) {
    super(detail ? `${message} (${step}: ${detail})` : `${message} (${step})`);
    this.name = 'WorkflowError';
    this.step = step;
    this.detail = detail;
    Object.setPrototypeOf(this, WorkflowError.prototype);
  }
}

export interface WorkflowActor {
  id: string;
  role: Role;
  orgId: string;
  warehouseId?: string | null;
}

export interface PurchaseToPayInput {
  vendorCode: string;
  warehouseCode: string;
  departmentCode?: string;
  items: Array<{ sku: string; description: string; quantity: number; unitPrice: number }>;
  taxRate?: number;
}

export interface OrderToCashInput {
  customerName: string;
  warehouseCode: string;
  items: Array<{ sku: string; quantity: number; unitPrice: number }>;
  taxRate?: number;
}

export interface WorkflowStep {
  step: string;
  status: 'COMPLETED';
  entityType: string;
  entityId: string;
  details?: Record<string, unknown>;
}

export interface WorkflowResult {
  type: 'PURCHASE_TO_PAY' | 'ORDER_TO_CASH';
  reference: string;
  steps: WorkflowStep[];
  totals: Totals;
}

/**
 * Purchase-to-Pay orchestration: PO (auto-approved) -> GR + stock -> purchase invoice
 * -> payment -> journals. Every business write happens in ONE transaction; any failure
 * throws WorkflowError and the transaction rollback is the compensation (no partial writes).
 */
export async function runPurchaseToPay(
  input: PurchaseToPayInput,
  actor: WorkflowActor,
): Promise<WorkflowResult> {
  let currentStep = 'VALIDATION';
  try {
    return await prisma.$transaction(
      async (tx) => {
        const steps: WorkflowStep[] = [];

        currentStep = 'RESOLVE_VENDOR';
        const vendor = await resolveVendor(tx, input.vendorCode);
        currentStep = 'RESOLVE_WAREHOUSE';
        const warehouse = await resolveWarehouse(
          tx,
          input.warehouseCode,
          actor.orgId,
          actor.warehouseId,
          actor.role,
        );
        currentStep = 'RESOLVE_DEPARTMENT';
        const department = await resolveDepartment(tx, input.departmentCode, actor.orgId);
        const totals = computeTotals(input.items, input.taxRate ?? 0);

        currentStep = 'CREATE_PURCHASE_ORDER';
        const po = await tx.purchaseOrder.create({
          data: {
            poNumber: generateNumber('PO'),
            vendorId: vendor.id,
            warehouseId: warehouse.id,
            departmentId: department?.id ?? null,
            status: DocumentStatus.APPROVED,
            currency: 'INR',
            totalAmount: new Prisma.Decimal(totals.totalAmount.toFixed(2)),
            createdById: actor.id,
            approvedById: actor.id,
            approvedAt: new Date(),
            items: {
              create: input.items.map((item) => ({
                sku: item.sku,
                description: item.description,
                quantity: item.quantity,
                unitPrice: new Prisma.Decimal(roundMoney(item.unitPrice).toFixed(2)),
              })),
            },
          },
          include: { items: true },
        });
        await tx.approval.create({
          data: {
            entityType: 'PURCHASE_ORDER',
            entityId: po.id,
            purchaseOrderId: po.id,
            approverId: actor.id,
            status: ApprovalStatus.APPROVED,
            limitAmount: new Prisma.Decimal(totals.totalAmount.toFixed(2)),
            comment: 'Auto-approved by purchase-to-pay workflow',
            decidedAt: new Date(),
          },
        });
        steps.push({
          step: 'CREATE_PURCHASE_ORDER',
          status: 'COMPLETED',
          entityType: 'PurchaseOrder',
          entityId: po.id,
          details: { poNumber: po.poNumber, status: po.status, totalAmount: totals.totalAmount, autoApproved: true },
        });

        currentStep = 'CREATE_GOODS_RECEIPT';
        const gr = await tx.goodsReceipt.create({
          data: {
            grNumber: generateNumber('GR'),
            poId: po.id,
            warehouseId: warehouse.id,
            status: DocumentStatus.RECEIVED,
            receivedById: actor.id,
            receivedAt: new Date(),
          },
        });
        for (const item of po.items) {
          await tx.goodsReceiptItem.create({
            data: { grId: gr.id, poItemId: item.id, quantity: item.quantity, unitCost: item.unitPrice },
          });
          await tx.purchaseOrderItem.update({
            where: { id: item.id },
            data: { receivedQty: item.quantity },
          });
          await applyStockMovement(tx, {
            sku: item.sku,
            name: item.description,
            warehouseId: warehouse.id,
            movementType: MovementType.IN,
            quantity: item.quantity,
            unitCost: toNumber(item.unitPrice),
            referenceType: 'GOODS_RECEIPT',
            referenceId: gr.id,
          });
        }
        await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: DocumentStatus.RECEIVED } });
        const gcJournal = await createJournal(tx, {
          description: `Goods receipt ${gr.grNumber} for ${po.poNumber}`,
          sourceType: 'GOODS_RECEIPT',
          sourceId: gr.id,
          lines: [
            { accountCode: ACCOUNT_CODES.INVENTORY, debit: totals.amount, description: 'Inventory received' },
            { accountCode: ACCOUNT_CODES.GRNI, credit: totals.amount, description: 'Goods received not invoiced' },
          ],
        });
        steps.push({
          step: 'CREATE_GOODS_RECEIPT',
          status: 'COMPLETED',
          entityType: 'GoodsReceipt',
          entityId: gr.id,
          details: { grNumber: gr.grNumber, status: gr.status, journalNumber: gcJournal.journalNumber },
        });

        currentStep = 'CREATE_PURCHASE_INVOICE';
        const duplicateInvoice = await tx.invoice.findFirst({
          where: { type: 'PURCHASE', referenceId: gr.id },
          select: { id: true, invoiceNumber: true },
        });
        if (duplicateInvoice) {
          throw unprocessable('A purchase invoice already exists for this goods receipt', {
            invoiceId: duplicateInvoice.id,
            invoiceNumber: duplicateInvoice.invoiceNumber,
          });
        }
        const invoice = await tx.invoice.create({
          data: {
            invoiceNumber: generateNumber('PINV'),
            type: 'PURCHASE',
            referenceType: 'GOODS_RECEIPT',
            referenceId: gr.id,
            vendorId: vendor.id,
            status: DocumentStatus.POSTED,
            amount: new Prisma.Decimal(totals.amount.toFixed(2)),
            taxAmount: new Prisma.Decimal(totals.taxAmount.toFixed(2)),
            totalAmount: new Prisma.Decimal(totals.totalAmount.toFixed(2)),
            dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            postedAt: new Date(),
            items: {
              create: input.items.map((item) => {
                const amount = roundMoney(item.quantity * item.unitPrice);
                const tax = roundMoney((amount * (input.taxRate ?? 0)) / 100);
                return {
                  description: item.description,
                  quantity: item.quantity,
                  unitPrice: new Prisma.Decimal(roundMoney(item.unitPrice).toFixed(2)),
                  taxRate: new Prisma.Decimal(String(input.taxRate ?? 0)),
                  amount: new Prisma.Decimal(roundMoney(amount + tax).toFixed(2)),
                };
              }),
            },
          },
        });
        const pinvJournal = await createJournal(tx, {
          description: `Purchase invoice ${invoice.invoiceNumber} for ${gr.grNumber}`,
          sourceType: 'INVOICE',
          sourceId: invoice.id,
          lines: [
            { accountCode: ACCOUNT_CODES.GRNI, debit: totals.amount },
            ...(totals.taxAmount > 0 ? [{ accountCode: ACCOUNT_CODES.TAX, debit: totals.taxAmount }] : []),
            { accountCode: ACCOUNT_CODES.AP, credit: totals.totalAmount },
          ],
        });
        steps.push({
          step: 'CREATE_PURCHASE_INVOICE',
          status: 'COMPLETED',
          entityType: 'Invoice',
          entityId: invoice.id,
          details: { invoiceNumber: invoice.invoiceNumber, status: invoice.status, journalNumber: pinvJournal.journalNumber },
        });

        currentStep = 'RECORD_PAYMENT';
        const payment = await tx.payment.create({
          data: {
            paymentNumber: generateNumber('PAY'),
            invoiceId: invoice.id,
            amount: new Prisma.Decimal(totals.totalAmount.toFixed(2)),
            method: 'BANK_TRANSFER',
            status: 'COMPLETED',
            paidAt: new Date(),
          },
        });
        const payJournal = await createJournal(tx, {
          description: `Payment ${payment.paymentNumber} for ${invoice.invoiceNumber}`,
          sourceType: 'PAYMENT',
          sourceId: payment.id,
          lines: [
            { accountCode: ACCOUNT_CODES.AP, debit: totals.totalAmount },
            { accountCode: ACCOUNT_CODES.CASH, credit: totals.totalAmount },
          ],
        });
        await tx.invoice.update({ where: { id: invoice.id }, data: { status: DocumentStatus.PAID } });
        steps.push({
          step: 'RECORD_PAYMENT',
          status: 'COMPLETED',
          entityType: 'Payment',
          entityId: payment.id,
          details: { paymentNumber: payment.paymentNumber, journalNumber: payJournal.journalNumber },
        });

        currentStep = 'RECORD_WORKFLOW_EXECUTION';
        const result: WorkflowResult = {
          type: 'PURCHASE_TO_PAY',
          reference: po.poNumber,
          steps,
          totals,
        };
        const job = await tx.integrationJob.create({
          data: {
            type: 'WORKFLOW_P2P',
            idempotencyKey: `p2p:${generateNumber('RUN')}`,
            payload: asJson({ result: { ...result, steps: [...steps] }, input }),
            status: JobStatus.COMPLETED,
            attempts: 1,
            completedAt: new Date(),
          },
        });
        steps.push({
          step: 'RECORD_WORKFLOW_EXECUTION',
          status: 'COMPLETED',
          entityType: 'IntegrationJob',
          entityId: job.id,
          details: { type: job.type, idempotencyKey: job.idempotencyKey },
        });
        return result;
      },
      { maxWait: 10000, timeout: 30000 },
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown workflow failure';
    const wrapped =
      error instanceof WorkflowError
        ? error
        : new WorkflowError('Purchase-to-pay workflow failed', currentStep, detail);
    await recordFailedWorkflow('WORKFLOW_P2P', input, wrapped.step, detail);
    throw wrapped;
  }
}

/**
 * Order-to-Cash orchestration: SO -> fulfillment with stock OUT and COGS journal
 * -> sale invoice with AR/Revenue journal -> payment. ONE transaction, rollback on failure.
 */
export async function runOrderToCash(
  input: OrderToCashInput,
  actor: WorkflowActor,
): Promise<WorkflowResult> {
  let currentStep = 'VALIDATION';
  try {
    return await prisma.$transaction(
      async (tx) => {
        const steps: WorkflowStep[] = [];

        currentStep = 'RESOLVE_WAREHOUSE';
        const warehouse = await resolveWarehouse(
          tx,
          input.warehouseCode,
          actor.orgId,
          actor.warehouseId,
          actor.role,
        );
        const totals = computeTotals(input.items, input.taxRate ?? 0);

        currentStep = 'CREATE_SALES_ORDER';
        const so = await tx.salesOrder.create({
          data: {
            soNumber: generateNumber('SO'),
            customerName: input.customerName,
            warehouseId: warehouse.id,
            status: DocumentStatus.CONFIRMED,
            currency: 'INR',
            totalAmount: new Prisma.Decimal(totals.totalAmount.toFixed(2)),
            createdById: actor.id,
            items: {
              create: input.items.map((item) => ({
                sku: item.sku,
                description: item.sku,
                quantity: item.quantity,
                unitPrice: new Prisma.Decimal(roundMoney(item.unitPrice).toFixed(2)),
              })),
            },
          },
          include: { items: true },
        });
        steps.push({
          step: 'CREATE_SALES_ORDER',
          status: 'COMPLETED',
          entityType: 'SalesOrder',
          entityId: so.id,
          details: { soNumber: so.soNumber, status: so.status, totalAmount: totals.totalAmount },
        });

        currentStep = 'FULFILL_SALES_ORDER';
        let cogs = 0;
        for (const item of so.items) {
          const stock = await tx.inventoryItem.findUnique({ where: { sku: item.sku } });
          if (!stock || stock.quantity < item.quantity) {
            throw unprocessable(`Insufficient stock for SKU '${item.sku}'`, {
              available: stock?.quantity ?? 0,
              requested: item.quantity,
            });
          }
          await applyStockMovement(tx, {
            sku: item.sku,
            warehouseId: warehouse.id,
            movementType: MovementType.OUT,
            quantity: -item.quantity,
            unitCost: toNumber(stock.averageCost),
            referenceType: 'SALES_ORDER',
            referenceId: so.id,
          });
          await tx.salesOrderItem.update({
            where: { id: item.id },
            data: { fulfilledQty: item.quantity },
          });
          cogs = roundMoney(cogs + item.quantity * toNumber(stock.averageCost));
        }
        await tx.salesOrder.update({ where: { id: so.id }, data: { status: DocumentStatus.SHIPPED } });
        const cogsJournal = await createJournal(tx, {
          description: `Cost of goods sold for ${so.soNumber}`,
          sourceType: 'SALES_ORDER',
          sourceId: so.id,
          lines: [
            { accountCode: ACCOUNT_CODES.COGS, debit: cogs },
            { accountCode: ACCOUNT_CODES.INVENTORY, credit: cogs },
          ],
        });
        steps.push({
          step: 'FULFILL_SALES_ORDER',
          status: 'COMPLETED',
          entityType: 'SalesOrder',
          entityId: so.id,
          details: { status: DocumentStatus.SHIPPED, costOfGoodsSold: cogs, journalNumber: cogsJournal.journalNumber },
        });

        currentStep = 'CREATE_SALE_INVOICE';
        const duplicateInvoice = await tx.invoice.findFirst({
          where: { type: 'SALE', referenceId: so.id },
          select: { id: true, invoiceNumber: true },
        });
        if (duplicateInvoice) {
          throw unprocessable('A sales invoice already exists for this order', {
            invoiceId: duplicateInvoice.id,
            invoiceNumber: duplicateInvoice.invoiceNumber,
          });
        }
        const invoice = await tx.invoice.create({
          data: {
            invoiceNumber: generateNumber('SINV'),
            type: 'SALE',
            referenceType: 'SALES_ORDER',
            referenceId: so.id,
            salesOrderId: so.id,
            customerName: input.customerName,
            status: DocumentStatus.POSTED,
            amount: new Prisma.Decimal(totals.amount.toFixed(2)),
            taxAmount: new Prisma.Decimal(totals.taxAmount.toFixed(2)),
            totalAmount: new Prisma.Decimal(totals.totalAmount.toFixed(2)),
            dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            postedAt: new Date(),
            items: {
              create: input.items.map((item) => {
                const amount = roundMoney(item.quantity * item.unitPrice);
                const tax = roundMoney((amount * (input.taxRate ?? 0)) / 100);
                return {
                  description: item.sku,
                  quantity: item.quantity,
                  unitPrice: new Prisma.Decimal(roundMoney(item.unitPrice).toFixed(2)),
                  taxRate: new Prisma.Decimal(String(input.taxRate ?? 0)),
                  amount: new Prisma.Decimal(roundMoney(amount + tax).toFixed(2)),
                };
              }),
            },
          },
        });
        const salesJournal = await createJournal(tx, {
          description: `Sales invoice ${invoice.invoiceNumber} for ${so.soNumber}`,
          sourceType: 'INVOICE',
          sourceId: invoice.id,
          lines: [
            { accountCode: ACCOUNT_CODES.AR, debit: totals.totalAmount },
            { accountCode: ACCOUNT_CODES.REVENUE, credit: totals.amount },
            ...(totals.taxAmount > 0 ? [{ accountCode: ACCOUNT_CODES.TAX, credit: totals.taxAmount }] : []),
          ],
        });
        steps.push({
          step: 'CREATE_SALE_INVOICE',
          status: 'COMPLETED',
          entityType: 'Invoice',
          entityId: invoice.id,
          details: { invoiceNumber: invoice.invoiceNumber, journalNumber: salesJournal.journalNumber },
        });

        currentStep = 'RECORD_PAYMENT';
        const payment = await tx.payment.create({
          data: {
            paymentNumber: generateNumber('PAY'),
            invoiceId: invoice.id,
            amount: new Prisma.Decimal(totals.totalAmount.toFixed(2)),
            method: 'BANK_TRANSFER',
            status: 'COMPLETED',
            paidAt: new Date(),
          },
        });
        const payJournal = await createJournal(tx, {
          description: `Payment ${payment.paymentNumber} for ${invoice.invoiceNumber}`,
          sourceType: 'PAYMENT',
          sourceId: payment.id,
          lines: [
            { accountCode: ACCOUNT_CODES.CASH, debit: totals.totalAmount },
            { accountCode: ACCOUNT_CODES.AR, credit: totals.totalAmount },
          ],
        });
        await tx.invoice.update({ where: { id: invoice.id }, data: { status: DocumentStatus.PAID } });
        await tx.salesOrder.update({ where: { id: so.id }, data: { status: DocumentStatus.PAID } });
        steps.push({
          step: 'RECORD_PAYMENT',
          status: 'COMPLETED',
          entityType: 'Payment',
          entityId: payment.id,
          details: { paymentNumber: payment.paymentNumber, journalNumber: payJournal.journalNumber },
        });

        currentStep = 'RECORD_WORKFLOW_EXECUTION';
        const result: WorkflowResult = {
          type: 'ORDER_TO_CASH',
          reference: so.soNumber,
          steps,
          totals,
        };
        const job = await tx.integrationJob.create({
          data: {
            type: 'WORKFLOW_O2C',
            idempotencyKey: `o2c:${generateNumber('RUN')}`,
            payload: asJson({ result: { ...result, steps: [...steps] }, input }),
            status: JobStatus.COMPLETED,
            attempts: 1,
            completedAt: new Date(),
          },
        });
        steps.push({
          step: 'RECORD_WORKFLOW_EXECUTION',
          status: 'COMPLETED',
          entityType: 'IntegrationJob',
          entityId: job.id,
          details: { type: job.type, idempotencyKey: job.idempotencyKey },
        });
        return result;
      },
      { maxWait: 10000, timeout: 30000 },
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown workflow failure';
    const wrapped =
      error instanceof WorkflowError
        ? error
        : new WorkflowError('Order-to-cash workflow failed', currentStep, detail);
    await recordFailedWorkflow('WORKFLOW_O2C', input, wrapped.step, detail);
    throw wrapped;
  }
}
