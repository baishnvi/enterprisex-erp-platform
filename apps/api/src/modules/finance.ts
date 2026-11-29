import { Router } from 'express';
import { DocumentStatus, InvoiceType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { conflict, notFound, unprocessable } from '../lib/errors';
import { sendCreated, sendSuccess, paginate } from '../lib/response';
import { writeAudit } from '../lib/audit';
import {
  ACCOUNT_CODES,
  asJson,
  createJournal,
  generateNumber,
  resolveVendor,
  roundMoney,
  toNumber,
} from '../lib/workflow';
import { asyncHandler, authenticate, requireModule, validate } from '../middleware';

export const financeRouter = Router();

financeRouter.use(authenticate, requireModule('finance'));

const invoiceInclude = {
  vendor: { select: { id: true, code: true, name: true } },
  salesOrder: { select: { id: true, soNumber: true } },
  items: true,
  payments: true,
} satisfies Prisma.InvoiceInclude;

const listInvoicesSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: z.nativeEnum(InvoiceType).optional(),
  status: z.nativeEnum(DocumentStatus).optional(),
  search: z.string().trim().optional(),
});

const invoiceItemSchema = z.object({
  description: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  unitPrice: z.number().nonnegative(),
  taxRate: z.number().min(0).max(100).default(0),
});

const createInvoiceSchema = z.object({
  type: z.nativeEnum(InvoiceType),
  invoiceNumber: z.string().trim().min(1).optional(),
  vendorCode: z.string().trim().optional(),
  customerName: z.string().trim().optional(),
  salesOrderId: z.string().optional(),
  referenceType: z.string().trim().optional(),
  referenceId: z.string().trim().optional(),
  dueDate: z.coerce.date().optional(),
  items: z.array(invoiceItemSchema).min(1),
});

const idSchema = z.object({ id: z.string().min(1) });
const listPaymentsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  invoiceId: z.string().optional(),
  status: z.enum(['PENDING', 'COMPLETED', 'FAILED']).optional(),
});

const createPaymentSchema = z.object({
  invoiceId: z.string().min(1),
  amount: z.number().positive(),
  method: z.string().trim().min(1).max(64).default('BANK_TRANSFER'),
  paymentNumber: z.string().trim().min(1).optional(),
});

const listJournalsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sourceType: z.string().trim().optional(),
  sourceId: z.string().trim().optional(),
  periodId: z.string().optional(),
});

const listPeriodsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['OPEN', 'CLOSED']).optional(),
});

