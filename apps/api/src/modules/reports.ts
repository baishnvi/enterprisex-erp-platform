import { Router } from 'express';
import { AccountType, InvoiceType, JournalStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { roundMoney, toNumber } from '../lib/workflow';
import { sendSuccess } from '../lib/response';
import { writeAudit } from '../lib/audit';
import { asyncHandler, authenticate, requireModule } from '../middleware';

export const reportRouter = Router();

reportRouter.use(authenticate, requireModule('reporting'));

const groupCount = <T extends string>(rows: Array<{ key: T }>, values: readonly T[]) =>
  values.map((value) => ({ name: value, count: rows.filter((row) => row.key === value).length }));

reportRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const [
      vendors,
      purchaseOrders,
      goodsReceipts,
      salesOrders,
      invoices,
      inventoryItems,
      journalTotals,
      pendingApprovals,
      payments,
    ] = await Promise.all([
      prisma.vendor.count({ where: { isActive: true } }),
      prisma.purchaseOrder.count(),
      prisma.goodsReceipt.count(),
      prisma.salesOrder.count(),
      prisma.invoice.count(),
      prisma.inventoryItem.findMany({ select: { quantity: true, averageCost: true } }),
      prisma.journalLine.aggregate({ _sum: { debit: true, credit: true } }),
      prisma.approval.count({ where: { status: 'PENDING' } }),
      prisma.payment.aggregate({ _sum: { amount: true } }),
    ]);
    const inventoryValue = roundMoney(
      inventoryItems.reduce((sum, item) => sum + item.quantity * toNumber(item.averageCost), 0),
    );
    sendSuccess(res, {
      generatedAt: new Date().toISOString(),
      counts: {
        vendors,
        purchaseOrders,
        goodsReceipts,
        salesOrders,
        invoices,
        pendingApprovals,
        payments: toNumber(payments._sum.amount),
      },
      inventory: { skus: inventoryItems.length, inventoryValue },
      journals: {
        totalDebit: roundMoney(toNumber(journalTotals._sum.debit)),
        totalCredit: roundMoney(toNumber(journalTotals._sum.credit)),
        balanced:
          Math.abs(toNumber(journalTotals._sum.debit) - toNumber(journalTotals._sum.credit)) < 0.01,
      },
    }, { requestId: res.locals.requestId as string });
  }),
);

reportRouter.get(
  '/finance',
  asyncHandler(async (req, res) => {
    const [invoices, payments, journalLines] = await Promise.all([
      prisma.invoice.findMany({
        select: { type: true, status: true, amount: true, taxAmount: true, totalAmount: true },
      }),
      prisma.payment.findMany({ select: { amount: true, status: true } }),
      prisma.journalLine.findMany({
        where: { journal: { status: JournalStatus.POSTED } },
        select: { debit: true, credit: true, account: { select: { type: true, code: true } } },
      }),
    ]);

    const byType = new Map<string, { name: string; count: number; amount: number; tax: number; total: number }>();
    for (const invoice of invoices) {
      const row = byType.get(invoice.type) ?? { name: invoice.type, count: 0, amount: 0, tax: 0, total: 0 };
      row.count += 1;
      row.amount = roundMoney(row.amount + toNumber(invoice.amount));
      row.tax = roundMoney(row.tax + toNumber(invoice.taxAmount));
      row.total = roundMoney(row.total + toNumber(invoice.totalAmount));
      byType.set(invoice.type, row);
    }
    const byAccountType = new Map<string, { name: string; debit: number; credit: number }>();
    for (const line of journalLines) {
      const row = byAccountType.get(line.account.type) ?? {
        name: line.account.type,
        debit: 0,
        credit: 0,
      };
      row.debit = roundMoney(row.debit + toNumber(line.debit));
      row.credit = roundMoney(row.credit + toNumber(line.credit));
      byAccountType.set(line.account.type, row);
    }
    const invoiceTotal = invoices.reduce((sum, invoice) => sum + toNumber(invoice.totalAmount), 0);
    const paidTotal = payments
      .filter((payment) => payment.status === 'COMPLETED')
      .reduce((sum, payment) => sum + toNumber(payment.amount), 0);

    sendSuccess(res, {
      metrics: [
        { name: 'Invoice value by type', values: [...byType.values()] },
        {
          name: 'Invoice status',
          values: Object.values(['DRAFT', 'POSTED', 'PAID', 'PARTIALLY_PAID', 'CANCELLED']).map((status) => ({
            name: status,
            count: invoices.filter((invoice) => invoice.status === status).length,
          })),
        },
        { name: 'Journal totals by account type', values: [...byAccountType.values()] },
      ],
      summary: {
        invoiceCount: invoices.length,
        invoiceTotal: roundMoney(invoiceTotal),
        collectedAndPaid: roundMoney(paidTotal),
        outstanding: roundMoney(invoiceTotal - paidTotal),
        purchaseInvoices: invoices.filter((invoice) => invoice.type === InvoiceType.PURCHASE).length,
        salesInvoices: invoices.filter((invoice) => invoice.type === InvoiceType.SALE).length,
      },
      chartData: {
        labels: [...byType.keys()],
        series: [...byType.values()].map((row) => row.total),
      },
    }, { requestId: res.locals.requestId as string });
  }),
);

