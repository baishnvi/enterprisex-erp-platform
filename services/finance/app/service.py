"""Pure, deterministic finance calculations and bundled sample fixtures."""

from __future__ import annotations

import csv
import io
import json
import re
from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Iterable, Literal, Sequence

from .schemas import (
    CalculateTaxRequest,
    ExportRequest,
    ReconcileRequest,
    ValidateJournalRequest,
)

Source = Literal["database", "sample"]
ZERO = Decimal("0")
CENT = Decimal("0.01")
HUNDRED = Decimal("100")


class FinanceBusinessError(Exception):
    """Domain error converted to the standard failure envelope by the app."""

    def __init__(
        self,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
        status_code: int = 422,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}
        self.status_code = status_code


# ------------------------------- Data records ------------------------------


@dataclass(frozen=True, slots=True)
class JournalLineData:
    accountCode: str
    debit: Decimal
    credit: Decimal
    accountName: str | None = None
    description: str | None = None
    date: str = ""


@dataclass(frozen=True, slots=True)
class JournalEntryData:
    id: int
    period: str
    postedOn: str
    status: str


@dataclass(frozen=True, slots=True)
class PurchaseOrderData:
    id: int
    supplierId: str
    totalAmount: Decimal
    status: str
    orderDate: str


@dataclass(frozen=True, slots=True)
class SalesOrderData:
    id: int
    customerId: str
    totalAmount: Decimal
    status: str
    orderDate: str


@dataclass(frozen=True, slots=True)
class InvoiceData:
    id: int
    amount: Decimal
    status: str
    issuedOn: str


@dataclass(frozen=True, slots=True)
class PaymentData:
    id: int
    invoiceId: int
    amount: Decimal
    paidOn: str


@dataclass(frozen=True, slots=True)
class InventoryItemData:
    id: int
    sku: str
    quantityOnHand: Decimal
    unitCost: Decimal
    reorderLevel: Decimal


@dataclass(frozen=True, slots=True)
class GoodsReceiptData:
    id: int
    purchaseOrderId: int
    receivedOn: str
    quantity: Decimal


@dataclass(frozen=True, slots=True)
class AnalyticsData:
    journalEntries: tuple[JournalEntryData, ...] = ()
    journalLines: tuple[JournalLineData, ...] = ()
    purchaseOrders: tuple[PurchaseOrderData, ...] = ()
    salesOrders: tuple[SalesOrderData, ...] = ()
    invoices: tuple[InvoiceData, ...] = ()
    inventoryItems: tuple[InventoryItemData, ...] = ()
    goodsReceipts: tuple[GoodsReceiptData, ...] = ()
    payments: tuple[PaymentData, ...] = ()


# ----------------------------- Decimal helpers -----------------------------


def dec(value: Any) -> Decimal:
    """Convert an internal value to Decimal without float binary artefacts."""
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return ZERO


def money(value: Any) -> Decimal:
    """Round to cents using HALF_UP, matching accounting expectations."""
    return dec(value).quantize(CENT, rounding=ROUND_HALF_UP)


def num(value: Any) -> float:
    """JSON-safe two-decimal number."""
    return float(money(value))


def total(values: Iterable[Decimal]) -> Decimal:
    return sum(values, ZERO)


def percent(numerator: Decimal, denominator: Decimal) -> Decimal:
    if denominator == ZERO:
        return ZERO
    return money(numerator / denominator * HUNDRED)


def issue(code: str, message: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"code": code, "message": message, "details": details or {}}


# ------------------------------ Sample fixtures ----------------------------


SAMPLE_JOURNAL_LINES: tuple[JournalLineData, ...] = (
    JournalLineData(
        date="2026-01-03",
        accountCode="1000",
        accountName="Cash",
        debit=dec("12000.00"),
        credit=dec("0.00"),
        description="Customer receipt",
    ),
    JournalLineData(
        date="2026-01-03",
        accountCode="4000",
        accountName="Revenue",
        debit=dec("0.00"),
        credit=dec("12000.00"),
        description="Invoice INV-1001",
    ),
    JournalLineData(
        date="2026-01-12",
        accountCode="5000",
        accountName="Rent Expense",
        debit=dec("2500.00"),
        credit=dec("0.00"),
        description="January rent",
    ),
    JournalLineData(
        date="2026-01-12",
        accountCode="1000",
        accountName="Cash",
        debit=dec("0.00"),
        credit=dec("2500.00"),
        description="Rent payment",
    ),
)

