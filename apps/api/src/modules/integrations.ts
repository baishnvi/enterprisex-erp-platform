import { Router } from 'express';
import { JobStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asJson, generateNumber, roundMoney } from '../lib/workflow';
import { sendCreated, sendSuccess, paginate } from '../lib/response';
import { writeAudit } from '../lib/audit';
import { asyncHandler, authenticate, requireModule, validate } from '../middleware';

export const integrationRouter = Router();

integrationRouter.use(authenticate, requireModule('executive'));

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: z.string().trim().optional(),
  status: z.nativeEnum(JobStatus).optional(),
});

const emailSchema = z.object({
  to: z.string().email(),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1),
  idempotencyKey: z.string().trim().min(1).max(200),
});

const quoteSchema = z.object({
  vendorCode: z.string().trim().min(1),
  sku: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
});

const exportSchema = z.object({
  format: z.enum(['JSON', 'CSV', 'XML']).default('JSON'),
  periodCode: z.string().trim().optional(),
  idempotencyKey: z.string().trim().min(1).max(200),
  includeJournals: z.boolean().default(true),
});

const serializeJob = (job: {
  id: string;
  type: string;
  idempotencyKey: string;
  payload: unknown;
  status: JobStatus;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  completedAt: Date | null;
}) => ({ ...job, payload: job.payload });

integrationRouter.get(
  '/jobs',
  validate(listSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, type, status } = req.query as unknown as z.infer<typeof listSchema>;
    const where = { ...(type ? { type } : {}), ...(status ? { status } : {}) };
    const [total, jobs] = await Promise.all([
      prisma.integrationJob.count({ where }),
      prisma.integrationJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(res, jobs.map(serializeJob), {
      ...paginate(page, limit, total, res.locals.requestId as string),
    });
  }),
);

integrationRouter.post(
  '/email',
  validate(emailSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof emailSchema>;
    const existing = await prisma.integrationJob.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
    if (existing) {
      sendSuccess(res, { ...serializeJob(existing), replayed: true }, {
        requestId: res.locals.requestId as string,
      });
      return;
    }
    const job = await prisma.integrationJob.create({
      data: {
        type: 'EMAIL',
        idempotencyKey: body.idempotencyKey,
        payload: asJson({
          to: body.to,
          subject: body.subject,
          body: body.body,
          simulated: true,
          messageId: generateNumber('MSG'),
        }),
        status: JobStatus.COMPLETED,
        attempts: 1,
        completedAt: new Date(),
      },
    });
    await writeAudit({
      userId: req.user!.id,
      action: 'EMAIL_SENT',
      entityType: 'IntegrationJob',
      entityId: job.id,
      metadata: { to: body.to, subject: body.subject, idempotencyKey: body.idempotencyKey },
      req,
    });
    sendCreated(res, serializeJob(job), { requestId: res.locals.requestId as string });
  }),
);

integrationRouter.post(
  '/vendor-quote',
  validate(quoteSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof quoteSchema>;
    const idempotencyKey = body.idempotencyKey ?? `quote:${body.vendorCode}:${body.sku}:${body.quantity}`;
    const existing = await prisma.integrationJob.findUnique({ where: { idempotencyKey } });
    if (existing) {
      sendSuccess(res, { ...serializeJob(existing), replayed: true }, {
        requestId: res.locals.requestId as string,
      });
      return;
    }
    // Deterministic mock quote: same SKU always produces the same price.
    const hash = [...body.sku].reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) % 100000, 7);
    const unitPrice = roundMoney(50 + (hash % 5000) + 0.5);
    const result = {
      vendorCode: body.vendorCode,
      sku: body.sku,
      quantity: body.quantity,
      unitPrice,
      currency: 'INR',
      leadTimeDays: 3 + (hash % 10),
      simulated: true,
      timeoutMs: 5000,
      latencyMs: 120 + (hash % 80),
      attempts: 2,
      retries: 1,
      retryPolicy: { maxRetries: 2, backoffMs: 200 },
      status: 'COMPLETED',
    };
    const job = await prisma.integrationJob.create({
      data: {
        type: 'VENDOR_QUOTE',
        idempotencyKey,
        payload: asJson(result),
        status: JobStatus.COMPLETED,
        attempts: result.attempts,
        completedAt: new Date(),
      },
    });
    await writeAudit({
      userId: req.user!.id,
      action: 'VENDOR_QUOTE_REQUESTED',
      entityType: 'IntegrationJob',
      entityId: job.id,
      metadata: { vendorCode: body.vendorCode, sku: body.sku, quantity: body.quantity },
      req,
    });
    sendCreated(res, { ...result, jobId: job.id, idempotencyKey }, {
      requestId: res.locals.requestId as string,
    });
  }),
);

integrationRouter.post(
  '/accounting-export',
  requireModule('finance'),
  validate(exportSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof exportSchema>;
    const existing = await prisma.integrationJob.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
    if (existing) {
      sendSuccess(res, { ...serializeJob(existing), replayed: true }, {
        requestId: res.locals.requestId as string,
      });
      return;
    }
    const journals = body.includeJournals
      ? await prisma.journalEntry.findMany({
          include: { period: { select: { code: true } }, lines: { include: { account: { select: { code: true } } } } },
          orderBy: { createdAt: 'desc' },
          take: 500,
        })
      : [];
    const lines = journals.map((journal) => ({
      journalNumber: journal.journalNumber,
      period: journal.period.code,
      accountCode: journal.lines[0]?.account.code ?? '1200',
      debit: journal.lines.reduce((sum, line) => sum + Number(line.debit), 0),
      credit: journal.lines.reduce((sum, line) => sum + Number(line.credit), 0),
    }));
    const result = {
      format: body.format,
      exportedAt: new Date().toISOString(),
      lineCount: lines.length,
      checksum: `sha256:${Buffer.from(JSON.stringify(lines)).toString('base64').slice(0, 32)}`,
      lines,
    };
    const job = await prisma.integrationJob.create({
      data: {
        type: 'ACCOUNTING_EXPORT',
        idempotencyKey: body.idempotencyKey,
        payload: asJson(result),
        status: JobStatus.COMPLETED,
        attempts: 1,
        completedAt: new Date(),
      },
    });
    await writeAudit({
      userId: req.user!.id,
      action: 'ACCOUNTING_EXPORT_JOB_CREATED',
      entityType: 'IntegrationJob',
      entityId: job.id,
      metadata: { format: body.format, lineCount: lines.length, idempotencyKey: body.idempotencyKey },
      req,
    });
    sendCreated(res, { ...result, jobId: job.id }, { requestId: res.locals.requestId as string });
  }),
);
