"""Offline API tests: no database, no network, no external services."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import app  # noqa: E402


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("FINANCE_DISABLE_DB", "1")
    with TestClient(app) as test_client:
        yield test_client


def _data(response) -> dict:
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["success"] is True
    assert body["meta"]["requestId"]
    return body["data"]


def test_health_envelope_and_request_id(client: TestClient) -> None:
    response = client.get("/health")
    body = response.json()

    assert response.status_code == 200
    assert response.headers["X-Request-ID"] == body["meta"]["requestId"]
    assert body["success"] is True
    assert body["data"] == {
        "status": "ok",
        "service": "finance",
        "version": "1.0.0",
    }


def test_validation_error_uses_failure_envelope(client: TestClient) -> None:
    response = client.post(
        "/finance/calculate-tax",
        json={"amount": -1, "taxRate": 10},
    )
    body = response.json()

    assert response.status_code == 422
    assert body["success"] is False
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["error"]["message"]
    assert isinstance(body["error"]["details"], list)
    assert body["meta"]["requestId"]


def test_validate_journal_success(client: TestClient) -> None:
    result = _data(
        client.post(
            "/finance/validate-journal",
            json={
                "period": "FY2026-01",
                "lines": [
                    {
                        "accountCode": "1000",
                        "accountName": "Cash",
                        "debit": 100,
                        "credit": 0,
                    },
                    {
                        "accountCode": "4000",
                        "accountName": "Revenue",
                        "debit": 0,
                        "credit": 100,
                    },
                ],
            },
        )
    )

    assert result["valid"] is True
    assert result["issues"] == []
    assert result["totals"] == {"debit": 100.0, "credit": 100.0}


def test_validate_journal_reports_imbalance_and_rule_issues(client: TestClient) -> None:
    result = _data(
        client.post(
            "/finance/validate-journal",
            json={
                "period": "FY2026-01",
                "lines": [
                    {"accountCode": "", "debit": 100.5, "credit": 5},
                    {"accountCode": "4000", "debit": 0, "credit": 90},
                ],
            },
        )
    )

    codes = {issue["code"] for issue in result["issues"]}
    assert result["valid"] is False
    assert {"MISSING_ACCOUNT_CODE", "DUAL_SIDED_LINE", "UNBALANCED"} <= codes
    assert result["totals"] == {"debit": 100.5, "credit": 95.0}


def test_calculate_tax_exclusive_and_inclusive(client: TestClient) -> None:
    exclusive = _data(
        client.post(
            "/finance/calculate-tax",
            json={"amount": 100, "taxRate": 8.25, "inclusive": False},
        )
    )
    inclusive = _data(
        client.post(
            "/finance/calculate-tax",
            json={"amount": 108, "taxRate": 8, "inclusive": True},
        )
    )

    assert exclusive == {
        "base": 100.0,
        "tax": 8.25,
        "total": 108.25,
        "taxRate": 8.25,
    }
    assert inclusive == {
        "base": 100.0,
        "tax": 8.0,
        "total": 108.0,
        "taxRate": 8.0,
    }


def test_reconcile_balanced_and_unbalanced(client: TestClient) -> None:
    balanced = _data(
        client.post(
            "/finance/reconcile",
            json={
                "journalTotals": {"debit": 1000, "credit": 1000},
                "invoiceTotal": 1000,
                "paymentTotal": 1000,
            },
        )
    )
    unbalanced = _data(
        client.post(
            "/finance/reconcile",
            json={
                "journalTotals": {"debit": 1000, "credit": 900},
                "invoiceTotal": 1000,
                "paymentTotal": 500,
            },
        )
    )

    assert balanced["balanced"] is True
    assert balanced["issues"] == []
    assert balanced["differences"] == {
        "journalDebitMinusCredit": 0.0,
        "invoiceMinusJournalDebit": 0.0,
        "paymentMinusInvoice": 0.0,
    }

    assert unbalanced["balanced"] is False
    assert unbalanced["differences"] == {
        "journalDebitMinusCredit": 100.0,
        "invoiceMinusJournalDebit": 0.0,
        "paymentMinusInvoice": -500.0,
    }
    assert {item["code"] for item in unbalanced["issues"]} == {
        "UNBALANCED_JOURNAL",
        "PAYMENT_TOTAL_MISMATCH",
    }


def test_export_csv_is_deterministic(client: TestClient) -> None:
    payload = {
        "format": "csv",
        "period": "FY2026-01",
        "entries": [
            {
                "date": "2026-01-02",
                "accountCode": "4000",
                "description": "Revenue",
                "debit": 0,
                "credit": 50,
            },
            {
                "date": "2026-01-01",
                "accountCode": "1000",
                "description": "Cash",
                "debit": 50,
                "credit": 0,
            },
        ],
    }

    first = _data(client.post("/finance/export", json=payload))
    second = _data(client.post("/finance/export", json=payload))

    assert first == second
    assert first["filename"] == "finance-FY2026-01-csv.csv"
    assert first["contentType"] == "text/csv; charset=utf-8"
    assert first["content"] == (
        "date,accountCode,description,debit,credit\n"
        "2026-01-01,1000,Cash,50.00,0.00\n"
        "2026-01-02,4000,Revenue,0.00,50.00\n"
    )


def test_export_json_and_xlsx_json_are_deterministic(client: TestClient) -> None:
    payload = {
        "format": "json",
        "period": "FY2026/01",
        "entries": [
            {
                "date": "2026-01-02",
                "accountCode": "4000",
                "description": "Revenue",
                "debit": 0,
                "credit": 50,
            },
            {
                "date": "2026-01-01",
                "accountCode": "1000",
                "description": "Cash",
                "debit": 50,
                "credit": 0,
            },
        ],
    }

    json_result = _data(client.post("/finance/export", json=payload))
    rows = json.loads(json_result["content"])

    assert json_result["filename"] == "finance-FY2026-01-json.json"
    assert rows == [
        {
            "date": "2026-01-01",
            "accountCode": "1000",
            "description": "Cash",
            "debit": 50.0,
            "credit": 0.0,
        },
        {
            "date": "2026-01-02",
            "accountCode": "4000",
            "description": "Revenue",
            "debit": 0.0,
            "credit": 50.0,
        },
    ]

    xlsx_payload = {**payload, "format": "xlsx-json"}
    xlsx_result = _data(client.post("/finance/export", json=xlsx_payload))

    assert xlsx_result["contentType"] == "application/json; charset=utf-8"
    assert xlsx_result["content"] == rows


def test_deterministic_report_falls_back_to_sample_without_db(client: TestClient) -> None:
    first = _data(client.get("/finance/reports/deterministic?period=FY2026-01"))
    second = _data(client.get("/finance/reports/deterministic?period=FY2026-01"))

    assert first == second
    assert first["source"] == "sample"
    assert first["period"] == "FY2026-01"
    assert first["valid"] is True
    assert len(first["lines"]) == 4
    assert first["totals"] == {"debit": 14500.0, "credit": 14500.0}


def test_analytics_summary_shape_and_source(client: TestClient) -> None:
    result = _data(client.get("/analytics/summary"))

    assert result["source"] == "sample"
    assert result["metrics"]["journalLineCount"] == 4
    assert result["metrics"]["invoiceTotal"] == 9200.0
    assert result["metrics"]["paymentTotal"] == 7200.0
    assert result["metrics"]["inventoryValue"] == 3590.0
    assert {series["name"] for series in result["series"]} >= {
        "journalTotals",
        "receivables",
        "orderValue",
    }
    for series in result["series"]:
        assert series["points"]
        for point in series["points"]:
            assert set(point) == {"label", "value"}
            assert isinstance(point["value"], (int, float))


def test_other_analytics_endpoints_are_typed_and_offline(client: TestClient) -> None:
    for path in ("/analytics/procurement", "/analytics/sales", "/analytics/inventory"):
        result = _data(client.get(path))
        assert result["source"] == "sample"
        assert result["metrics"]
        assert result["series"]
