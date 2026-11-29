"""Read-only SQLAlchemy Core access to the Prisma/PostgreSQL system of record.

The Express API and this service share one PostgreSQL database. This module only
reads from it and always falls back to bundled synthetic samples when the
database is unreachable or misconfigured, so the assessment demo never crashes.
"""

from __future__ import annotations

import hashlib
import os
from typing import Any

from sqlalchemy import create_engine, select, table, column, func
from sqlalchemy.engine import Engine

from .service import (
    SAMPLE_ANALYTICS_DATA,
    SAMPLE_JOURNAL_LINES,
    AnalyticsData,
    GoodsReceiptData,
    InventoryItemData,
    InvoiceData,
    JournalEntryData,
    JournalLineData,
    PaymentData,
    PurchaseOrderData,
    SalesOrderData,
    Source,
    dec,
)

DEFAULT_DATABASE_URL = "postgresql://enterprisex:enterprisex@localhost:5433/enterprisex"

_engine: Engine | None = None
_engine_url: str | None = None


def _db_disabled() -> bool:
    return os.getenv("FINANCE_DISABLE_DB", "").strip().lower() in {"1", "true", "yes", "on"}


def _database_url() -> str:
    raw = os.getenv("FINANCE_DATABASE_URL") or os.getenv("DATABASE_URL") or DEFAULT_DATABASE_URL
    if raw.startswith("postgres://"):
        return "postgresql+pg8000://" + raw[len("postgres://") :]
    if raw.startswith("postgresql://"):
        return raw.replace("postgresql://", "postgresql+pg8000://", 1)
    return raw


def _get_engine() -> Engine | None:
    global _engine, _engine_url
    if _db_disabled():
        return None
    url = _database_url()
    if _engine is not None and _engine_url != url:
        try:
            _engine.dispose()
        except Exception:
            pass
        _engine = None
    if _engine is None:
        try:
            _engine = create_engine(url, pool_pre_ping=True)
            _engine_url = url
        except Exception:
            _engine = None
    return _engine


# --- JSON/DB-safe conversion helpers -------------------------------------------------


def _text(value: Any) -> str:
    return "" if value is None else str(value)


def _optional_text(value: Any) -> str | None:
    return None if value is None else str(value)


def _date_text(value: Any) -> str:
    if value is None:
        return ""
    date_method = getattr(value, "date", None)
    if callable(date_method):
        try:
            return date_method().isoformat()
        except Exception:
            pass
    return str(value)[:10]


def _stable_int(value: Any) -> int:
    """Convert a cuid/uuid to a stable numeric id for analytics payloads."""
    if value is None:
        return 0
    if isinstance(value, int):
        return value
    digest = hashlib.md5(str(value).encode("utf-8")).hexdigest()[:8]
    return int(digest, 16) % 2_147_483_647


# --- Prisma table definitions (model names are quoted by SQLAlchemy) -----------------

financial_period = table(
    "FinancialPeriod", column("id"), column("code"), column("status")
).alias("fp")
journal_entry = table(
    "JournalEntry",
    column("id"),
    column("periodId"),
    column("description"),
    column("status"),
    column("postedAt"),
).alias("je")
journal_line = table(
    "JournalLine",
    column("id"),
    column("journalId"),
    column("accountId"),
    column("debit"),
    column("credit"),
    column("description"),
).alias("jl")
account = table("Account", column("id"), column("code"), column("name")).alias("acc")
purchase_order = table(
    "PurchaseOrder",
    column("id"),
    column("vendorId"),
    column("status"),
    column("totalAmount"),
    column("createdAt"),
).alias("po")
sales_order = table(
    "SalesOrder",
    column("id"),
    column("customerName"),
    column("status"),
    column("totalAmount"),
    column("createdAt"),
).alias("so")
invoice = table(
    "Invoice",
    column("id"),
    column("amount"),
    column("status"),
    column("createdAt"),
).alias("inv")
inventory_item = table(
    "InventoryItem",
    column("id"),
    column("sku"),
    column("quantity"),
    column("averageCost"),
).alias("ii")
goods_receipt = table(
    "GoodsReceipt", column("id"), column("poId"), column("receivedAt")
).alias("gr")
goods_receipt_item = table(
    "GoodsReceiptItem", column("id"), column("grId"), column("quantity")
).alias("gri")
payment = table(
    "Payment",
    column("id"),
    column("invoiceId"),
    column("amount"),
    column("paidAt"),
    column("createdAt"),
).alias("pay")