const exportSchema = z.object({
  format: z.enum(['JSON', 'CSV', 'XML']).default('JSON'),
  periodId: z.string().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

const serializeInvoice = (invoice: Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>) => ({
  ...invoice,
  amount: toNumber(invoice.amount),
  taxAmount: toNumber(invoice.taxAmount),
  totalAmount: toNumber(invoice.totalAmount),
  items: invoice.items.map((item) => ({
    ...item,
    unitPrice: toNumber(item.unitPrice),
    taxRate: toNumber(item.taxRate),
    amount: toNumber(item.amount),
  })),
  payments: invoice.payments.map((payment) => ({ ...payment, amount: toNumber(payment.amount) })),
});

// ---------------------------------------------------------------- Invoices

financeRouter.get(
  '/invoices',
  validate(listInvoicesSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, type, status, search } = req.query as unknown as z.infer<typeof listInvoicesSchema>;
    const where = {
      ...(type ? { type } : {}),
      ...(status ? { status } : {}),
      ...(search ? { invoiceNumber: { contains: search, mode: 'insensitive' as const } } : {}),
    };
    const [total, invoices] = await Promise.all([
      prisma.invoice.count({ where }),
      prisma.invoice.findMany({
        where,
        include: invoiceInclude,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(res, invoices.map(serializeInvoice), {
      ...paginate(page, limit, total, res.locals.requestId as string),
    });
  }),
);

financeRouter.post(
  '/invoices',
  validate(createInvoiceSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createInvoiceSchema>;
    if (body.type === InvoiceType.PURCHASE && !body.vendorCode) {
      throw unprocessable('A purchase invoice requires vendorCode');
    }
    if (body.type === InvoiceType.SALE && !body.customerName && !body.salesOrderId) {
      throw unprocessable('A sales invoice requires customerName or salesOrderId');
    }
    if (body.referenceId) {
      const duplicate = await prisma.invoice.findFirst({
        where: { type: body.type, referenceId: body.referenceId },
        select: { id: true, invoiceNumber: true },
      });
      if (duplicate) {
        throw unprocessable('An invoice already exists for this reference', duplicate);
      }
    }
    const vendor = body.vendorCode ? await resolveVendor(prisma, body.vendorCode) : null;
    const invoiceNumber = body.invoiceNumber ?? generateNumber(body.type === InvoiceType.PURCHASE ? 'PINV' : 'SINV');
    if (await prisma.invoice.findUnique({ where: { invoiceNumber } })) {
      throw conflict(`Invoice number '${invoiceNumber}' already exists`);
    }
    const amount = roundMoney(body.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0));
    const taxAmount = roundMoney(
      body.items.reduce(
        (sum, item) => sum + item.quantity * item.unitPrice * (item.taxRate / 100),
        0,
      ),
    );
    const totalAmount = roundMoney(amount + taxAmount);

    const invoice = await prisma.invoice.create({
      data: {
        invoiceNumber,
        type: body.type,
        referenceType: body.referenceType ?? (body.referenceId ? 'MANUAL' : null),
        referenceId: body.referenceId ?? null,
        vendorId: vendor?.id ?? null,
        customerName: body.customerName ?? null,
        salesOrderId: body.salesOrderId ?? null,
        status: DocumentStatus.DRAFT,
        amount: new Prisma.Decimal(amount.toFixed(2)),
        taxAmount: new Prisma.Decimal(taxAmount.toFixed(2)),
        totalAmount: new Prisma.Decimal(totalAmount.toFixed(2)),
        dueDate: body.dueDate ?? null,
        items: {
          create: body.items.map((item) => {
            const lineAmount = roundMoney(item.quantity * item.unitPrice);
            const lineTax = roundMoney((lineAmount * item.taxRate) / 100);
            return {
              description: item.description,
              quantity: item.quantity,
              unitPrice: new Prisma.Decimal(roundMoney(item.unitPrice).toFixed(2)),
              taxRate: new Prisma.Decimal(String(item.taxRate)),
              amount: new Prisma.Decimal(roundMoney(lineAmount + lineTax).toFixed(2)),
            };
          }),
        },
      },
      include: invoiceInclude,
    });
    await writeAudit({
      userId: req.user!.id,
      action: 'INVOICE_CREATED',
      entityType: 'Invoice',
      entityId: invoice.id,
      metadata: { invoiceNumber, type: invoice.type, totalAmount },
      req,
    });
    sendCreated(res, serializeInvoice(invoice), { requestId: res.locals.requestId as string });
  }),
);

financeRouter.get(
  '/invoices/:id',
  validate(idSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const invoice = await prisma.invoice.findUnique({ where: { id }, include: invoiceInclude });
    if (!invoice) throw notFound('Invoice');
    sendSuccess(res, serializeInvoice(invoice), { requestId: res.locals.requestId as string });
  }),
);

financeRouter.post(
  '/invoices/:id/post',
  validate(idSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = req.params as z.infer<typeof idSchema>;
    const invoice = await prisma.invoice.findUnique({ where: { id } });
    if (!invoice) throw notFound('Invoice');
    if (invoice.status !== DocumentStatus.DRAFT) {
      throw unprocessable(`Invoice has already been posted or closed (status: ${invoice.status})`, {
        invoiceId: invoice.id,
        status: invoice.status,
      });
    }
    if (invoice.referenceId) {
      const duplicate = await prisma.invoice.findFirst({
        where: { type: invoice.type, referenceId: invoice.referenceId, id: { not: invoice.id } },
        select: { id: true, invoiceNumber: true },
      });
      if (duplicate) {
        throw unprocessable('A posted invoice already exists for this reference', duplicate);
      }
    }
    const amount = toNumber(invoice.amount);
    const taxAmount = toNumber(invoice.taxAmount);
    const totalAmount = toNumber(invoice.totalAmount);

    const result = await prisma.$transaction(async (tx) => {
      const journal = await createJournal(tx, {
        description: `Posting invoice ${invoice.invoiceNumber}`,
        sourceType: 'INVOICE',
        sourceId: invoice.id,
        lines:
          invoice.type === InvoiceType.PURCHASE
            ? [
                { accountCode: ACCOUNT_CODES.GRNI, debit: amount },
                ...(taxAmount > 0 ? [{ accountCode: ACCOUNT_CODES.TAX, debit: taxAmount }] : []),
                { accountCode: ACCOUNT_CODES.AP, credit: totalAmount },
              ]
            : [
                { accountCode: ACCOUNT_CODES.AR, debit: totalAmount },
                { accountCode: ACCOUNT_CODES.REVENUE, credit: amount },
                ...(taxAmount > 0 ? [{ accountCode: ACCOUNT_CODES.TAX, credit: taxAmount }] : []),
              ],
      });
      const posted = await tx.invoice.update({
        where: { id },
        data: { status: DocumentStatus.POSTED, postedAt: new Date() },
      });
      return { posted, journal };
    });
    await writeAudit({
      userId: req.user!.id,
      action: 'INVOICE_POSTED',
      entityType: 'Invoice',
      entityId: invoice.id,
      metadata: { invoiceNumber: invoice.invoiceNumber, journalNumber: result.journal.journalNumber },
      req,
    });
    sendSuccess(
      res,
      { id: result.posted.id, invoiceNumber: result.posted.invoiceNumber, status: result.posted.status, journalNumber: result.journal.journalNumber },
      { requestId: res.locals.requestId as string },
    );
  }),
);

