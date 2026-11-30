from datetime import date, datetime, timedelta
import sqlite3
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.main import app
from app.models import InventoryItem, LoginAttempt


def login(client: TestClient) -> None:
    response = client.post("/api/v1/auth/login", json={"username": "test-owner", "password": "test-password"})
    assert response.status_code == 200


def test_authentication_and_protected_routes():
    with TestClient(app) as client:
        assert client.get("/api/v1/inventory").status_code == 401
        login(client)
        assert client.get("/api/v1/auth/me").json()["username"] == "test-owner"


def test_login_attempt_cleanup_removes_expired_rows():
    with SessionLocal() as db:
        db.add(LoginAttempt(key="expired:127.0.0.1", attempted_at=datetime.utcnow() - timedelta(minutes=16)))
        db.commit()
    with TestClient(app) as client:
        assert client.post("/api/v1/auth/login", json={"username": "missing-user", "password": "wrong"}).status_code == 401
    with SessionLocal() as db:
        assert db.query(LoginAttempt).filter_by(key="expired:127.0.0.1").count() == 0


def test_inventory_export_neutralizes_formula_cells():
    with TestClient(app) as client:
        login(client)
        item = client.post("/api/v1/inventory", json={"item_code": "=HYPERLINK(\"https://attacker.example\")", "purchase_date": "2026-11-10", "purchase_price_paise": 10000})
        assert item.status_code == 201
        export = client.get("/api/v1/inventory/export")
        assert export.status_code == 200
        assert "'=HYPERLINK(" in export.text


def test_daily_sales_duplicate_and_negative_validation():
    with TestClient(app) as client:
        login(client)
        payload = {"sale_date": "2026-11-19", "amount_paise": 125000}
        created = client.post("/api/v1/sales", json=payload)
        assert created.status_code == 201
        assert client.post("/api/v1/sales", json=payload).status_code == 409
        assert client.delete(f"/api/v1/sales/{created.json()['id']}").status_code == 204
        recreated = client.post("/api/v1/sales", json={**payload, "amount_paise": 150000})
        assert recreated.status_code == 201
        assert client.get("/api/v1/sales?month=2026-11").json() == [recreated.json()]
        assert client.post("/api/v1/sales", json={**payload, "sale_date": "2026-11-20", "amount_paise": -1}).status_code == 422


def test_sales_and_expense_history_and_archived_filters():
    with TestClient(app) as client:
        login(client)
        sale = client.post("/api/v1/sales", json={"sale_date": "2026-11-20", "amount_paise": 50000}).json()
        assert client.patch(f"/api/v1/sales/{sale['id']}", json={"sale_date": "2026-11-20", "amount_paise": 65000, "expected_version": sale["version"]}).status_code == 200
        update_entry = next(entry for entry in client.get(f"/api/v1/sales/{sale['id']}/history").json()["entries"] if entry["action"] == "UPDATE")
        assert update_entry["old_values"]["amount_paise"] == 50000
        assert client.delete(f"/api/v1/sales/{sale['id']}?expected_version=2").status_code == 204
        assert client.get("/api/v1/sales?month=2026-11").json() == []
        assert len(client.get("/api/v1/sales?month=2026-11&archived=true").json()) == 1

        expense = client.post("/api/v1/expenses", json={"expense_date": "2026-11-20", "category": "Transport", "description": "Delivery", "amount_paise": 25000}).json()
        assert len(client.get(f"/api/v1/expenses/{expense['id']}/history").json()["entries"]) == 1
        assert client.delete(f"/api/v1/expenses/{expense['id']}?expected_version={expense['version']}").status_code == 204
        assert client.get("/api/v1/expenses?archived=true").json()[0]["id"] == expense["id"]


def test_inventory_purchase_sale_return():
    with TestClient(app) as client:
        login(client)
        purchase = client.post("/api/v1/inventory", json={"item_code": " S H I R T-001 ", "purchase_date": "2026-11-01", "purchase_price_paise": 50000})
        assert purchase.status_code == 201
        item = purchase.json()
        assert item["item_code"] == "SHIRT-001"
        assert client.post("/api/v1/inventory", json={"item_code": "shirt-001", "purchase_date": "2026-11-02", "purchase_price_paise": 60000}).status_code == 409
        assert client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-10"}).status_code == 200
        assert client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-10"}).status_code == 409
        returned = client.post(f"/api/v1/inventory/{item['id']}/return", json={"return_date": "2026-11-15", "reason": "Customer return"})
        assert returned.status_code == 200
        assert returned.json()["current_status"] == "IN_STOCK"


