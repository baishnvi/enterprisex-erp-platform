import { Router } from 'express';
import { ApprovalStatus, DocumentStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { conflict, notFound, unprocessable } from '../lib/errors';
import { sendCreated, sendSuccess, paginate } from '../lib/response';
import { writeAudit } from '../lib/audit';
import {
  ACCOUNT_CODES,
  applyStockMovement,
  assertApprovalLimit,
  computeTotals,
  createJournal,
  generateNumber,
  resolveAccountCode,
  resolveDepartment,
  resolveVendor,
  resolveWarehouse,
  roundMoney,
  toNumber,
} from '../lib/workflow';
import { asyncHandler, authenticate, requireModule, validate } from '../middleware';

export const procurementRouter = Router();

procurementRouter.use(authenticate, requireModule('procurement'));

const poInclude = {
  vendor: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  department: { select: { id: true, code: true, name: true } },
  items: true,
  approvals: { orderBy: { createdAt: 'desc' as const } },
  goodsReceipts: { select: { id: true, grNumber: true, status: true, receivedAt: true } },
} satisfies Prisma.PurchaseOrderInclude;

const listPoQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.nativeEnum(DocumentStatus).optional(),
  vendorId: z.string().optional(),
  search: z.string().trim().optional(),
});

const poItemSchema = z.object({
  sku: z.string().trim().min(1),
  description: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  unitPrice: z.number().nonnegative(),
  accountCode: z.string().trim().optional(),
});

const createPoSchema = z.object({
  vendorCode: z.string().trim().min(1),
  warehouseCode: z.string().trim().min(1),
  departmentCode: z.string().trim().optional(),
  currency: z.string().trim().length(3).default('INR'),
  taxRate: z.number().min(0).max(100).default(0),
  items: z.array(poItemSchema).min(1),
});

const idSchema = z.object({ id: z.string().min(1) });
const decisionSchema = z.object({ comment: z.string().trim().max(500).optional() });

const listGrQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  poId: z.string().optional(),
  status: z.nativeEnum(DocumentStatus).optional(),
});

const createGrSchema = z.object({
  grNumber: z.string().trim().min(1).max(64),
  poId: z.string().min(1),
  warehouseCode: z.string().trim().optional(),
  receivedAt: z.coerce.date().optional(),
  items: z.array(z.object({ poItemId: z.string().min(1), quantity: z.number().int().positive() })).min(1),
});

const serializePo = (po: Prisma.PurchaseOrderGetPayload<{ include: typeof poInclude }>) => ({
  ...po,
  totalAmount: toNumber(po.totalAmount),
  items: po.items.map((item) => ({ ...item, unitPrice: toNumber(item.unitPrice) })),
  approvals: po.approvals.map((approval) => ({
    ...approval,
    limitAmount: approval.limitAmount === null ? null : toNumber(approval.limitAmount),
  })),
});

// ---------------------------------------------------------------- Purchase orders

procurementRouter.get(
  '/purchase-orders',
  validate(listPoQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, status, vendorId, search } = req.query as unknown as z.infer<typeof listPoQuerySchema>;
    const where = {
      ...(status ? { status } : {}),
      ...(vendorId ? { vendorId } : {}),
      ...(search ? { poNumber: { contains: search, mode: 'insensitive' as const } } : {}),
    };
    const [total, orders] = await Promise.all([
      prisma.purchaseOrder.count({ where }),
      prisma.purchaseOrder.findMany({
        where,
        include: poInclude,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(res, orders.map(serializePo), {
      ...paginate(page, limit, total, res.locals.requestId as string),
    });
  }),
);

procurementRouter.post(
  '/purchase-orders',
  validate(createPoSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createPoSchema>;
    const vendor = await resolveVendor(prisma, body.vendorCode);
    const warehouse = await resolveWarehouse(
      prisma,
      body.warehouseCode,
      req.user!.orgId,
      req.user!.warehouseId,
      req.user!.role,
    );
    const department = await resolveDepartment(prisma, body.departmentCode, req.user!.orgId);
    const totals = computeTotals(body.items, body.taxRate);
    const itemsData: Prisma.PurchaseOrderItemCreateWithoutPoInput[] = [];
    for (const item of body.items) {
      itemsData.push({
        sku: item.sku,
        description: item.description,
        quantity: item.quantity,
        unitPrice: new Prisma.Decimal(roundMoney(item.unitPrice).toFixed(2)),
        accountId: item.accountCode ? (await resolveAccountCode(prisma, item.accountCode)).id : null,
      });
    }

    const po = await prisma.purchaseOrder.create({
      data: {
        poNumber: generateNumber('PO'),
        vendorId: vendor.id,
        warehouseId: warehouse.id,
        departmentId: department?.id ?? null,
        status: DocumentStatus.DRAFT,
        currency: body.currency,
        totalAmount: new Prisma.Decimal(totals.totalAmount.toFixed(2)),
        createdById: req.user!.id,
        items: { create: itemsData },
      },
      include: poInclude,
    });
    await writeAudit({
      userId: req.user!.id,
      action: 'PURCHASE_ORDER_CREATED',
      entityType: 'PurchaseOrder',
      entityId: po.id,
      metadata: { poNumber: po.poNumber, vendorCode: vendor.code, totalAmount: totals.totalAmount },
      req,
    });
    sendCreated(res, serializePo(po), { requestId: res.locals.requestId as string });
  }),
);

procurementRouter.get(
  '/purchase-orders/:id',
  validate(idSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const po = await prisma.purchaseOrder.findUnique({ where: { id }, include: poInclude });
    if (!po) throw notFound('Purchase order');
    sendSuccess(res, serializePo(po), { requestId: res.locals.requestId as string });
  }),
);