SAMPLE_ANALYTICS_DATA = AnalyticsData(
    journalEntries=(
        JournalEntryData(1, "FY2026-01", "2026-01-31", "POSTED"),
        JournalEntryData(2, "FY2026-02", "2026-02-28", "POSTED"),
    ),
    journalLines=SAMPLE_JOURNAL_LINES,
    purchaseOrders=(
        PurchaseOrderData(1, "S-100", dec("4200.00"), "RECEIVED", "2026-01-04"),
        PurchaseOrderData(2, "S-200", dec("1800.00"), "OPEN", "2026-01-11"),
        PurchaseOrderData(3, "S-300", dec("960.00"), "RECEIVED", "2026-01-18"),
        PurchaseOrderData(4, "S-100", dec("540.00"), "APPROVED", "2026-01-22"),
    ),
    salesOrders=(
        SalesOrderData(1, "C-100", dec("5600.00"), "FULFILLED", "2026-01-05"),
        SalesOrderData(2, "C-200", dec("2400.00"), "OPEN", "2026-01-14"),
        SalesOrderData(3, "C-100", dec("1200.00"), "FULFILLED", "2026-01-19"),
    ),
    invoices=(
        InvoiceData(1, dec("5600.00"), "PAID", "2026-01-06"),
        InvoiceData(2, dec("2400.00"), "OPEN", "2026-01-15"),
        InvoiceData(3, dec("1200.00"), "PAID", "2026-01-20"),
    ),
    inventoryItems=(
        InventoryItemData(1, "SKU-A", dec("120"), dec("12.50"), dec("50")),
        InventoryItemData(2, "SKU-B", dec("18"), dec("30.00"), dec("25")),
        InventoryItemData(3, "SKU-C", dec("200"), dec("4.75"), dec("100")),
        InventoryItemData(4, "SKU-D", dec("8"), dec("75.00"), dec("20")),
    ),
    goodsReceipts=(
        GoodsReceiptData(1, 1, "2026-01-08", dec("40")),
        GoodsReceiptData(2, 3, "2026-01-20", dec("12")),
        GoodsReceiptData(3, 1, "2026-01-24", dec("10")),
    ),
    payments=(
        PaymentData(1, 1, dec("5600.00"), "2026-01-07"),
        PaymentData(2, 3, dec("1200.00"), "2026-01-21"),
        PaymentData(3, 2, dec("400.00"), "2026-01-25"),
    ),
)


# ----------------------------- Core validators -----------------------------


def _line_issues(lines: Sequence[JournalLineData]) -> list[dict[str, Any]]:
    issues: list[dict[str, Any]] = []

    if len(lines) < 2:
        issues.append(
            issue(
                "INSUFFICIENT_LINES",
                "A journal entry must contain at least two lines.",
                {"lineCount": len(lines)},
            )
        )

    debit_total = total(line.debit for line in lines)
    credit_total = total(line.credit for line in lines)

    for index, line in enumerate(lines):
        if not line.accountCode.strip():
            issues.append(
                issue(
                    "MISSING_ACCOUNT_CODE",
                    "Account code must not be empty.",
                    {"line": index + 1},
                )
            )
        if line.debit > ZERO and line.credit > ZERO:
            issues.append(
                issue(
                    "DUAL_SIDED_LINE",
                    "A line cannot have both debit and credit values.",
                    {"line": index + 1, "accountCode": line.accountCode},
                )
            )

    difference = money(debit_total - credit_total)
    if abs(difference) > Decimal("0.01"):
        issues.append(
            issue(
                "UNBALANCED",
                "Total debit must equal total credit within 0.01.",
                {
                    "debit": num(debit_total),
                    "credit": num(credit_total),
                    "difference": num(difference),
                },
            )
        )

    return issues


def _totals(lines: Sequence[JournalLineData]) -> dict[str, float]:
    return {
        "debit": num(total(line.debit for line in lines)),
        "credit": num(total(line.credit for line in lines)),
    }


def validate_journal(request: ValidateJournalRequest) -> dict[str, Any]:
    lines = [
        JournalLineData(
            accountCode=line.accountCode,
            accountName=line.accountName,
            debit=line.debit,
            credit=line.credit,
            description=line.description,
        )
        for line in request.lines
    ]
    issues = _line_issues(lines)
    return {"valid": not issues, "issues": issues, "totals": _totals(lines)}