def test_inventory_rejects_zero_purchase_price():
    with TestClient(app) as client:
        login(client)
        response = client.post("/api/v1/inventory", json={"item_code": "ZERO-PRICE", "purchase_date": "2026-11-01", "purchase_price_paise": 0})
        assert response.status_code == 422


def test_inventory_date_rules():
    with TestClient(app) as client:
        login(client)
        item = client.post("/api/v1/inventory", json={"item_code": "DATE-001", "purchase_date": "2026-11-10", "purchase_price_paise": 10000}).json()
        assert client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-01"}).status_code == 422
        future = (date.today() + timedelta(days=1)).isoformat()
        assert client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": future}).status_code == 422


def test_inventory_card_edit_updates_item():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "EDIT-001", "purchase_date": "2026-11-10", "purchase_price_paise": 10000}).json()
        blocked = client.patch(f"/api/v1/inventory/{created['id']}", json={"item_code": "EDIT-001", "purchase_date": "2026-11-09", "purchase_price_paise": 12500, "expected_version": created["version"]})
        assert blocked.status_code == 409
        updated = client.patch(f"/api/v1/inventory/{created['id']}", json={"item_code": "EDIT-001", "purchase_date": "2026-11-09", "purchase_price_paise": 12500, "expected_version": created["version"], "confirm_historical_correction": True})
        assert updated.status_code == 200
        assert updated.json()["purchase_price_paise"] == 12500


def test_inventory_archive_hides_item_and_preserves_history():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "ARCHIVE-001", "purchase_date": "2026-11-10", "purchase_price_paise": 10000}).json()
        response = client.delete(f"/api/v1/inventory/{created['id']}?expected_version={created['version']}")
        assert response.status_code == 204
        assert not any(item["item_code"] == "ARCHIVE-001" for item in client.get("/api/v1/inventory").json()["items"])
        history = client.get(f"/api/v1/inventory/{created['id']}/history")
        assert history.status_code == 200
        assert history.json()["entries"][0]["purchase_price_paise"] == 10000
        assert client.post("/api/v1/inventory", json={"item_code": "ARCHIVE-001", "purchase_date": "2026-11-11", "purchase_price_paise": 11000}).status_code == 409


def test_inventory_edit_rejects_archived_code():
    with TestClient(app) as client:
        login(client)
        archived = client.post("/api/v1/inventory", json={"item_code": "ARCHIVED-CODE", "purchase_date": "2026-11-10", "purchase_price_paise": 10000}).json()
        active = client.post("/api/v1/inventory", json={"item_code": "ACTIVE-CODE", "purchase_date": "2026-11-10", "purchase_price_paise": 10000}).json()
        assert client.delete(f"/api/v1/inventory/{archived['id']}?expected_version={archived['version']}").status_code == 204

        response = client.patch(
            f"/api/v1/inventory/{active['id']}",
            json={
                "item_code": " archived- code ",
                "purchase_date": "2026-11-10",
                "purchase_price_paise": 10000,
                "expected_version": active["version"],
            },
        )
        assert response.status_code == 409
        assert response.json()["detail"] == "Item code already exists"
        assert client.get("/api/v1/inventory").json()["items"][0]["item_code"] == "ACTIVE-CODE"