procurementRouter.post(
  '/purchase-orders/:id/submit',
  validate(idSchema, 'params'),
  validate(decisionSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const existing = await prisma.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
    if (!existing) throw notFound('Purchase order');
    if (existing.status !== DocumentStatus.DRAFT) {
      throw unprocessable(`Purchase order is ${existing.status} and cannot be submitted`);
    }
    const [po] = await prisma.$transaction([
      prisma.purchaseOrder.update({
        where: { id },
        data: { status: DocumentStatus.PENDING_APPROVAL },
      }),
      prisma.approval.create({
        data: {
          entityType: 'PURCHASE_ORDER',
          entityId: id,
          purchaseOrderId: id,
          approverId: req.user!.id,
          status: ApprovalStatus.PENDING,
          limitAmount: existing.totalAmount,
        },
      }),
    ]);
    await writeAudit({
      userId: req.user!.id,
      action: 'PURCHASE_ORDER_SUBMITTED',
      entityType: 'PurchaseOrder',
      entityId: po.id,
      metadata: { poNumber: po.poNumber },
      req,
    });
    sendSuccess(res, { id: po.id, poNumber: po.poNumber, status: po.status }, {
      requestId: res.locals.requestId as string,
    });
  }),
);

procurementRouter.post(
  '/purchase-orders/:id/approve',
  validate(idSchema, 'params'),
  validate(decisionSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const { comment } = req.body as z.infer<typeof decisionSchema>;
    const po = await prisma.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
    if (!po) throw notFound('Purchase order');
    if (po.status !== DocumentStatus.PENDING_APPROVAL) {
      throw unprocessable(`Purchase order must be pending approval (current status: ${po.status})`);
    }
    const amount = toNumber(po.totalAmount);
    assertApprovalLimit(req.user!.role, amount);

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.purchaseOrder.update({
        where: { id },
        data: {
          status: DocumentStatus.APPROVED,
          approvedById: req.user!.id,
          approvedAt: new Date(),
        },
      });
      await tx.approval.create({
        data: {
          entityType: 'PURCHASE_ORDER',
          entityId: id,
          purchaseOrderId: id,
          approverId: req.user!.id,
          status: ApprovalStatus.APPROVED,
          limitAmount: po.totalAmount,
          comment: comment ?? 'Approved',
          decidedAt: new Date(),
        },
      });
      await tx.approval.updateMany({
        where: { entityType: 'PURCHASE_ORDER', entityId: id, status: ApprovalStatus.PENDING },
        data: { status: ApprovalStatus.APPROVED, decidedAt: new Date(), comment: comment ?? 'Approved' },
      });
      return result;
    });
    await writeAudit({
      userId: req.user!.id,
      action: 'PURCHASE_ORDER_APPROVED',
      entityType: 'PurchaseOrder',
      entityId: po.id,
      metadata: { poNumber: po.poNumber, amount, approverRole: req.user!.role },
      req,
    });
    sendSuccess(res, { id: updated.id, poNumber: updated.poNumber, status: updated.status }, {
      requestId: res.locals.requestId as string,
    });
  }),
);

// ---------------------------------------------------------------- Goods receipts

