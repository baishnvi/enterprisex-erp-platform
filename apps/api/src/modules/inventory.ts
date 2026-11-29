import { Router } from 'express';
import { MovementType, Prisma } from '@prisma/client';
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

export const inventoryRouter = Router();

inventoryRouter.use(authenticate, requireModule('inventory'));

const listItemsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  warehouseId: z.string().optional(),
  lowStockOnly: z.enum(['true', 'false']).optional(),
});

const listLedgerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sku: z.string().trim().optional(),
  warehouseId: z.string().optional(),
  movementType: z.nativeEnum(MovementType).optional(),
});

const adjustmentSchema = z.object({
  sku: z.string().trim().min(1),
  warehouseCode: z.string().trim().optional(),
  /** Signed quantity: positive increases stock, negative decreases it. */
  quantity: z.number().int().refine((value) => value !== 0, 'Quantity must not be zero'),
  unitCost: z.number().nonnegative().default(0),
  reason: z.string().trim().min(2).max(500),
});

inventoryRouter.get(
  '/items',
  validate(listItemsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, search, warehouseId, lowStockOnly } = req.query as unknown as z.infer<
      typeof listItemsQuerySchema
    >;
    const where = {
      ...(search ? { OR: [{ sku: { contains: search, mode: 'insensitive' as const } }, { name: { contains: search, mode: 'insensitive' as const } }] } : {}),
      ...(warehouseId ? { warehouseId } : {}),
      ...(lowStockOnly === 'true' ? { quantity: { lte: 10 } } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.inventoryItem.count({ where }),
      prisma.inventoryItem.findMany({
        where,
        include: { warehouse: { select: { id: true, code: true, name: true } } },
        orderBy: { sku: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(
      res,
      items.map((item) => ({ ...item, averageCost: toNumber(item.averageCost), stockValue: roundMoney(item.quantity * toNumber(item.averageCost)) })),
      { ...paginate(page, limit, total, res.locals.requestId as string) },
    );
  }),
);

inventoryRouter.get(
  '/ledger',
  validate(listLedgerQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, sku, warehouseId, movementType } = req.query as unknown as z.infer<
      typeof listLedgerQuerySchema
    >;
    const where = {
      ...(sku ? { sku } : {}),
      ...(warehouseId ? { warehouseId } : {}),
      ...(movementType ? { movementType } : {}),
    };
    const [total, ledger] = await Promise.all([
      prisma.stockLedger.count({ where }),
      prisma.stockLedger.findMany({
        where,
        include: { warehouse: { select: { id: true, code: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(
      res,
      ledger.map((row) => ({
        ...row,
        unitCost: toNumber(row.unitCost),
        balanceValue: toNumber(row.balanceValue),
      })),
      { ...paginate(page, limit, total, res.locals.requestId as string) },
    );
  }),
);

inventoryRouter.post(
  '/adjustments',
  validate(adjustmentSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof adjustmentSchema>;
    const warehouse = await resolveWarehouse(
      prisma,
      body.warehouseCode ?? req.user!.warehouseId,
      req.user!.orgId,
      req.user!.warehouseId,
      req.user!.role,
    );
    const referenceId = generateNumber('ADJ');

    const adjustment = await prisma.$transaction(async (tx) => {
      const current = await tx.inventoryItem.findUnique({ where: { sku: body.sku } });
      if (!current) {
        throw notFound(`Inventory item '${body.sku}'`);
      }
      if (current.warehouseId !== warehouse.id) {
        throw unprocessable(`SKU '${body.sku}' is registered in another warehouse`);
      }
      const stock = await applyStockMovement(tx, {
        sku: body.sku,
        name: current.name,
        warehouseId: warehouse.id,
        movementType: MovementType.ADJUSTMENT,
        quantity: body.quantity,
        unitCost: body.unitCost > 0 ? body.unitCost : toNumber(current.averageCost),
        referenceType: 'ADJUSTMENT',
        referenceId,
      });
      const value = roundMoney(Math.abs(body.quantity) * (body.unitCost > 0 ? body.unitCost : toNumber(current.averageCost)));
      if (value > 0) {
        await createJournal(tx, {
          description: `Inventory adjustment ${referenceId} for ${body.sku}: ${body.reason}`,
          sourceType: 'ADJUSTMENT',
          sourceId: referenceId,
          lines:
            body.quantity > 0
              ? [
                  { accountCode: ACCOUNT_CODES.INVENTORY, debit: value },
                  { accountCode: ACCOUNT_CODES.EXPENSE, credit: value },
                ]
              : [
                  { accountCode: ACCOUNT_CODES.EXPENSE, debit: value },
                  { accountCode: ACCOUNT_CODES.INVENTORY, credit: value },
                ],
        });
      }
      return { stock, current };
    });

    await writeAudit({
      userId: req.user!.id,
      action: 'INVENTORY_ADJUSTED',
      entityType: 'InventoryItem',
      entityId: adjustment.stock.inventory.id,
      metadata: { sku: body.sku, quantity: body.quantity, reason: body.reason, referenceId },
      req,
    });
    sendCreated(
      res,
      {
        referenceId,
        sku: body.sku,
        quantity: body.quantity,
        balanceQty: adjustment.stock.balanceQty,
        averageCost: adjustment.stock.averageCost,
        ledger: {
          id: adjustment.stock.ledger.id,
          movementType: adjustment.stock.ledger.movementType,
          balanceValue: toNumber(adjustment.stock.ledger.balanceValue),
        },
      },
      { requestId: res.locals.requestId as string },
    );
  }),
);