def test_inventory_code_unique_race_returns_conflict(monkeypatch: pytest.MonkeyPatch):
    with TestClient(app) as client:
        login(client)
        original_flush = Session.flush

        def fail_inventory_flush(self: Session, objects=None):
            if any(isinstance(item, InventoryItem) for item in (*self.new, *self.dirty)):
                raise IntegrityError(
                    "INSERT INTO inventory_items",
                    {},
                    sqlite3.IntegrityError("UNIQUE constraint failed: inventory_items.item_code_normalized"),
                )
            return original_flush(self, objects)

        monkeypatch.setattr(Session, "flush", fail_inventory_flush)
        create = client.post("/api/v1/inventory", json={"item_code": "RACE-CREATE", "purchase_date": "2026-11-10", "purchase_price_paise": 10000})
        assert create.status_code == 409
        assert create.json()["detail"] == "Item code already exists"

        monkeypatch.undo()
        item = client.post("/api/v1/inventory", json={"item_code": "RACE-EDIT", "purchase_date": "2026-11-10", "purchase_price_paise": 10000}).json()
        monkeypatch.setattr(Session, "flush", fail_inventory_flush)
        update = client.patch(
            f"/api/v1/inventory/{item['id']}",
            json={
                "item_code": "RACE-EDIT-NEW",
                "purchase_date": "2026-11-10",
                "purchase_price_paise": 10000,
                "expected_version": item["version"],
            },
        )
        assert update.status_code == 409
        assert update.json()["detail"] == "Item code already exists"


def test_archived_inventory_rejects_stock_actions():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "ARCHIVE-ACTIONS", "purchase_date": "2026-11-10", "purchase_price_paise": 10000}).json()
        assert client.delete(f"/api/v1/inventory/{created['id']}?expected_version={created['version']}").status_code == 204
        assert client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-11-11"}).status_code == 409
        assert client.post(f"/api/v1/inventory/{created['id']}/return", json={"return_date": "2026-11-11"}).status_code == 409
        assert client.post(f"/api/v1/inventory/{created['id']}/reverse-sale", json={"reversal_date": "2026-11-11", "reason": "Correction"}).status_code == 409


def test_archived_inventory_can_be_restored():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "RESTORE-001", "purchase_date": "2026-11-10", "purchase_price_paise": 10000}).json()
        assert client.delete(f"/api/v1/inventory/{created['id']}?expected_version={created['version']}").status_code == 204
        archived = client.get("/api/v1/inventory?archived=true").json()["items"]
        item = next(row for row in archived if row["item_code"] == "RESTORE-001")
        restored = client.post(f"/api/v1/inventory/{item['id']}/restore?expected_version={item['version']}")
        assert restored.status_code == 200
        assert restored.json()["archived_at"] is None
        assert any(row["item_code"] == "RESTORE-001" for row in client.get("/api/v1/inventory").json()["items"])
        assert not any(row["item_code"] == "RESTORE-001" for row in client.get("/api/v1/inventory?archived=true").json()["items"])


def test_sold_inventory_cannot_be_archived():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "SOLD-NO-ARCHIVE", "purchase_date": "2026-11-10", "purchase_price_paise": 10000}).json()
        sold = client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-11-11", "expected_version": created["version"]}).json()
        response = client.delete(f"/api/v1/inventory/{created['id']}?expected_version={sold['version']}")
        assert response.status_code == 409
        assert any(item["item_code"] == "SOLD-NO-ARCHIVE" for item in client.get("/api/v1/inventory?status=SOLD").json()["items"])


def test_inventory_history_preserves_original_and_correction_and_restates_report():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "HISTORY-EDIT-001", "purchase_date": "2026-10-01", "purchase_price_paise": 10000}).json()
        client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-10-10"})
        before = client.get("/api/v1/reports/dashboard?month=2026-10").json()
        assert before["cogs_paise"] == 10000
        updated = client.patch(f"/api/v1/inventory/{created['id']}", json={"item_code": "HISTORY-EDIT-001", "purchase_date": "2026-10-01", "purchase_price_paise": 12500, "expected_version": created["version"] + 1, "confirm_historical_correction": True})
        assert updated.status_code == 200
        after = client.get("/api/v1/reports/dashboard?month=2026-10").json()
        assert after["cogs_paise"] == 12500
        history = client.get(f"/api/v1/inventory/{created['id']}/history").json()["entries"]
        assert [entry["event_type"] for entry in history[:2]] == ["PURCHASED", "CORRECTION"]
        assert history[0]["purchase_price_paise"] == 10000
        assert history[1]["purchase_price_paise"] == 12500
        assert history[1]["previous_purchase_price_paise"] == 10000


