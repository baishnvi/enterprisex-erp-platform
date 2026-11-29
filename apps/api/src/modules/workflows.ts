import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { notFound, unprocessable } from '../lib/errors';
import { sendCreated, sendSuccess, paginate } from '../lib/response';
import { writeAudit } from '../lib/audit';
import {
  runOrderToCash,
  runPurchaseToPay,
  WorkflowError,
  type OrderToCashInput,
  type PurchaseToPayInput,
} from '../lib/workflow';
import { asyncHandler, authenticate, requireModule, validate } from '../middleware';

export const workflowRouter = Router();

workflowRouter.use(authenticate, requireModule('executive'));

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: z.enum(['WORKFLOW_P2P', 'WORKFLOW_O2C']).optional(),
});

const idSchema = z.object({ id: z.string().min(1) });

const p2pSchema = z.object({
  vendorCode: z.string().trim().min(1),
  warehouseCode: z.string().trim().min(1),
  departmentCode: z.string().trim().optional(),
  items: z
    .array(
      z.object({
        sku: z.string().trim().min(1),
        description: z.string().trim().min(1),
        quantity: z.number().int().positive(),
        unitPrice: z.number().nonnegative(),
      }),
    )
    .min(1),
  taxRate: z.number().min(0).max(100).default(0),
});

const o2cSchema = z.object({
  customerName: z.string().trim().min(2),
  warehouseCode: z.string().trim().min(1),
  items: z
    .array(
      z.object({
        sku: z.string().trim().min(1),
        quantity: z.number().int().positive(),
        unitPrice: z.number().nonnegative(),
      }),
    )
    .min(1),
  taxRate: z.number().min(0).max(100).default(0),
});

const workflowWhere = { type: { startsWith: 'WORKFLOW_' } };

workflowRouter.get(
  '/',
  validate(listSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, type } = req.query as unknown as z.infer<typeof listSchema>;
    const where = type ? { type } : workflowWhere;
    const [total, executions] = await Promise.all([
      prisma.integrationJob.count({ where }),
      prisma.integrationJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(res, executions.map((job) => ({
      ...job,
      workflow: job.type === 'WORKFLOW_P2P' ? 'purchase-to-pay' : 'order-to-cash',
    })), { ...paginate(page, limit, total, res.locals.requestId as string) });
  }),
);

workflowRouter.get(
  '/:id',
  validate(idSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const execution = await prisma.integrationJob.findFirst({ where: { id, ...workflowWhere } });
    if (!execution) throw notFound('Workflow execution');
    sendSuccess(res, {
      ...execution,
      workflow: execution.type === 'WORKFLOW_P2P' ? 'purchase-to-pay' : 'order-to-cash',
    }, { requestId: res.locals.requestId as string });
  }),
);

workflowRouter.post(
  '/purchase-to-pay',
  requireModule('procurement'),
  validate(p2pSchema),
  asyncHandler(async (req, res) => {
    const input = req.body as z.infer<typeof p2pSchema> as PurchaseToPayInput;
    try {
      const result = await runPurchaseToPay(input, {
        id: req.user!.id,
        role: req.user!.role,
        orgId: req.user!.orgId,
        warehouseId: req.user!.warehouseId,
      });
      await writeAudit({
        userId: req.user!.id,
        action: 'WORKFLOW_P2P_COMPLETED',
        entityType: 'WorkflowExecution',
        entityId: result.reference,
        metadata: { reference: result.reference, steps: result.steps.map((step) => step.step) },
        req,
      });
      sendCreated(res, result, { requestId: res.locals.requestId as string });
    } catch (error) {
      if (error instanceof WorkflowError) {
        await writeAudit({
          userId: req.user!.id,
          action: 'WORKFLOW_P2P_FAILED',
          entityType: 'WorkflowExecution',
          entityId: null,
          metadata: { step: error.step },
          req,
        });
        throw unprocessable(error.message, { step: error.step });
      }
      throw error;
    }
  }),
);

workflowRouter.post(
  '/order-to-cash',
  requireModule('sales'),
  validate(o2cSchema),
  asyncHandler(async (req, res) => {
    const input = req.body as z.infer<typeof o2cSchema> as OrderToCashInput;
    try {
      const result = await runOrderToCash(input, {
        id: req.user!.id,
        role: req.user!.role,
        orgId: req.user!.orgId,
        warehouseId: req.user!.warehouseId,
      });
      await writeAudit({
        userId: req.user!.id,
        action: 'WORKFLOW_O2C_COMPLETED',
        entityType: 'WorkflowExecution',
        entityId: result.reference,
        metadata: { reference: result.reference, steps: result.steps.map((step) => step.step) },
        req,
      });
      sendCreated(res, result, { requestId: res.locals.requestId as string });
    } catch (error) {
      if (error instanceof WorkflowError) {
        await writeAudit({
          userId: req.user!.id,
          action: 'WORKFLOW_O2C_FAILED',
          entityType: 'WorkflowExecution',
          entityId: null,
          metadata: { step: error.step },
          req,
        });
        throw unprocessable(error.message, { step: error.step });
      }
      throw error;
    }
  }),
);