// ---------------------------------------------------------------- Payments

financeRouter.get(
  '/payments',
  validate(listPaymentsSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, invoiceId, status } = req.query as unknown as z.infer<typeof listPaymentsSchema>;
    const where = { ...(invoiceId ? { invoiceId } : {}), ...(status ? { status } : {}) };
    const [total, payments] = await Promise.all([
      prisma.payment.count({ where }),
      prisma.payment.findMany({
        where,
        include: { invoice: { select: { id: true, invoiceNumber: true, type: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(
      res,
      payments.map((payment) => ({ ...payment, amount: toNumber(payment.amount) })),
      { ...paginate(page, limit, total, res.locals.requestId as string) },
    );
  }),
);

financeRouter.post(
  '/payments',
  validate(createPaymentSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createPaymentSchema>;
    const invoice = await prisma.invoice.findUnique({
      where: { id: body.invoiceId },
      include: { payments: true },
    });
    if (!invoice) throw notFound('Invoice');
    if (invoice.status !== DocumentStatus.POSTED && invoice.status !== DocumentStatus.PARTIALLY_PAID) {
      throw unprocessable(`Invoice must be posted before payment (status: ${invoice.status})`);
    }
    const paid = roundMoney(invoice.payments.reduce((sum, payment) => sum + toNumber(payment.amount), 0));
    const outstanding = roundMoney(toNumber(invoice.totalAmount) - paid);
    if (body.amount > outstanding + 0.001) {
      throw unprocessable('Payment exceeds the invoice outstanding amount', { outstanding, requested: body.amount });
    }
    const paymentNumber = body.paymentNumber ?? generateNumber('PAY');
    if (await prisma.payment.findUnique({ where: { paymentNumber } })) {
      throw conflict(`Payment number '${paymentNumber}' already exists`);
    }

    const result = await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          paymentNumber,
          invoiceId: invoice.id,
          amount: new Prisma.Decimal(body.amount.toFixed(2)),
          method: body.method,
          status: 'COMPLETED',
          paidAt: new Date(),
        },
      });
      const journal = await createJournal(tx, {
        description: `Payment ${paymentNumber} for invoice ${invoice.invoiceNumber}`,
        sourceType: 'PAYMENT',
        sourceId: payment.id,
        lines:
          invoice.type === InvoiceType.PURCHASE
            ? [
                { accountCode: ACCOUNT_CODES.AP, debit: body.amount },
                { accountCode: ACCOUNT_CODES.CASH, credit: body.amount },
              ]
            : [
                { accountCode: ACCOUNT_CODES.CASH, debit: body.amount },
                { accountCode: ACCOUNT_CODES.AR, credit: body.amount },
              ],
      });
      const newPaid = roundMoney(paid + body.amount);
      const newStatus = newPaid >= toNumber(invoice.totalAmount) - 0.001
        ? DocumentStatus.PAID
        : DocumentStatus.PARTIALLY_PAID;
      const updatedInvoice = await tx.invoice.update({
        where: { id: invoice.id },
        data: { status: newStatus },
      });
      return { payment, journal, invoice: updatedInvoice };
    });
    await writeAudit({
      userId: req.user!.id,
      action: 'PAYMENT_RECORDED',
      entityType: 'Payment',
      entityId: result.payment.id,
      metadata: { paymentNumber, invoiceId: invoice.id, amount: body.amount },
      req,
    });
    sendCreated(
      res,
      {
        ...result.payment,
        amount: toNumber(result.payment.amount),
        journalNumber: result.journal.journalNumber,
        invoiceStatus: result.invoice.status,
      },
      { requestId: res.locals.requestId as string },
    );
  }),
);