procurementRouter.get(
  '/goods-receipts',
  validate(listGrQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, poId, status } = req.query as unknown as z.infer<typeof listGrQuerySchema>;
    const where = { ...(poId ? { poId } : {}), ...(status ? { status } : {}) };
    const [total, receipts] = await Promise.all([
      prisma.goodsReceipt.count({ where }),
      prisma.goodsReceipt.findMany({
        where,
        include: {
          po: { select: { id: true, poNumber: true, vendor: { select: { id: true, code: true, name: true } } } },
          warehouse: { select: { id: true, code: true, name: true } },
          items: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(
      res,
      receipts.map((gr) => ({
        ...gr,
        items: gr.items.map((item) => ({ ...item, unitCost: toNumber(item.unitCost) })),
      })),
      { ...paginate(page, limit, total, res.locals.requestId as string) },
    );
  }),
);

procurementRouter.post(
  '/goods-receipts',
  validate(createGrSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createGrSchema>;
    if (await prisma.goodsReceipt.findUnique({ where: { grNumber: body.grNumber } })) {
      throw conflict(`Goods receipt '${body.grNumber}' already exists`);
    }
    const po = await prisma.purchaseOrder.findUnique({
      where: { id: body.poId },
      include: { items: true },
    });
    if (!po) throw notFound('Purchase order');
    if (po.status !== DocumentStatus.APPROVED && po.status !== DocumentStatus.PARTIALLY_RECEIVED) {
      throw unprocessable(`Only approved purchase orders can be received (current status: ${po.status})`);
    }
    const warehouseId = body.warehouseCode
      ? (
          await resolveWarehouse(
            prisma,
            body.warehouseCode,
            req.user!.orgId,
            req.user!.warehouseId,
            req.user!.role,
          )
        ).id
      : po.warehouseId;

    const receipt = await prisma.$transaction(async (tx) => {
      // Re-check inside the transaction: grNumber is the idempotency key.
      if (await tx.goodsReceipt.findUnique({ where: { grNumber: body.grNumber } })) {
        throw conflict(`Goods receipt '${body.grNumber}' already exists`);
      }
      const itemMap = new Map(po.items.map((item) => [item.id, item]));
      const aggregated = new Map<string, number>();
      for (const line of body.items) {
        aggregated.set(line.poItemId, (aggregated.get(line.poItemId) ?? 0) + line.quantity);
      }
      const poItemUpdates = new Map<string, number>();
      let receivedValue = 0;

      const gr = await tx.goodsReceipt.create({
        data: {
          grNumber: body.grNumber,
          poId: po.id,
          warehouseId,
          status: DocumentStatus.RECEIVED,
          receivedById: req.user!.id,
          ...(body.receivedAt ? { receivedAt: body.receivedAt } : {}),
        },
      });

      for (const [poItemId, quantity] of aggregated) {
        const poItem = itemMap.get(poItemId);
        if (!poItem) throw unprocessable(`Purchase order item '${poItemId}' does not belong to this order`);
        const totalReceived = toNumber(poItem.receivedQty) + quantity;
        if (totalReceived > poItem.quantity) {
          throw unprocessable(`Over-receipt for SKU '${poItem.sku}'`, {
            ordered: poItem.quantity,
            alreadyReceived: toNumber(poItem.receivedQty),
            requested: quantity,
          });
        }
        const unitCost = toNumber(poItem.unitPrice);
        await tx.goodsReceiptItem.create({
          data: { grId: gr.id, poItemId, quantity, unitCost: new Prisma.Decimal(unitCost.toFixed(2)) },
        });
        poItemUpdates.set(poItemId, totalReceived);
        await applyStockMovement(tx, {
          sku: poItem.sku,
          name: poItem.description,
          warehouseId,
          movementType: 'IN',
          quantity,
          unitCost,
          referenceType: 'GOODS_RECEIPT',
          referenceId: gr.id,
        });
        receivedValue = roundMoney(receivedValue + quantity * unitCost);
      }

      for (const [poItemId, receivedQty] of poItemUpdates) {
        await tx.purchaseOrderItem.update({ where: { id: poItemId }, data: { receivedQty } });
      }
      const fullyReceived = po.items.every((item) =>
        (poItemUpdates.get(item.id) ?? toNumber(item.receivedQty)) >= item.quantity,
      );
      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: fullyReceived ? DocumentStatus.RECEIVED : DocumentStatus.PARTIALLY_RECEIVED },
      });
      const journal = await createJournal(tx, {
        description: `Goods receipt ${gr.grNumber} for ${po.poNumber}`,
        sourceType: 'GOODS_RECEIPT',
        sourceId: gr.id,
        lines: [
          { accountCode: ACCOUNT_CODES.INVENTORY, debit: receivedValue },
          { accountCode: ACCOUNT_CODES.GRNI, credit: receivedValue },
        ],
      });
      return { gr, journalNumber: journal.journalNumber };
    });

    await writeAudit({
      userId: req.user!.id,
      action: 'GOODS_RECEIPT_CREATED',
      entityType: 'GoodsReceipt',
      entityId: receipt.gr.id,
      metadata: { grNumber: receipt.gr.grNumber, poId: po.id, journalNumber: receipt.journalNumber },
      req,
    });
    sendCreated(res, { ...receipt.gr, journalNumber: receipt.journalNumber }, {
      requestId: res.locals.requestId as string,
    });
  }),
);

procurementRouter.get(
  '/goods-receipts/:id',
  validate(idSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const gr = await prisma.goodsReceipt.findUnique({
      where: { id },
      include: {
        po: { select: { id: true, poNumber: true, status: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        items: { include: { poItem: true } },
      },
    });
    if (!gr) throw notFound('Goods receipt');
    sendSuccess(
      res,
      {
        ...gr,
        items: gr.items.map((item) => ({
          ...item,
          unitCost: toNumber(item.unitCost),
          poItem: { ...item.poItem, unitPrice: toNumber(item.poItem.unitPrice) },
        })),
      },
      { requestId: res.locals.requestId as string },
    );
  }),
);
