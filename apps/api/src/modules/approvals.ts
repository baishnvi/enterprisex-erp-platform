import { Router } from 'express';
import { ApprovalStatus, DocumentStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { notFound, unprocessable } from '../lib/errors';
import { sendSuccess, paginate } from '../lib/response';
import { writeAudit } from '../lib/audit';
import { assertApprovalLimit, toNumber } from '../lib/workflow';
import { asyncHandler, authenticate, requireModule, validate } from '../middleware';

export const approvalRouter = Router();

approvalRouter.use(authenticate, requireModule('procurement'));

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.nativeEnum(ApprovalStatus).optional(),
  entityType: z.string().trim().optional(),
  entityId: z.string().trim().optional(),
});

const decideSchema = z.object({
  decision: z.nativeEnum(ApprovalStatus).refine(
    (status) => status === ApprovalStatus.APPROVED || status === ApprovalStatus.REJECTED,
    'Decision must be APPROVED or REJECTED',
  ),
  comment: z.string().trim().max(500).optional(),
});

const idSchema = z.object({ id: z.string().min(1) });

approvalRouter.get(
  '/',
  validate(listSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, status, entityType, entityId } = req.query as unknown as z.infer<typeof listSchema>;
    const where = {
      ...(status ? { status } : {}),
      ...(entityType ? { entityType } : {}),
      ...(entityId ? { entityId } : {}),
    };
    const [total, approvals] = await Promise.all([
      prisma.approval.count({ where }),
      prisma.approval.findMany({
        where,
        include: {
          approver: { select: { id: true, name: true, email: true, role: true } },
          purchaseOrder: { select: { id: true, poNumber: true, status: true, totalAmount: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(
      res,
      approvals.map((approval) => ({
        ...approval,
        limitAmount: approval.limitAmount === null ? null : toNumber(approval.limitAmount),
        purchaseOrder: approval.purchaseOrder
          ? { ...approval.purchaseOrder, totalAmount: toNumber(approval.purchaseOrder.totalAmount) }
          : null,
      })),
      { ...paginate(page, limit, total, res.locals.requestId as string) },
    );
  }),
);

approvalRouter.post(
  '/:id/decide',
  validate(idSchema, 'params'),
  validate(decideSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const { decision, comment } = req.body as z.infer<typeof decideSchema>;
    const approval = await prisma.approval.findUnique({
      where: { id },
      include: { purchaseOrder: true },
    });
    if (!approval) throw notFound('Approval');
    if (approval.status !== ApprovalStatus.PENDING) {
      throw unprocessable(`Approval has already been ${approval.status.toLowerCase()}`);
    }

    const amount = approval.limitAmount !== null
      ? toNumber(approval.limitAmount)
      : approval.purchaseOrder
        ? toNumber(approval.purchaseOrder.totalAmount)
        : 0;
    if (decision === ApprovalStatus.APPROVED) assertApprovalLimit(req.user!.role, amount);

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.approval.update({
        where: { id },
        data: { status: decision, comment: comment ?? null, decidedAt: new Date() },
      });
      if (approval.entityType === 'PURCHASE_ORDER' && approval.entityId) {
        await tx.purchaseOrder.update({
          where: { id: approval.entityId },
          data:
            decision === ApprovalStatus.APPROVED
              ? {
                  status: DocumentStatus.APPROVED,
                  approvedById: req.user!.id,
                  approvedAt: new Date(),
                }
              : { status: DocumentStatus.CANCELLED },
        });
      }
      return result;
    });

    await writeAudit({
      userId: req.user!.id,
      action: decision === ApprovalStatus.APPROVED ? 'APPROVAL_APPROVED' : 'APPROVAL_REJECTED',
      entityType: 'Approval',
      entityId: id,
      metadata: { entityType: approval.entityType, entityId: approval.entityId, amount, comment: comment ?? null },
      req,
    });
    sendSuccess(res, {
      ...updated,
      limitAmount: updated.limitAmount === null ? null : toNumber(updated.limitAmount),
    }, { requestId: res.locals.requestId as string });
  }),
);
