import { Router } from 'express';
import { AccountType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { conflict, notFound, unprocessable } from '../lib/errors';
import { sendCreated, sendSuccess, paginate } from '../lib/response';
import { writeAudit } from '../lib/audit';
import { asyncHandler, authenticate, requireModule, validate } from '../middleware';

export const accountRouter = Router();

accountRouter.use(authenticate, requireModule('finance'));

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: z.nativeEnum(AccountType).optional(),
  search: z.string().trim().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});

const createAccountSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(2).max(200),
  type: z.nativeEnum(AccountType),
  parentId: z.string().min(1).optional(),
  isActive: z.boolean().default(true),
});

const updateAccountSchema = createAccountSchema.partial();
const idSchema = z.object({ id: z.string().min(1) });

accountRouter.get(
  '/',
  validate(listQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, type, search, isActive } = req.query as unknown as z.infer<typeof listQuerySchema>;
    const where = {
      ...(type ? { type } : {}),
      ...(isActive ? { isActive: isActive === 'true' } : {}),
      ...(search
        ? { OR: [{ name: { contains: search, mode: 'insensitive' as const } }, { code: { contains: search, mode: 'insensitive' as const } }] }
        : {}),
    };
    const [total, accounts] = await Promise.all([
      prisma.account.count({ where }),
      prisma.account.findMany({
        where,
        orderBy: { code: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(res, accounts, { ...paginate(page, limit, total, res.locals.requestId as string) });
  }),
);

accountRouter.post(
  '/',
  validate(createAccountSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof createAccountSchema>;
    if (await prisma.account.findUnique({ where: { code: data.code } })) {
      throw conflict(`Account code '${data.code}' already exists`);
    }
    if (data.parentId && !(await prisma.account.findUnique({ where: { id: data.parentId } }))) {
      throw notFound('Parent account');
    }
    const account = await prisma.account.create({ data });
    await writeAudit({
      userId: req.user!.id,
      action: 'ACCOUNT_CREATED',
      entityType: 'Account',
      entityId: account.id,
      metadata: { code: account.code, type: account.type },
      req,
    });
    sendCreated(res, account, { requestId: res.locals.requestId as string });
  }),
);

accountRouter.get(
  '/:id',
  validate(idSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const account = await prisma.account.findUnique({ where: { id } });
    if (!account) throw notFound('Account');
    sendSuccess(res, account, { requestId: res.locals.requestId as string });
  }),
);

accountRouter.patch(
  '/:id',
  validate(idSchema, 'params'),
  validate(updateAccountSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const data = req.body as z.infer<typeof updateAccountSchema>;
    const existing = await prisma.account.findUnique({ where: { id } });
    if (!existing) throw notFound('Account');
    if (data.parentId === id) throw unprocessable('An account cannot be its own parent');
    if (data.code && data.code !== existing.code && (await prisma.account.findUnique({ where: { code: data.code } }))) {
      throw conflict(`Account code '${data.code}' already exists`);
    }
    if (data.parentId && !(await prisma.account.findUnique({ where: { id: data.parentId } }))) {
      throw notFound('Parent account');
    }
    const account = await prisma.account.update({ where: { id }, data });
    await writeAudit({
      userId: req.user!.id,
      action: 'ACCOUNT_UPDATED',
      entityType: 'Account',
      entityId: account.id,
      metadata: data,
      req,
    });
    sendSuccess(res, account, { requestId: res.locals.requestId as string });
  }),
);