def test_corrected_purchase_date_restates_stock_valuation_month():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "HISTORY-DATE-001", "purchase_date": "2026-10-10", "purchase_price_paise": 10000}).json()
        client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-10-20"})
        corrected = client.patch(f"/api/v1/inventory/{created['id']}", json={"item_code": "HISTORY-DATE-001", "purchase_date": "2026-09-15", "purchase_price_paise": 12000, "expected_version": created["version"] + 1, "confirm_historical_correction": True})
        assert corrected.status_code == 200
        september = client.get("/api/v1/reports/dashboard?month=2026-09").json()
        october = client.get("/api/v1/reports/dashboard?month=2026-10").json()
        assert september["purchases_paise"] == 12000
        assert september["closing_inventory_paise"] == 12000
        assert october["purchases_paise"] == 0
        assert october["cogs_paise"] == 12000


def test_future_purchase_date_is_rejected():
    with TestClient(app) as client:
        login(client)
        future = (date.today() + timedelta(days=1)).isoformat()
        response = client.post("/api/v1/inventory", json={"item_code": "FUTURE-001", "purchase_date": future, "purchase_price_paise": 10000})
        assert response.status_code == 422


def test_recurring_expense_requires_month_start():
    with TestClient(app) as client:
        login(client)
        response = client.post("/api/v1/recurring-expenses", json={"expense_name": "Rent", "amount_paise": 10000, "effective_start_month": "2026-11-02"})
        assert response.status_code == 422


def test_inventory_search_and_cursor_pagination():
    with TestClient(app) as client:
        login(client)
        for index in range(27):
            response = client.post("/api/v1/inventory", json={"item_code": f"ABC-{index:03d}", "purchase_date": "2026-11-01", "purchase_price_paise": 10000})
            assert response.status_code == 201
        first = client.get("/api/v1/inventory?search=bc-&limit=25")
        assert first.status_code == 200
        first_page = first.json()
        assert len(first_page["items"]) == 25
        assert first_page["has_more"] is True
        second = client.get(f"/api/v1/inventory?search=B%20C-&limit=25&cursor={first_page['next_cursor']}")
        assert len(second.json()["items"]) == 2
        assert {item["item_code"] for item in second.json()["items"]} == {f"ABC-{index:03d}" for index in range(27)} - {item["item_code"] for item in first_page["items"]}


def test_inventory_import_preview_and_commit_share_validation():
    with TestClient(app) as client:
        login(client)
        decimal_csv = b"item_code,purchase_date,purchase_price_paise,status,sold_date\nDECIMAL-001,2026-11-01,125.5,IN_STOCK,\n"
        preview = client.post("/api/v1/inventory/import/preview", files={"file": ("inventory.csv", decimal_csv, "text/csv")})
        assert preview.status_code == 200
        assert preview.json()["ready"] is False
        assert "integer purchase_price_paise" in preview.json()["errors"][0]["message"]
        commit = client.post("/api/v1/inventory/import/commit", json={"filename": "inventory.csv", "rows": [{"item_code": "DECIMAL-001", "purchase_date": "2026-11-01", "purchase_price_paise": "125.5", "status": "IN_STOCK", "sold_date": ""}]})
        assert commit.status_code == 422
        assert client.get("/api/v1/inventory").json()["items"] == []

        valid_csv = b"item_code,purchase_date,purchase_price_paise,status,sold_date\nVALID-001,2026-11-01,12500,IN_STOCK,\n"
        valid_preview = client.post("/api/v1/inventory/import/preview", files={"file": ("inventory.csv", valid_csv, "text/csv")})
        assert valid_preview.json()["ready"] is True
        valid_commit = client.post("/api/v1/inventory/import/commit", json={"filename": "inventory.csv", "rows": valid_preview.json()["rows"]})
        assert valid_commit.status_code == 200
        assert valid_commit.json()["committed_rows"] == 1


def test_expenses_and_dashboard_include_manual_expense_totals():
    with TestClient(app) as client:
        login(client)
        assert client.post("/api/v1/recurring-expenses", json={"expense_name": "Rent", "category": "Rent", "amount_paise": 1500000, "effective_start_month": "2026-11-01"}).status_code == 201
        assert client.post("/api/v1/expenses", json={"expense_date": "2026-11-19", "category": "Transport", "description": "Delivery", "amount_paise": 25000}).status_code == 201
        assert client.get("/api/v1/recurring-expenses").status_code == 200
        dashboard = client.get("/api/v1/reports/dashboard?month=2026-11").json()
        assert dashboard["other_expenses_paise"] == 25000
        assert dashboard["net_operating_profit_paise"] == -25000