def _journal_line_statement(period: str | None = None):
    statement = (
        select(
            journal_entry.c.postedAt.label("posted_on"),
            account.c.code.label("account_code"),
            account.c.name.label("account_name"),
            journal_line.c.debit.label("debit"),
            journal_line.c.credit.label("credit"),
            journal_line.c.description.label("description"),
        )
        .select_from(
            journal_entry.join(
                journal_line, journal_entry.c.id == journal_line.c.journalId
            ).join(account, journal_line.c.accountId == account.c.id)
        )
    )
    if period:
        statement = statement.join(
            financial_period, journal_entry.c.periodId == financial_period.c.id
        ).where(financial_period.c.code == period)
    return statement.order_by(journal_entry.c.postedAt, journal_line.c.id, account.c.code)


def _line_from_row(row: Any) -> JournalLineData:
    return JournalLineData(
        date=_date_text(row.get("posted_on")),
        accountCode=_text(row.get("account_code")),
        accountName=_optional_text(row.get("account_name")),
        debit=dec(row.get("debit")),
        credit=dec(row.get("credit")),
        description=_optional_text(row.get("description")),
    )


def fetch_report_data(period: str) -> tuple[tuple[JournalLineData, ...], Source]:
    sample: tuple[tuple[JournalLineData, ...], Source] = (SAMPLE_JOURNAL_LINES, "sample")
    engine = _get_engine()
    if engine is None:
        return sample
    try:
        with engine.connect() as connection:
            rows = connection.execute(_journal_line_statement(period)).mappings().all()
        if not rows:
            return sample
        return tuple(_line_from_row(row) for row in rows), "database"
    except Exception:
        return sample