def calculate_tax(request: CalculateTaxRequest) -> dict[str, float]:
    amount = money(request.amount)
    rate = money(request.taxRate)
    rate_factor = rate / HUNDRED

    if request.inclusive:
        total_amount = amount
        base = money(total_amount / (Decimal("1") + rate_factor))
        tax = money(total_amount - base)
    else:
        base = amount
        tax = money(base * rate_factor)
        total_amount = money(base + tax)

    return {
        "base": num(base),
        "tax": num(tax),
        "total": num(total_amount),
        "taxRate": num(rate),
    }


def reconcile(request: ReconcileRequest) -> dict[str, Any]:
    debit = money(request.journalTotals.debit)
    credit = money(request.journalTotals.credit)
    invoice = money(request.invoiceTotal)
    payment = money(request.paymentTotal)

    journal_difference = money(debit - credit)
    invoice_difference = money(invoice - debit)
    payment_difference = money(payment - invoice)

    issues: list[dict[str, Any]] = []
    if abs(journal_difference) > Decimal("0.01"):
        issues.append(
            issue(
                "UNBALANCED_JOURNAL",
                "Journal debit and credit totals do not match.",
                {"difference": num(journal_difference)},
            )
        )
    if abs(invoice_difference) > Decimal("0.01"):
        issues.append(
            issue(
                "INVOICE_TOTAL_MISMATCH",
                "Invoice total does not match the journal debit total.",
                {"difference": num(invoice_difference)},
            )
        )
    if abs(payment_difference) > Decimal("0.01"):
        issues.append(
            issue(
                "PAYMENT_TOTAL_MISMATCH",
                "Payment total does not match the invoice total.",
                {"difference": num(payment_difference)},
            )
        )

    return {
        "balanced": not issues,
        "differences": {
            "journalDebitMinusCredit": num(journal_difference),
            "invoiceMinusJournalDebit": num(invoice_difference),
            "paymentMinusInvoice": num(payment_difference),
        },
        "issues": issues,
    }


# --------------------------------- Export ----------------------------------