def test_dashboard_cogs_and_inventory_value():
    with TestClient(app) as client:
        login(client)
        item = client.post("/api/v1/inventory", json={"item_code": "REPORT-001", "purchase_date": "2026-11-01", "purchase_price_paise": 70000}).json()
        client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-12"})
        dashboard = client.get("/api/v1/reports/dashboard?month=2026-11").json()
        assert dashboard["cogs_paise"] == 70000
        assert dashboard["closing_inventory_paise"] == 0


def test_dashboard_ageing_uses_new_90_day_buckets_at_boundaries():
    with TestClient(app) as client:
        login(client)
        month_end = date(2026, 11, 30)
        for index, days in enumerate((0, 90, 91, 180, 181, 270, 271)):
            response = client.post(
                "/api/v1/inventory",
                json={
                    "item_code": f"AGE-{index}",
                    "purchase_date": (month_end - timedelta(days=days)).isoformat(),
                    "purchase_price_paise": 10000 + index,
                },
            )
            assert response.status_code == 201

        ageing = client.get("/api/v1/reports/dashboard?month=2026-11").json()["ageing_buckets"]
        assert [item["bucket"] for item in ageing] == ["0_90", "91_180", "181_270", "271_plus"]
        assert [item["item_count"] for item in ageing] == [2, 2, 2, 1]


def test_dashboard_closing_inventory_uses_selected_month_end():
    with TestClient(app) as client:
        login(client)
        item = client.post("/api/v1/inventory", json={"item_code": "HISTORY-001", "purchase_date": "2026-10-01", "purchase_price_paise": 45000}).json()
        client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-02"})
        october = client.get("/api/v1/reports/dashboard?month=2026-10").json()
        november = client.get("/api/v1/reports/dashboard?month=2026-11").json()
        assert october["closing_inventory_paise"] == 45000
        assert november["closing_inventory_paise"] == 0


def test_legacy_recurring_expense_does_not_affect_reports():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/recurring-expenses", json={"expense_name": "Rent", "amount_paise": 10000, "effective_start_month": "2026-11-01"})
        assert created.status_code == 201
        paused = client.post(f"/api/v1/recurring-expenses/{created.json()['id']}/pause", json={"pause_from_month": "2026-12-01"})
        assert paused.status_code == 200
        assert paused.json()["is_active"] is False
        assert paused.json()["paused_from_month"] == "2026-12-01"
        november = client.get("/api/v1/reports/dashboard?month=2026-11").json()
        december = client.get("/api/v1/reports/dashboard?month=2026-12").json()
        assert november["recurring_expenses_paise"] == 0
        assert december["recurring_expenses_paise"] == 0


def test_legacy_recurring_expense_history_is_preserved_but_not_reported():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/recurring-expenses", json={"expense_name": "Rent", "amount_paise": 10000, "effective_start_month": "2026-10-01"}).json()
        paused = client.post(f"/api/v1/recurring-expenses/{created['id']}/pause", json={"pause_from_month": "2026-11-01"}).json()
        resumed = client.post(f"/api/v1/recurring-expenses/{created['id']}/resume")
        assert resumed.status_code == 200
        assert resumed.json()["is_active"] is True
        assert resumed.json()["paused_from_month"] == "2026-11-01"
        assert resumed.json()["resumed_from_month"] == "2026-11-01"
        assert client.get("/api/v1/reports/dashboard?month=2026-10").json()["recurring_expenses_paise"] == 0
        assert client.get("/api/v1/reports/dashboard?month=2026-11").json()["recurring_expenses_paise"] == 0


def test_legacy_recurring_expense_versions_do_not_affect_reports():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/recurring-expenses", json={"expense_name": "Salary", "amount_paise": 10000, "effective_start_month": "2026-11-01"}).json()
        edited = client.patch(f"/api/v1/recurring-expenses/{created['id']}", json={"expense_name": "Salary", "amount_paise": 15000, "effective_start_month": "2026-12-01"})
        assert edited.status_code == 200
        assert client.get("/api/v1/reports/dashboard?month=2026-11").json()["recurring_expenses_paise"] == 0
        assert client.get("/api/v1/reports/dashboard?month=2026-12").json()["recurring_expenses_paise"] == 0

