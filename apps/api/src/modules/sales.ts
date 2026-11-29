import { Router } from 'express';
import { DocumentStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { notFound, unprocessable } from '../lib/errors';
import { sendCreated, sendSuccess, paginate } from '../lib/response';
import { writeAudit } from '../lib/audit';
import {
  ACCOUNT_CODES,
  applyStockMovement,
  createJournal,
  generateNumber,
  resolveWarehouse,
  roundMoney,
  toNumber,
} from '../lib/workflow';
import { asyncHandler, authenticate, requireModule, validate } from '../middleware';

export const salesRouter = Router();

salesRouter.use(authenticate, requireModule('sales'));

const soInclude = {
  warehouse: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, name: true, email: true } },
  items: true,
  invoices: { select: { id: true, invoiceNumber: true, status: true, totalAmount: true } },
} satisfies Prisma.SalesOrderInclude;

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.nativeEnum(DocumentStatus).optional(),
  customerName: z.string().trim().optional(),
  search: z.string().trim().optional(),
});

const itemSchema = z.object({
  sku: z.string().trim().min(1),
  description: z.string().trim().min(1).optional(),
  quantity: z.number().int().positive(),
  unitPrice: z.number().nonnegative(),
});

const createOrderSchema = z.object({
  customerName: z.string().trim().min(2),
  customerEmail: z.string().email().optional(),
  warehouseCode: z.string().trim().min(1),
  currency: z.string().trim().length(3).default('INR'),
  taxRate: z.number().min(0).max(100).default(0),
  items: z.array(itemSchema).min(1),
});

const idSchema = z.object({ id: z.string().min(1) });
const fulfillItemSchema = z.object({
  soItemId: z.string().min(1),
  quantity: z.number().int().positive().optional(),
});
const fulfillSchema = z.object({ items: z.array(fulfillItemSchema).optional() });

const serializeSo = (so: Prisma.SalesOrderGetPayload<{ include: typeof soInclude }>) => ({
  ...so,
  totalAmount: toNumber(so.totalAmount),
  items: so.items.map((item) => ({ ...item, unitPrice: toNumber(item.unitPrice) })),
  invoices: so.invoices.map((invoice) => ({ ...invoice, totalAmount: toNumber(invoice.totalAmount) })),
});

salesRouter.get(
  '/orders',
  validate(listQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, status, customerName, search } = req.query as unknown as z.infer<typeof listQuerySchema>;
    const where = {
      ...(status ? { status } : {}),
      ...(customerName ? { customerName: { contains: customerName, mode: 'insensitive' as const } } : {}),
      ...(search ? { soNumber: { contains: search, mode: 'insensitive' as const } } : {}),
    };
    const [total, orders] = await Promise.all([
      prisma.salesOrder.count({ where }),
      prisma.salesOrder.findMany({
        where,
        include: soInclude,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(res, orders.map(serializeSo), {
      ...paginate(page, limit, total, res.locals.requestId as string),
    });
  }),
);

salesRouter.post(
  '/orders',
  validate(createOrderSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createOrderSchema>;
    const warehouse = await resolveWarehouse(
      prisma,
      body.warehouseCode,
      req.user!.orgId,
      req.user!.warehouseId,
      req.user!.role,
    );
    const subtotal = roundMoney(body.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0));
    const taxAmount = roundMoney((subtotal * body.taxRate) / 100);
    const totalAmount = roundMoney(subtotal + taxAmount);

    const order = await prisma.salesOrder.create({
      data: {
        soNumber: generateNumber('SO'),
        customerName: body.customerName,
        customerEmail: body.customerEmail ?? null,
        warehouseId: warehouse.id,
        status: DocumentStatus.DRAFT,
        currency: body.currency,
        totalAmount: new Prisma.Decimal(totalAmount.toFixed(2)),
        createdById: req.user!.id,
        items: {
          create: body.items.map((item) => ({
            sku: item.sku,
            description: item.description ?? item.sku,
            quantity: item.quantity,
            unitPrice: new Prisma.Decimal(roundMoney(item.unitPrice).toFixed(2)),
          })),
        },
      },
      include: soInclude,
    });
    await writeAudit({
      userId: req.user!.id,
      action: 'SALES_ORDER_CREATED',
      entityType: 'SalesOrder',
      entityId: order.id,
      metadata: { soNumber: order.soNumber, customerName: body.customerName, totalAmount },
      req,
    });
    sendCreated(res, serializeSo(order), { requestId: res.locals.requestId as string });
  }),
);

salesRouter.get(
  '/orders/:id',
  validate(idSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const order = await prisma.salesOrder.findUnique({ where: { id }, include: soInclude });
    if (!order) throw notFound('Sales order');
    sendSuccess(res, serializeSo(order), { requestId: res.locals.requestId as string });
  }),
);