def _safe_period(period: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", period).strip("-")
    return cleaned or "period"


def _sorted_export_rows(request: ExportRequest) -> list[dict[str, Any]]:
    indexed = list(enumerate(request.entries))
    indexed.sort(
        key=lambda pair: (
            pair[1].date,
            pair[1].accountCode,
            pair[1].description or "",
            money(pair[1].debit),
            money(pair[1].credit),
            pair[0],
        )
    )
    return [
        {
            "date": entry.date,
            "accountCode": entry.accountCode,
            "description": entry.description or "",
            "debit": num(entry.debit),
            "credit": num(entry.credit),
        }
        for _, entry in indexed
    ]


def export_entries(request: ExportRequest) -> dict[str, Any]:
    rows = _sorted_export_rows(request)
    safe_period = _safe_period(request.period)

    if request.format == "csv":
        buffer = io.StringIO()
        writer = csv.writer(buffer, lineterminator="\n")
        writer.writerow(["date", "accountCode", "description", "debit", "credit"])
        for row in rows:
            writer.writerow(
                [
                    row["date"],
                    row["accountCode"],
                    row["description"],
                    f"{row['debit']:.2f}",
                    f"{row['credit']:.2f}",
                ]
            )
        content: str | list[dict[str, Any]] = buffer.getvalue()
        filename = f"finance-{safe_period}-{request.format}.csv"
        content_type = "text/csv; charset=utf-8"
    elif request.format == "json":
        content = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
        filename = f"finance-{safe_period}-{request.format}.json"
        content_type = "application/json; charset=utf-8"
    else:
        content = rows
        filename = f"finance-{safe_period}-{request.format}.json"
        content_type = "application/json; charset=utf-8"

    return {"filename": filename, "contentType": content_type, "content": content}


# ------------------------------ Deterministic report -----------------------


def _sorted_report_lines(lines: Sequence[JournalLineData]) -> list[JournalLineData]:
    indexed = list(enumerate(lines))
    indexed.sort(
        key=lambda pair: (
            pair[1].date,
            pair[1].accountCode,
            pair[1].description or "",
            money(pair[1].debit),
            money(pair[1].credit),
            pair[0],
        )
    )
    return [line for _, line in indexed]


def build_report(
    period: str,
    lines: Sequence[JournalLineData],
    source: Source,
) -> dict[str, Any]:
    ordered = _sorted_report_lines(lines)
    issues = _line_issues(ordered)
    return {
        "period": period,
        "source": source,
        "valid": not issues,
        "issues": issues,
        "totals": _totals(ordered),
        "lines": [
            {
                "date": line.date,
                "accountCode": line.accountCode,
                "accountName": line.accountName or "",
                "debit": num(line.debit),
                "credit": num(line.credit),
                "description": line.description or "",
            }
            for line in ordered
        ],
    }


# -------------------------------- Analytics --------------------------------


def _series(name: str, points: Sequence[tuple[str, Any]]) -> dict[str, Any]:
    normalized: list[dict[str, Any]] = []
    for label, value in points:
        if isinstance(value, Decimal):
            number_value: int | float = num(value)
        elif isinstance(value, bool):
            number_value = int(value)
        elif isinstance(value, int):
            number_value = value
        else:
            number_value = float(value)
        normalized.append({"label": label, "value": number_value})
    return {"name": name, "points": normalized}


def _status_totals(rows: Sequence[Any], amount_field: str) -> list[tuple[str, Decimal]]:
    buckets: dict[str, Decimal] = defaultdict(lambda: ZERO)
    for row in rows:
        status = (getattr(row, "status") or "UNKNOWN").upper()
        buckets[status] += dec(getattr(row, amount_field))
    return [(status, money(amount)) for status, amount in sorted(buckets.items())]


def _status_counts(rows: Sequence[Any]) -> list[tuple[str, int]]:
    buckets: dict[str, int] = defaultdict(int)
    for row in rows:
        status = (getattr(row, "status") or "UNKNOWN").upper()
        buckets[status] += 1
    return [(status, count) for status, count in sorted(buckets.items())]


def _result(source: Source, metrics: dict[str, int | float], series: list[dict[str, Any]]) -> dict[str, Any]:
    return {"source": source, "metrics": metrics, "series": series}


def build_analytics_summary(data: AnalyticsData, source: Source) -> dict[str, Any]:
    journal_debit = money(total(line.debit for line in data.journalLines))
    journal_credit = money(total(line.credit for line in data.journalLines))
    invoice_total = money(total(invoice.amount for invoice in data.invoices))
    payment_total = money(total(payment.amount for payment in data.payments))
    purchase_total = money(total(order.totalAmount for order in data.purchaseOrders))
    sales_total = money(total(order.totalAmount for order in data.salesOrders))
    inventory_value = money(
        total(item.quantityOnHand * item.unitCost for item in data.inventoryItems)
    )
    outstanding = money(max(ZERO, invoice_total - payment_total))

    metrics: dict[str, int | float] = {
        "journalEntryCount": len(data.journalEntries),
        "journalLineCount": len(data.journalLines),
        "journalDebitTotal": num(journal_debit),
        "journalCreditTotal": num(journal_credit),
        "invoiceCount": len(data.invoices),
        "invoiceTotal": num(invoice_total),
        "paymentCount": len(data.payments),
        "paymentTotal": num(payment_total),
        "outstandingInvoiceTotal": num(outstanding),
        "purchaseOrderCount": len(data.purchaseOrders),
        "purchaseOrderTotal": num(purchase_total),
        "salesOrderCount": len(data.salesOrders),
        "salesOrderTotal": num(sales_total),
        "inventoryItemCount": len(data.inventoryItems),
        "inventoryValue": num(inventory_value),
    }
    series = [
        _series(
            "journalTotals",
            [("debit", journal_debit), ("credit", journal_credit)],
        ),
        _series(
            "receivables",
            [
                ("invoiced", invoice_total),
                ("collected", payment_total),
                ("outstanding", outstanding),
            ],
        ),
        _series(
            "orderValue",
            [("purchase", purchase_total), ("sales", sales_total)],
        ),
    ]
    return _result(source, metrics, series)


def build_analytics_procurement(data: AnalyticsData, source: Source) -> dict[str, Any]:
    orders = data.purchaseOrders
    order_total = money(total(order.totalAmount for order in orders))
    received = [order for order in orders if order.status.upper() == "RECEIVED"]
    closed = {order.id for order in orders if order.status.upper() in {"RECEIVED", "CLOSED"}}
    open_value = money(
        total(order.totalAmount for order in orders if order.id not in closed)
    )
    units_received = money(total(receipt.quantity for receipt in data.goodsReceipts))
    average = money(order_total / len(orders)) if orders else ZERO

    receipts_by_order: dict[int, Decimal] = defaultdict(lambda: ZERO)
    for receipt in data.goodsReceipts:
        receipts_by_order[receipt.purchaseOrderId] += dec(receipt.quantity)
    receipt_points = [
        (f"PO-{order_id}", money(quantity))
        for order_id, quantity in sorted(receipts_by_order.items())
    ]

    metrics: dict[str, int | float] = {
        "purchaseOrderCount": len(orders),
        "purchaseOrderTotal": num(order_total),
        "receivedPurchaseOrderCount": len(received),
        "receivedPurchaseOrderValue": num(total(order.totalAmount for order in received)),
        "openPurchaseOrderValue": num(open_value),
        "goodsReceiptCount": len(data.goodsReceipts),
        "unitsReceived": num(units_received),
        "averagePurchaseOrderValue": num(average),
        "supplierCount": len({order.supplierId for order in orders}),
    }
    series = [
        _series("purchaseOrderCountByStatus", _status_counts(orders)),
        _series("purchaseOrderValueByStatus", _status_totals(orders, "totalAmount")),
        _series("unitsReceivedByPurchaseOrder", receipt_points),
    ]
    return _result(source, metrics, series)


def build_analytics_sales(data: AnalyticsData, source: Source) -> dict[str, Any]:
    orders = data.salesOrders
    sales_total = money(total(order.totalAmount for order in orders))
    invoice_total = money(total(invoice.amount for invoice in data.invoices))
    payment_total = money(total(payment.amount for payment in data.payments))
    outstanding = money(max(ZERO, invoice_total - payment_total))

    by_customer: dict[str, Decimal] = defaultdict(lambda: ZERO)
    for order in orders:
        by_customer[order.customerId] += dec(order.totalAmount)

    metrics: dict[str, int | float] = {
        "salesOrderCount": len(orders),
        "salesOrderTotal": num(sales_total),
        "fulfilledOrderCount": sum(
            1 for order in orders if order.status.upper() == "FULFILLED"
        ),
        "invoiceCount": len(data.invoices),
        "invoiceTotal": num(invoice_total),
        "paymentCount": len(data.payments),
        "paymentTotal": num(payment_total),
        "outstandingInvoiceTotal": num(outstanding),
        "collectionRatePercent": percent(payment_total, invoice_total),
        "customerCount": len({order.customerId for order in orders}),
    }
    series = [
        _series("salesOrderCountByStatus", _status_counts(orders)),
        _series("salesOrderValueByStatus", _status_totals(orders, "totalAmount")),
        _series(
            "invoiceVsPayment",
            [
                ("invoiced", invoice_total),
                ("collected", payment_total),
                ("outstanding", outstanding),
            ],
        ),
        _series(
            "salesOrderValueByCustomer",
            [(customer, money(value)) for customer, value in sorted(by_customer.items())],
        ),
    ]
    return _result(source, metrics, series)


def build_analytics_inventory(data: AnalyticsData, source: Source) -> dict[str, Any]:
    items = data.inventoryItems
    inventory_value = money(
        total(item.quantityOnHand * item.unitCost for item in items)
    )
    units_on_hand = money(total(item.quantityOnHand for item in items))
    below_reorder = [
        item for item in items if item.quantityOnHand < item.reorderLevel
    ]
    reorder_value = money(
        total(
            (item.reorderLevel - item.quantityOnHand) * item.unitCost
            for item in below_reorder
        )
    )
    average_unit_cost = money(total(item.unitCost for item in items) / len(items)) if items else ZERO

    metrics: dict[str, int | float] = {
        "inventoryItemCount": len(items),
        "inventoryValue": num(inventory_value),
        "unitsOnHand": num(units_on_hand),
        "belowReorderItemCount": len(below_reorder),
        "reorderValueAtRisk": num(reorder_value),
        "averageUnitCost": num(average_unit_cost),
    }
    series = [
        _series(
            "inventoryValueBySku",
            [
                (item.sku, money(item.quantityOnHand * item.unitCost))
                for item in sorted(items, key=lambda item: item.sku)
            ],
        ),
        _series(
            "unitsOnHandBySku",
            [
                (item.sku, money(item.quantityOnHand))
                for item in sorted(items, key=lambda item: item.sku)
            ],
        ),
    ]
    return _result(source, metrics, series)