def fetch_analytics() -> tuple[AnalyticsData, Source]:
    sample: tuple[AnalyticsData, Source] = (SAMPLE_ANALYTICS_DATA, "sample")
    engine = _get_engine()
    if engine is None:
        return sample

    try:
        with engine.connect() as connection:
            entry_rows = (
                connection.execute(
                    select(
                        journal_entry.c.id.label("id"),
                        financial_period.c.code.label("period"),
                        journal_entry.c.postedAt.label("posted_on"),
                        journal_entry.c.status.label("status"),
                    )
                    .select_from(
                        journal_entry.join(
                            financial_period,
                            journal_entry.c.periodId == financial_period.c.id,
                        )
                    )
                    .order_by(journal_entry.c.postedAt)
                )
                .mappings()
                .all()
            )
            line_rows = connection.execute(_journal_line_statement()).mappings().all()
            purchase_rows = (
                connection.execute(
                    select(
                        purchase_order.c.id.label("id"),
                        purchase_order.c.vendorId.label("supplier_id"),
                        purchase_order.c.totalAmount.label("total_amount"),
                        purchase_order.c.status.label("status"),
                        purchase_order.c.createdAt.label("order_date"),
                    ).order_by(purchase_order.c.createdAt)
                )
                .mappings()
                .all()
            )
            sales_rows = (
                connection.execute(
                    select(
                        sales_order.c.id.label("id"),
                        sales_order.c.customerName.label("customer_name"),
                        sales_order.c.totalAmount.label("total_amount"),
                        sales_order.c.status.label("status"),
                        sales_order.c.createdAt.label("order_date"),
                    ).order_by(sales_order.c.createdAt)
                )
                .mappings()
                .all()
            )
            invoice_rows = (
                connection.execute(
                    select(
                        invoice.c.id.label("id"),
                        invoice.c.amount.label("amount"),
                        invoice.c.status.label("status"),
                        invoice.c.createdAt.label("issued_on"),
                    ).order_by(invoice.c.createdAt)
                )
                .mappings()
                .all()
            )
            inventory_rows = (
                connection.execute(
                    select(
                        inventory_item.c.id.label("id"),
                        inventory_item.c.sku.label("sku"),
                        inventory_item.c.quantity.label("quantity_on_hand"),
                        inventory_item.c.averageCost.label("unit_cost"),
                    ).order_by(inventory_item.c.sku)
                )
                .mappings()
                .all()
            )
            receipt_rows = (
                connection.execute(
                    select(
                        goods_receipt.c.id.label("id"),
                        goods_receipt.c.poId.label("purchase_order_id"),
                        goods_receipt.c.receivedAt.label("received_on"),
                        func.coalesce(func.sum(goods_receipt_item.c.quantity), 0).label("quantity"),
                    )
                    .select_from(
                        goods_receipt.outerjoin(
                            goods_receipt_item,
                            goods_receipt.c.id == goods_receipt_item.c.grId,
                        )
                    )
                    .group_by(
                        goods_receipt.c.id,
                        goods_receipt.c.poId,
                        goods_receipt.c.receivedAt,
                    )
                    .order_by(goods_receipt.c.receivedAt)
                )
                .mappings()
                .all()
            )
            payment_rows = (
                connection.execute(
                    select(
                        payment.c.id.label("id"),
                        payment.c.invoiceId.label("invoice_id"),
                        payment.c.amount.label("amount"),
                        func.coalesce(payment.c.paidAt, payment.c.createdAt).label("paid_on"),
                    ).order_by(payment.c.createdAt)
                )
                .mappings()
                .all()
            )

        data = AnalyticsData(
            journalEntries=tuple(
                JournalEntryData(
                    id=_stable_int(row.get("id")),
                    period=_text(row.get("period")),
                    postedOn=_date_text(row.get("posted_on")),
                    status=_text(row.get("status")),
                )
                for row in entry_rows
            ),
            journalLines=tuple(_line_from_row(row) for row in line_rows),
            purchaseOrders=tuple(
                PurchaseOrderData(
                    id=_stable_int(row.get("id")),
                    supplierId=_text(row.get("supplier_id")),
                    totalAmount=dec(row.get("total_amount")),
                    status=_text(row.get("status")),
                    orderDate=_date_text(row.get("order_date")),
                )
                for row in purchase_rows
            ),
            salesOrders=tuple(
                SalesOrderData(
                    id=_stable_int(row.get("id")),
                    customerId=_text(row.get("customer_name")),
                    totalAmount=dec(row.get("total_amount")),
                    status=_text(row.get("status")),
                    orderDate=_date_text(row.get("order_date")),
                )
                for row in sales_rows
            ),
            invoices=tuple(
                InvoiceData(
                    id=_stable_int(row.get("id")),
                    amount=dec(row.get("amount")),
                    status=_text(row.get("status")),
                    issuedOn=_date_text(row.get("issued_on")),
                )
                for row in invoice_rows
            ),
            inventoryItems=tuple(
                InventoryItemData(
                    id=_stable_int(row.get("id")),
                    sku=_text(row.get("sku")),
                    quantityOnHand=dec(row.get("quantity_on_hand")),
                    unitCost=dec(row.get("unit_cost")),
                    reorderLevel=dec(0),
                )
                for row in inventory_rows
            ),
            goodsReceipts=tuple(
                GoodsReceiptData(
                    id=_stable_int(row.get("id")),
                    purchaseOrderId=_stable_int(row.get("purchase_order_id")),
                    receivedOn=_date_text(row.get("received_on")),
                    quantity=dec(row.get("quantity")),
                )
                for row in receipt_rows
            ),
            payments=tuple(
                PaymentData(
                    id=_stable_int(row.get("id")),
                    invoiceId=_stable_int(row.get("invoice_id")),
                    amount=dec(row.get("amount")),
                    paidOn=_date_text(row.get("paid_on")),
                )
                for row in payment_rows
            ),
        )
        return data, "database"
    except Exception:
        return sample