reportRouter.get(
  '/inventory',
  asyncHandler(async (req, res) => {
    const [items, ledger] = await Promise.all([
      prisma.inventoryItem.findMany({
        include: { warehouse: { select: { code: true, name: true } } },
        orderBy: { sku: 'asc' },
      }),
      prisma.stockLedger.findMany({ select: { movementType: true, quantity: true, balanceValue: true } }),
    ]);
    const byMovement = ['IN', 'OUT', 'ADJUSTMENT'].map((type) => ({
      name: type,
      movements: ledger.filter((row) => row.movementType === type).length,
      quantity: ledger
        .filter((row) => row.movementType === type)
        .reduce((sum, row) => sum + row.quantity, 0),
    }));
    sendSuccess(res, {
      metrics: [
        {
          name: 'Stock on hand',
          values: items.map((item) => ({
            sku: item.sku,
            name: item.name,
            warehouse: item.warehouse.code,
            quantity: item.quantity,
            averageCost: toNumber(item.averageCost),
            stockValue: roundMoney(item.quantity * toNumber(item.averageCost)),
          })),
        },
        { name: 'Stock movements', values: byMovement },
        {
          name: 'Low stock',
          values: items.filter((item) => item.quantity <= 10).map((item) => ({ sku: item.sku, quantity: item.quantity })),
        },
      ],
      summary: {
        skuCount: items.length,
        totalUnits: items.reduce((sum, item) => sum + item.quantity, 0),
        totalValue: roundMoney(items.reduce((sum, item) => sum + item.quantity * toNumber(item.averageCost), 0)),
        lowStockCount: items.filter((item) => item.quantity <= 10).length,
      },
    }, { requestId: res.locals.requestId as string });
  }),
);

reportRouter.get(
  '/procurement',
  asyncHandler(async (req, res) => {
    const [orders, receipts, approvals] = await Promise.all([
      prisma.purchaseOrder.findMany({
        select: {
          status: true,
          totalAmount: true,
          vendor: { select: { code: true, name: true } },
        },
      }),
      prisma.goodsReceipt.findMany({ select: { status: true, poId: true } }),
      prisma.approval.findMany({ select: { status: true } }),
    ]);
    const statusValues = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'].map(
      (status) => ({ name: status, count: orders.filter((order) => order.status === status).length }),
    );
    const spendByVendor = new Map<string, { name: string; code: string; count: number; spend: number }>();
    for (const order of orders) {
      const key = order.vendor.code;
      const row = spendByVendor.get(key) ?? {
        name: order.vendor.name,
        code: order.vendor.code,
        count: 0,
        spend: 0,
      };
      row.count += 1;
      row.spend = roundMoney(row.spend + toNumber(order.totalAmount));
      spendByVendor.set(key, row);
    }
    const approvedOrders = orders.filter((order) =>
      ['APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(order.status),
    ).length;
    const receivedOrders = new Set(receipts.map((receipt) => receipt.poId)).size;
    sendSuccess(res, {
      metrics: [
        { name: 'Purchase order status', values: statusValues },
        { name: 'Spend by vendor', values: [...spendByVendor.values()] },
        {
          name: 'Approvals',
          values: ['PENDING', 'APPROVED', 'REJECTED'].map((status) => ({
            name: status,
            count: approvals.filter((approval) => approval.status === status).length,
          })),
        },
      ],
      summary: {
        orderCount: orders.length,
        totalSpend: roundMoney(orders.reduce((sum, order) => sum + toNumber(order.totalAmount), 0)),
        receiptCount: receipts.length,
        receivingComplianceRate: approvedOrders === 0 ? 0 : roundMoney((receivedOrders / approvedOrders) * 100),
      },
    }, { requestId: res.locals.requestId as string });
  }),
);

