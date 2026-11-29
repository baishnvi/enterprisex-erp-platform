"""Typed request and response schemas for the finance service."""

from __future__ import annotations

import math
from decimal import Decimal
from typing import Annotated, Any, Generic, Literal, TypeVar

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field


def _as_json_decimal(value: Any) -> Decimal:
    """Accept JSON numbers (not booleans or numeric strings) as exact Decimals."""
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise ValueError("expected a JSON number")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("expected a finite number")
    result = value if isinstance(value, Decimal) else Decimal(str(value))
    if not result.is_finite():
        raise ValueError("expected a finite number")
    return result


JsonNumber = Annotated[Decimal, BeforeValidator(_as_json_decimal)]
NonNegativeAmount = Annotated[JsonNumber, Field(ge=Decimal("0"))]
PositiveAmount = Annotated[JsonNumber, Field(gt=Decimal("0"))]
RatePercent = Annotated[JsonNumber, Field(ge=Decimal("0"), le=Decimal("100"))]

StrictText = Annotated[str, Field(strict=True)]
NonEmptyText = Annotated[str, Field(strict=True, min_length=1)]
IsoDateText = Annotated[str, Field(strict=True, pattern=r"^\d{4}-\d{2}-\d{2}$")]
StrictBoolean = Annotated[bool, Field(strict=True)]

T = TypeVar("T")


class StrictModel(BaseModel):
    """Base model: reject unknown fields and keep payloads immutable."""

    model_config = ConfigDict(extra="forbid", frozen=True, validate_assignment=True)


# ----------------------------- Request models -----------------------------


class JournalLineIn(StrictModel):
    accountCode: StrictText
    accountName: StrictText | None = None
    debit: NonNegativeAmount
    credit: NonNegativeAmount
    description: StrictText | None = None


class ValidateJournalRequest(StrictModel):
    period: NonEmptyText
    lines: list[JournalLineIn]


class CalculateTaxRequest(StrictModel):
    amount: PositiveAmount
    taxRate: RatePercent
    inclusive: StrictBoolean = False


class JournalTotalsIn(StrictModel):
    debit: NonNegativeAmount
    credit: NonNegativeAmount


class ReconcileRequest(StrictModel):
    journalTotals: JournalTotalsIn
    invoiceTotal: NonNegativeAmount
    paymentTotal: NonNegativeAmount


class ExportEntryIn(StrictModel):
    date: IsoDateText
    accountCode: NonEmptyText
    description: StrictText | None = None
    debit: NonNegativeAmount
    credit: NonNegativeAmount


class ExportRequest(StrictModel):
    format: Literal["csv", "json", "xlsx-json"]
    period: NonEmptyText
    entries: list[ExportEntryIn]


# ----------------------------- Response models ----------------------------


class Meta(StrictModel):
    requestId: str


class Issue(StrictModel):
    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class MoneyTotals(StrictModel):
    debit: float
    credit: float


class ValidateJournalResult(StrictModel):
    valid: bool
    issues: list[Issue]
    totals: MoneyTotals


class TaxResult(StrictModel):
    base: float
    tax: float
    total: float
    taxRate: float


class ReconciliationResult(StrictModel):
    balanced: bool
    differences: dict[str, float]
    issues: list[Issue]


class ExportRow(StrictModel):
    date: str
    accountCode: str
    description: str
    debit: float
    credit: float


class ExportResult(StrictModel):
    filename: str
    contentType: str
    content: str | list[ExportRow]


class ReportLine(StrictModel):
    date: str
    accountCode: str
    accountName: str
    debit: float
    credit: float
    description: str


class ReportResult(StrictModel):
    period: str
    source: Literal["database", "sample"]
    valid: bool
    issues: list[Issue]
    totals: MoneyTotals
    lines: list[ReportLine]


class MetricPoint(StrictModel):
    label: str
    value: float


class MetricSeries(StrictModel):
    name: str
    points: list[MetricPoint]


class AnalyticsResult(StrictModel):
    source: Literal["database", "sample"]
    metrics: dict[str, int | float]
    series: list[MetricSeries]


class HealthResult(StrictModel):
    status: Literal["ok"]
    service: Literal["finance"]
    version: str


class SuccessEnvelope(StrictModel, Generic[T]):
    success: Literal[True] = True
    data: T
    meta: Meta


class ErrorBody(StrictModel):
    code: str
    message: str
    details: Any | None = None


class ErrorEnvelope(StrictModel):
    success: Literal[False] = False
    error: ErrorBody
    meta: Meta
