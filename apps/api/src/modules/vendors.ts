import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { conflict, notFound } from '../lib/errors';
import { sendCreated, sendSuccess, paginate } from '../lib/response';
import { writeAudit } from '../lib/audit';
import { asyncHandler, authenticate, requireModule, validate } from '../middleware';

export const vendorRouter = Router();

vendorRouter.use(authenticate, requireModule('vendor'));

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});

const createVendorSchema = z.object({
  code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(2).max(200),
  email: z.string().email().optional(),
  phone: z.string().trim().max(50).optional(),
  address: z.string().trim().max(500).optional(),
  taxId: z.string().trim().max(64).optional(),
  isActive: z.boolean().default(true),
});

const updateVendorSchema = createVendorSchema.partial();

const idSchema = z.object({ id: z.string().min(1) });

vendorRouter.get(
  '/',
  validate(listQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, search, isActive } = req.query as unknown as z.infer<typeof listQuerySchema>;
    const where = {
      ...(search
        ? { OR: [{ name: { contains: search, mode: 'insensitive' as const } }, { code: { contains: search, mode: 'insensitive' as const } }] }
        : {}),
      ...(isActive ? { isActive: isActive === 'true' } : {}),
    };
    const [total, vendors] = await Promise.all([
      prisma.vendor.count({ where }),
      prisma.vendor.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { _count: { select: { purchaseOrders: true, invoices: true } } },
      }),
    ]);
    sendSuccess(res, vendors, { ...paginate(page, limit, total, res.locals.requestId as string) });
  }),
);

vendorRouter.post(
  '/',
  validate(createVendorSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof createVendorSchema>;
    const existing = await prisma.vendor.findUnique({ where: { code: data.code } });
    if (existing) throw conflict(`Vendor code '${data.code}' already exists`);

    const vendor = await prisma.vendor.create({ data });
    await writeAudit({
      userId: req.user!.id,
      action: 'VENDOR_CREATED',
      entityType: 'Vendor',
      entityId: vendor.id,
      metadata: { code: vendor.code, name: vendor.name },
      req,
    });
    sendCreated(res, vendor, { requestId: res.locals.requestId as string });
  }),
);

vendorRouter.get(
  '/:id',
  validate(idSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const vendor = await prisma.vendor.findUnique({
      where: { id },
      include: { _count: { select: { purchaseOrders: true, invoices: true } } },
    });
    if (!vendor) throw notFound('Vendor');
    sendSuccess(res, vendor, { requestId: res.locals.requestId as string });
  }),
);

vendorRouter.patch(
  '/:id',
  validate(idSchema, 'params'),
  validate(updateVendorSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const data = req.body as z.infer<typeof updateVendorSchema>;
    const existing = await prisma.vendor.findUnique({ where: { id } });
    if (!existing) throw notFound('Vendor');
    if (data.code && data.code !== existing.code) {
      const duplicate = await prisma.vendor.findUnique({ where: { code: data.code } });
      if (duplicate) throw conflict(`Vendor code '${data.code}' already exists`);
    }
    const vendor = await prisma.vendor.update({ where: { id }, data });
    await writeAudit({
      userId: req.user!.id,
      action: 'VENDOR_UPDATED',
      entityType: 'Vendor',
      entityId: vendor.id,
      metadata: data,
      req,
    });
    sendSuccess(res, vendor, { requestId: res.locals.requestId as string });
  }),
);

vendorRouter.delete(
  '/:id',
  validate(idSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const existing = await prisma.vendor.findUnique({ where: { id } });
    if (!existing) throw notFound('Vendor');
    const vendor = await prisma.vendor.update({ where: { id }, data: { isActive: false } });
    await writeAudit({
      userId: req.user!.id,
      action: 'VENDOR_DEACTIVATED',
      entityType: 'Vendor',
      entityId: vendor.id,
      metadata: { code: vendor.code },
      req,
    });
    sendSuccess(res, vendor, { requestId: res.locals.requestId as string });
  }),
);