salesRouter.post(
  '/orders/:id/confirm',
  validate(idSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const order = await prisma.salesOrder.findUnique({ where: { id } });
    if (!order) throw notFound('Sales order');
    if (order.status !== DocumentStatus.DRAFT) {
      throw unprocessable(`Sales order is ${order.status} and cannot be confirmed`);
    }
    const updated = await prisma.salesOrder.update({
      where: { id },
      data: { status: DocumentStatus.CONFIRMED },
    });
    await writeAudit({
      userId: req.user!.id,
      action: 'SALES_ORDER_CONFIRMED',
      entityType: 'SalesOrder',
      entityId: id,
      metadata: { soNumber: order.soNumber },
      req,
    });
    sendSuccess(res, { id: updated.id, soNumber: updated.soNumber, status: updated.status }, {
      requestId: res.locals.requestId as string,
    });
  }),
);

salesRouter.post(
  '/orders/:id/fulfill',
  validate(idSchema, 'params'),
  validate(fulfillSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const body = req.body as z.infer<typeof fulfillSchema>;
    const order = await prisma.salesOrder.findUnique({ where: { id }, include: { items: true } });
    if (!order) throw notFound('Sales order');
    if (order.status !== DocumentStatus.CONFIRMED && order.status !== DocumentStatus.PARTIALLY_RECEIVED) {
      throw unprocessable(`Sales order must be confirmed before fulfillment (current status: ${order.status})`);
    }

    const requested = new Map<string, number>();
    for (const item of order.items) {
      const remaining = item.quantity - item.fulfilledQty;
      if (remaining <= 0) continue;
      const explicit = body.items?.find((line) => line.soItemId === item.id);
      const quantity = explicit?.quantity ?? remaining;
      if (quantity > remaining) {
        throw unprocessable(`Fulfillment quantity exceeds remaining quantity for SKU '${item.sku}'`, {
          remaining,
          requested: quantity,
        });
      }
      requested.set(item.id, quantity);
    }
    if (requested.size === 0) throw unprocessable('Sales order has already been fully fulfilled');

    const result = await prisma.$transaction(async (tx) => {
      let cogs = 0;
      let revenue = 0;
      for (const item of order.items) {
        const quantity = requested.get(item.id);
        if (!quantity) continue;
        const stock = await tx.inventoryItem.findUnique({ where: { sku: item.sku } });
        if (!stock || stock.quantity < quantity) {
          throw unprocessable(`Insufficient stock for SKU '${item.sku}'`, {
            available: stock?.quantity ?? 0,
            requested: quantity,
          });
        }
        const unitCost = toNumber(stock.averageCost);
        await applyStockMovement(tx, {
          sku: item.sku,
          name: stock.name,
          warehouseId: order.warehouseId,
          movementType: 'OUT',
          quantity: -quantity,
          unitCost,
          referenceType: 'SALES_ORDER',
          referenceId: order.id,
        });
        await tx.salesOrderItem.update({
          where: { id: item.id },
          data: { fulfilledQty: { increment: quantity } },
        });
        cogs = roundMoney(cogs + quantity * unitCost);
        revenue = roundMoney(revenue + quantity * toNumber(item.unitPrice));
      }

      const fullyFulfilled = order.items.every(
        (item) => item.fulfilledQty + (requested.get(item.id) ?? 0) >= item.quantity,
      );
      const updated = await tx.salesOrder.update({
        where: { id },
        data: { status: fullyFulfilled ? DocumentStatus.SHIPPED : DocumentStatus.CONFIRMED },
      });
      const cogsJournal = await createJournal(tx, {
        description: `Cost of goods sold for ${order.soNumber}`,
        sourceType: 'SALES_ORDER',
        sourceId: order.id,
        lines: [
          { accountCode: ACCOUNT_CODES.COGS, debit: cogs },
          { accountCode: ACCOUNT_CODES.INVENTORY, credit: cogs },
        ],
      });
      const revenueJournal = await createJournal(tx, {
        description: `Revenue recognition for ${order.soNumber}`,
        sourceType: 'SALES_ORDER',
        sourceId: order.id,
        lines: [
          { accountCode: ACCOUNT_CODES.AR, debit: revenue },
          { accountCode: ACCOUNT_CODES.REVENUE, credit: revenue },
        ],
      });
      return { order: updated, cogsJournal: cogsJournal.journalNumber, revenueJournal: revenueJournal.journalNumber, cogs, revenue };
    });

    await writeAudit({
      userId: req.user!.id,
      action: 'SALES_ORDER_FULFILLED',
      entityType: 'SalesOrder',
      entityId: id,
      metadata: { soNumber: order.soNumber, cogs: result.cogs, revenue: result.revenue },
      req,
    });
    sendSuccess(
      res,
      {
        id: result.order.id,
        soNumber: result.order.soNumber,
        status: result.order.status,
        costOfGoodsSold: result.cogs,
        revenue: result.revenue,
        journals: [result.cogsJournal, result.revenueJournal],
      },
      { requestId: res.locals.requestId as string },
    );
  }),
);
