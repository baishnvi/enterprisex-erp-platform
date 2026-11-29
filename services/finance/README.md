# EnterpriseX Finance Service

A small FastAPI service for deterministic finance validation, tax calculation, reconciliation, exports, and consolidated analytics. Python 3.14 compatible; no compiled database drivers required (`pg8000` is pure Python).

## Install

```powershell
python -m pip install -r services/finance/requirements.txt
```

## Run

```powershell
uvicorn app.main:app --app-dir services/finance --reload --port 8100
```

Environment variables:

| Variable | Purpose | Default |
| --- | --- | --- |
| `FINANCE_DATABASE_URL` | SQLAlchemy URL for PostgreSQL reads | unset |
| `DATABASE_URL` | Fallback URL if `FINANCE_DATABASE_URL` is unset | unset |
| `FINANCE_DISABLE_DB` | `1`/`true`/`yes`/`on` forces bundled sample data without connecting | unset |

Default URL when neither database variable is set:

```text
postgresql://enterprisex:enterprisex@localhost:5432/enterprisex
```

`postgresql://` URLs are rewritten to `postgresql+pg8000://`. Every database call is wrapped; if the driver, host, tables, or query is unavailable, the service returns bundled synthetic sample data with `"source": "sample"` rather than a 500. `FINANCE_DISABLE_DB=1` makes that fallback explicit and performs no connection attempts.

## Response envelope

Success:

```json
{"success": true, "data": {}, "meta": {"requestId": "..."}}
```

Failure:

```json
{"success": false, "error": {"code": "VALIDATION_ERROR", "message": "...", "details": []}, "meta": {"requestId": "..."}}
```

Every response also carries the `X-Request-ID` header. CORS allows `http://localhost:3000` and `http://localhost:4000`.

## Endpoints

- `GET /health`
- `POST /finance/validate-journal`
- `POST /finance/calculate-tax`
- `POST /finance/reconcile`
- `POST /finance/export` (`csv`, `json`, `xlsx-json`)
- `GET /finance/reports/deterministic?period=FY2026-01`
- `GET /analytics/summary`
- `GET /analytics/procurement`
- `GET /analytics/sales`
- `GET /analytics/inventory`

All money calculations use `Decimal` with `ROUND_HALF_UP` to two decimals. Exports and reports are sorted deterministically. Analytics responses include named numeric metrics, named series with `label`/`value` points, and an honest `source` marker.

Database reads use SQLAlchemy Core against read-only projections: `journal_entry`, `journal_line`, `purchase_order`, `sales_order`, `invoice`, `inventory_item`, `goods_receipt`, and `payment`.

## Tests

```powershell
python -m pytest services/finance -q
```

Tests are fully offline and force `FINANCE_DISABLE_DB=1`; they never contact PostgreSQL or the network.
