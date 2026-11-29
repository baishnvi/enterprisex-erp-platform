"""FastAPI application for finance validation, processing and analytics."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import db, service
from .schemas import (
    AnalyticsResult,
    CalculateTaxRequest,
    ErrorEnvelope,
    ExportRequest,
    ExportResult,
    HealthResult,
    ReconcileRequest,
    ReconciliationResult,
    ReportResult,
    SuccessEnvelope,
    TaxResult,
    ValidateJournalRequest,
    ValidateJournalResult,
)

SERVICE_VERSION = "1.0.0"

app = FastAPI(
    title="EnterpriseX Finance Service",
    version=SERVICE_VERSION,
    description="Deterministic finance processing and consolidated analytics.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:4000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def request_id_middleware(request: Request, call_next: Any) -> Any:
    request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
    request.state.request_id = request_id
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    return response


def _request_id(request: Request) -> str:
    return getattr(request.state, "request_id", "unknown")


def _success(data: Any, request: Request) -> dict[str, Any]:
    return {"success": True, "data": data, "meta": {"requestId": _request_id(request)}}


def _error(
    request: Request,
    status_code: int,
    code: str,
    message: str,
    details: Any | None = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "success": False,
            "error": {"code": code, "message": message, "details": details},
            "meta": {"requestId": _request_id(request)},
        },
    )


@app.exception_handler(service.FinanceBusinessError)
async def finance_business_error_handler(
    request: Request, exc: service.FinanceBusinessError
) -> JSONResponse:
    return _error(request, exc.status_code, exc.code, exc.message, exc.details)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    details: list[dict[str, Any]] = []
    for raw_error in exc.errors():
        cleaned = {key: value for key, value in raw_error.items() if key != "url"}
        context = cleaned.get("ctx")
        if isinstance(context, dict):
            cleaned["ctx"] = {key: str(value) for key, value in context.items()}
        details.append(cleaned)
    return _error(
        request,
        422,
        "VALIDATION_ERROR",
        "Request validation failed.",
        details,
    )


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(
    request: Request, exc: StarletteHTTPException
) -> JSONResponse:
    code = "NOT_FOUND" if exc.status_code == 404 else "HTTP_ERROR"
    return _error(request, exc.status_code, code, str(exc.detail))


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exc: Exception) -> JSONResponse:
    return _error(
        request,
        500,
        "INTERNAL_ERROR",
        "The finance service could not process the request.",
    )


@app.get("/health", response_model=SuccessEnvelope[HealthResult])
def health(request: Request) -> dict[str, Any]:
    return _success(
        {"status": "ok", "service": "finance", "version": SERVICE_VERSION},
        request,
    )


@app.post(
    "/finance/validate-journal",
    response_model=SuccessEnvelope[ValidateJournalResult],
)
def validate_journal_endpoint(
    request: Request, payload: ValidateJournalRequest
) -> dict[str, Any]:
    return _success(service.validate_journal(payload), request)


@app.post(
    "/finance/calculate-tax",
    response_model=SuccessEnvelope[TaxResult],
)
def calculate_tax_endpoint(
    request: Request, payload: CalculateTaxRequest
) -> dict[str, Any]:
    return _success(service.calculate_tax(payload), request)


@app.post(
    "/finance/reconcile",
    response_model=SuccessEnvelope[ReconciliationResult],
)
def reconcile_endpoint(
    request: Request, payload: ReconcileRequest
) -> dict[str, Any]:
    return _success(service.reconcile(payload), request)


@app.post(
    "/finance/export",
    response_model=SuccessEnvelope[ExportResult],
)
def export_endpoint(request: Request, payload: ExportRequest) -> dict[str, Any]:
    return _success(service.export_entries(payload), request)


@app.get(
    "/finance/reports/deterministic",
    response_model=SuccessEnvelope[ReportResult],
)
def deterministic_report_endpoint(
    request: Request,
    period: str = Query(default="FY2026-01", min_length=1),
) -> dict[str, Any]:
    lines, source = db.fetch_report_data(period)
    return _success(service.build_report(period, lines, source), request)


@app.get(
    "/analytics/summary",
    response_model=SuccessEnvelope[AnalyticsResult],
)
def analytics_summary(request: Request) -> dict[str, Any]:
    data, source = db.fetch_analytics()
    return _success(service.build_analytics_summary(data, source), request)


@app.get(
    "/analytics/procurement",
    response_model=SuccessEnvelope[AnalyticsResult],
)
def analytics_procurement(request: Request) -> dict[str, Any]:
    data, source = db.fetch_analytics()
    return _success(service.build_analytics_procurement(data, source), request)


@app.get(
    "/analytics/sales",
    response_model=SuccessEnvelope[AnalyticsResult],
)
def analytics_sales(request: Request) -> dict[str, Any]:
    data, source = db.fetch_analytics()
    return _success(service.build_analytics_sales(data, source), request)


@app.get(
    "/analytics/inventory",
    response_model=SuccessEnvelope[AnalyticsResult],
)
def analytics_inventory(request: Request) -> dict[str, Any]:
    data, source = db.fetch_analytics()
    return _success(service.build_analytics_inventory(data, source), request)