// ---------------------------------------------------------------- Journals & periods

financeRouter.get(
  '/journals',
  validate(listJournalsSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, sourceType, sourceId, periodId } = req.query as unknown as z.infer<
      typeof listJournalsSchema
    >;
    const where = {
      ...(sourceType ? { sourceType } : {}),
      ...(sourceId ? { sourceId } : {}),
      ...(periodId ? { periodId } : {}),
    };
    const [total, journals] = await Promise.all([
      prisma.journalEntry.count({ where }),
      prisma.journalEntry.findMany({
        where,
        include: {
          period: { select: { id: true, code: true } },
          lines: { include: { account: { select: { id: true, code: true, name: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(
      res,
      journals.map((journal) => ({
        ...journal,
        lines: journal.lines.map((line) => ({ ...line, debit: toNumber(line.debit), credit: toNumber(line.credit) })),
      })),
      { ...paginate(page, limit, total, res.locals.requestId as string) },
    );
  }),
);

financeRouter.get(
  '/periods',
  validate(listPeriodsSchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, status } = req.query as unknown as z.infer<typeof listPeriodsSchema>;
    const where = status ? { status } : {};
    const [total, periods] = await Promise.all([
      prisma.financialPeriod.count({ where }),
      prisma.financialPeriod.findMany({
        where,
        orderBy: { startDate: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    sendSuccess(res, periods, { ...paginate(page, limit, total, res.locals.requestId as string) });
  }),
);

// ---------------------------------------------------------------- Reconciliation & exports

financeRouter.post(
  '/reconcile',
  asyncHandler(async (req, res) => {
    const [invoices, invoiceJournals] = await Promise.all([
      prisma.invoice.findMany({ select: { id: true, invoiceNumber: true, type: true, totalAmount: true } }),
      prisma.journalEntry.findMany({
        where: { sourceType: 'INVOICE' },
        select: { id: true, journalNumber: true, sourceId: true, lines: { select: { debit: true, credit: true } } },
      }),
    ]);
    const journalByInvoice = new Map<string, typeof invoiceJournals>();
    for (const journal of invoiceJournals) {
      if (!journal.sourceId) continue;
      const list = journalByInvoice.get(journal.sourceId) ?? [];
      list.push(journal);
      journalByInvoice.set(journal.sourceId, list);
    }
    const seenJournalSources = new Set<string>();
    const discrepancies: Array<Record<string, unknown>> = [];
    for (const invoice of invoices) {
      seenJournalSources.add(invoice.id);
      const journals = journalByInvoice.get(invoice.id) ?? [];
      const journalTotal = roundMoney(
        journals.reduce(
          (sum, journal) =>
            sum +
            (invoice.type === InvoiceType.SALE
              ? journal.lines.reduce((lineSum, line) => lineSum + toNumber(line.debit), 0)
              : journal.lines.reduce((lineSum, line) => lineSum + toNumber(line.credit), 0)),
          0,
        ),
      );
      const invoiceTotal = toNumber(invoice.totalAmount);
      if (journals.length !== 1 || Math.abs(journalTotal - invoiceTotal) > 0.01) {
        discrepancies.push({
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          type: invoice.type,
          invoiceTotal,
          journalTotal,
          journalCount: journals.length,
          journalNumbers: journals.map((journal) => journal.journalNumber),
          difference: roundMoney(journalTotal - invoiceTotal),
          reason: journals.length === 0 ? 'MISSING_JOURNAL' : 'AMOUNT_MISMATCH',
        });
      }
    }
    for (const [sourceId, journals] of journalByInvoice) {
      if (seenJournalSources.has(sourceId)) continue;
      discrepancies.push({
        invoiceId: sourceId,
        invoiceNumber: null,
        reason: 'ORPHAN_JOURNAL',
        journalNumbers: journals.map((journal) => journal.journalNumber),
      });
    }
    await writeAudit({
      userId: req.user!.id,
      action: 'FINANCE_RECONCILED',
      entityType: 'Finance',
      entityId: null,
      metadata: { invoicesChecked: invoices.length, discrepancies: discrepancies.length },
      req,
    });
    sendSuccess(res, {
      checkedInvoices: invoices.length,
      checkedJournals: invoiceJournals.length,
      discrepancyCount: discrepancies.length,
      balanced: discrepancies.length === 0,
      discrepancies,
    }, { requestId: res.locals.requestId as string });
  }),
);

financeRouter.post(
  '/exports',
  validate(exportSchema),
  asyncHandler(async (req, res) => {
    const { format, periodId, from, to } = req.body as z.infer<typeof exportSchema>;
    const journals = await prisma.journalEntry.findMany({
      where: {
        ...(periodId ? { periodId } : {}),
        ...(from || to ? { postedAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      },
      include: { lines: { include: { account: { select: { code: true, name: true } } } } },
      orderBy: { postedAt: 'asc' },
      take: 1000,
    });
    const lines = journals.flatMap((journal) =>
      journal.lines.map((line) => ({
        journalNumber: journal.journalNumber,
        postedAt: journal.postedAt.toISOString(),
        accountCode: line.account.code,
        accountName: line.account.name,
        debit: toNumber(line.debit),
        credit: toNumber(line.credit),
        description: line.description ?? journal.description,
      })),
    );
    const totalDebit = roundMoney(lines.reduce((sum, line) => sum + line.debit, 0));
    const totalCredit = roundMoney(lines.reduce((sum, line) => sum + line.credit, 0));
    const header = ['journalNumber', 'postedAt', 'accountCode', 'accountName', 'debit', 'credit', 'description'];
    const csv = [header.join(','), ...lines.map((line) =>
      header.map((key) => JSON.stringify(String(line[key as keyof typeof line] ?? ''))).join(','),
    )].join('\n');
    await writeAudit({
      userId: req.user!.id,
      action: 'ACCOUNTING_EXPORTED',
      entityType: 'Finance',
      entityId: null,
      metadata: { format, periodId: periodId ?? null, lineCount: lines.length },
      req,
    });
    sendSuccess(res, {
      format,
      generatedAt: new Date().toISOString(),
      lineCount: lines.length,
      totalDebit,
      totalCredit,
      lines: format === 'JSON' ? lines : undefined,
      preview: format === 'JSON' ? undefined : csv.slice(0, 4000),
      payload: asJson({ format, lineCount: lines.length }),
    }, { requestId: res.locals.requestId as string });
  }),
);