reportRouter.get(
  '/sales',
  asyncHandler(async (req, res) => {
    const [orders, items] = await Promise.all([
      prisma.salesOrder.findMany({
        select: {
          status: true,
          totalAmount: true,
          customerName: true,
          items: { select: { sku: true, quantity: true, unitPrice: true, fulfilledQty: true } },
        },
      }),
      prisma.invoice.findMany({ where: { type: InvoiceType.SALE }, select: { totalAmount: true, status: true } }),
    ]);
    const revenueByCustomer = new Map<string, { name: string; orders: number; revenue: number }>();
    const revenueBySku = new Map<string, { sku: string; units: number; revenue: number }>();
    for (const order of orders) {
      const row = revenueByCustomer.get(order.customerName) ?? {
        name: order.customerName,
        orders: 0,
        revenue: 0,
      };
      row.orders += 1;
      row.revenue = roundMoney(row.revenue + toNumber(order.totalAmount));
      revenueByCustomer.set(order.customerName, row);
      for (const item of order.items) {
        const skuRow = revenueBySku.get(item.sku) ?? { sku: item.sku, units: 0, revenue: 0 };
        skuRow.units += item.quantity;
        skuRow.revenue = roundMoney(skuRow.revenue + item.quantity * toNumber(item.unitPrice));
        revenueBySku.set(item.sku, skuRow);
      }
    }
    sendSuccess(res, {
      metrics: [
        {
          name: 'Sales order status',
          values: ['DRAFT', 'CONFIRMED', 'SHIPPED', 'INVOICED', 'PAID', 'CANCELLED'].map((status) => ({
            name: status,
            count: orders.filter((order) => order.status === status).length,
          })),
        },
        { name: 'Revenue by customer', values: [...revenueByCustomer.values()] },
        { name: 'Top SKUs', values: [...revenueBySku.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10) },
      ],
      summary: {
        orderCount: orders.length,
        orderValue: roundMoney(orders.reduce((sum, order) => sum + toNumber(order.totalAmount), 0)),
        invoiceCount: items.length,
        invoicedValue: roundMoney(items.reduce((sum, invoice) => sum + toNumber(invoice.totalAmount), 0)),
        fulfilledUnits: orders.reduce(
          (sum, order) => sum + order.items.reduce((itemSum, item) => itemSum + item.fulfilledQty, 0),
          0,
        ),
      },
    }, { requestId: res.locals.requestId as string });
  }),
);

reportRouter.get(
  '/audit-summary',
  asyncHandler(async (req, res) => {
    await writeAudit({
      userId: req.user!.id,
      action: 'REPORT_VIEWED',
      entityType: 'Report',
      entityId: null,
      metadata: { scope: 'audit-summary' },
      req,
    });
    const logs = await prisma.auditLog.groupBy({
      by: ['entityType'],
      _count: { _all: true },
    });
    sendSuccess(res, {
      metrics: [
        {
          name: 'Audit events by entity',
          values: logs.map((log) => ({ name: log.entityType, count: log._count._all })),
        },
      ],
    }, { requestId: res.locals.requestId as string });
  }),
);

// Referenced to keep the enum import meaningful for report type narrowing.
export const REPORT_ACCOUNT_TYPES: readonly AccountType[] = [
  AccountType.ASSET,
  AccountType.LIABILITY,
  AccountType.REVENUE,
  AccountType.EXPENSE,
];
