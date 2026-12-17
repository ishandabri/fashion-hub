from datetime import date, datetime, timedelta
from concurrent.futures import ThreadPoolExecutor
import sqlite3
from threading import Barrier
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.main import app
from app.models import EventType, InventoryEvent, InventoryItem, LoginAttempt, SessionRecord


def login(client: TestClient) -> None:
    response = client.post("/api/v1/auth/login", json={"username": "test-owner", "password": "test-password"})
    assert response.status_code == 200


def test_authentication_and_protected_routes():
    with TestClient(app) as client:
        assert client.get("/api/v1/inventory").status_code == 401
        login(client)
        assert client.get("/api/v1/auth/me").json()["username"] == "test-owner"


def test_login_uses_one_year_session_and_cookie_expiry():
    with TestClient(app) as client:
        response = client.post("/api/v1/auth/login", json={"username": "test-owner", "password": "test-password"})
        assert response.status_code == 200
        cookies = response.headers.get_list("set-cookie")
        assert any("store_session=" in cookie and "Max-Age=31536000" in cookie for cookie in cookies)
        assert any("csrf_token=" in cookie and "Max-Age=31536000" in cookie for cookie in cookies)

    with SessionLocal() as db:
        session = db.query(SessionRecord).order_by(SessionRecord.expires_at.desc()).first()
        assert session is not None
        remaining = session.expires_at - datetime.utcnow()
        assert timedelta(days=364, hours=23) < remaining <= timedelta(days=365)


def test_login_attempt_cleanup_removes_expired_rows():
    with SessionLocal() as db:
        db.add(LoginAttempt(key="expired:127.0.0.1", attempted_at=datetime.utcnow() - timedelta(minutes=16)))
        db.commit()
    with TestClient(app) as client:
        assert client.post("/api/v1/auth/login", json={"username": "missing-user", "password": "wrong"}).status_code == 401
    with SessionLocal() as db:
        assert db.query(LoginAttempt).filter_by(key="expired:127.0.0.1").count() == 0


def test_inventory_export_route_removed():
    with TestClient(app) as client:
        login(client)
        assert client.get("/api/v1/inventory/export").status_code in {404, 405}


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


def test_inventory_purchase_sale_reverse():
    with TestClient(app) as client:
        login(client)
        purchase = client.post("/api/v1/inventory", json={"item_code": " S H I R T-001 ", "purchase_date": "2026-11-01", "purchase_price_paise": 50000})
        assert purchase.status_code == 201
        item = purchase.json()
        assert item["item_code"] == "SHIRT-001"
        assert client.post("/api/v1/inventory", json={"item_code": "shirt-001", "purchase_date": "2026-11-02", "purchase_price_paise": 60000}).status_code == 409
        sold = client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-10", "expected_version": item["version"]})
        assert sold.status_code == 200
        assert sold.json()["sale_date"] == "2026-11-10"
        assert client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-10", "expected_version": item["version"]}).status_code == 409
        assert client.post(f"/api/v1/inventory/{item['id']}/reverse-sale", json={"reversal_date": "2026-11-15", "reason": "   ", "expected_version": sold.json()["version"]}).status_code == 422
        reversed_sale = client.post(f"/api/v1/inventory/{item['id']}/reverse-sale", json={"reversal_date": "2026-11-15", "reason": "Customer requested reversal", "expected_version": sold.json()["version"]})
        assert reversed_sale.status_code == 200
        assert reversed_sale.json()["current_status"] == "IN_STOCK"


def test_competing_sale_and_reverse_requests_are_atomic_and_preserve_history():
    with TestClient(app) as first, TestClient(app) as second:
        login(first)
        login(second)
        item = first.post("/api/v1/inventory", json={"item_code": "ATOMIC-001", "purchase_date": "2026-11-01", "purchase_price_paise": 50000}).json()
        sale_payload = {"sold_date": "2026-11-10", "expected_version": item["version"]}
        barrier = Barrier(2)
        def submit_sale(client):
            barrier.wait()
            return client.post(f"/api/v1/inventory/{item['id']}/sell", json=sale_payload)
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(submit_sale, (first, second)))
        assert sorted(response.status_code for response in responses) == [200, 409]
        history = first.get(f"/api/v1/inventory/{item['id']}/history").json()["entries"]
        assert [entry["event_type"] for entry in history].count("SOLD") == 1
        sold = next(response.json() for response in responses if response.status_code == 200)
        reverse_payload = {"reversal_date": "2026-11-15", "reason": "Customer return", "expected_version": sold["version"]}
        barrier = Barrier(2)
        def submit_reverse(client):
            barrier.wait()
            return client.post(f"/api/v1/inventory/{item['id']}/reverse-sale", json=reverse_payload)
        with ThreadPoolExecutor(max_workers=2) as pool:
            reverse_responses = list(pool.map(submit_reverse, (first, second)))
        assert sorted(response.status_code for response in reverse_responses) == [200, 409]
        history = first.get(f"/api/v1/inventory/{item['id']}/history").json()["entries"]
        assert [entry["event_type"] for entry in history].count("SOLD") == 1
        assert [entry["event_type"] for entry in history].count("SALE_REVERSED") == 1


def test_stale_sale_and_reversal_requests_do_not_append_events():
    with TestClient(app) as client:
        login(client)
        item = client.post("/api/v1/inventory", json={"item_code": "STALE-ACTION-001", "purchase_date": "2026-11-01", "purchase_price_paise": 50000}).json()
        assert client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-10"}).status_code == 422
        history_before = client.get(f"/api/v1/inventory/{item['id']}/history").json()["entries"]
        stale_sale = client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-10", "expected_version": item["version"] + 1})
        assert stale_sale.status_code == 409
        assert client.get(f"/api/v1/inventory/{item['id']}/history").json()["entries"] == history_before

        sold = client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-10", "expected_version": item["version"]}).json()
        stale_reverse = client.post(f"/api/v1/inventory/{item['id']}/reverse-sale", json={"reversal_date": "2026-11-15", "reason": "Return", "expected_version": item["version"]})
        assert stale_reverse.status_code == 409
        history_after_sale = client.get(f"/api/v1/inventory/{item['id']}/history").json()["entries"]
        assert [entry["event_type"] for entry in history_after_sale].count("SALE_REVERSED") == 0
        assert client.post(f"/api/v1/inventory/{item['id']}/reverse-sale", json={"reversal_date": "2026-11-15", "reason": "Return", "expected_version": sold["version"]}).status_code == 200


def test_inventory_rejects_zero_purchase_price():
    with TestClient(app) as client:
        login(client)
        response = client.post("/api/v1/inventory", json={"item_code": "ZERO-PRICE", "purchase_date": "2026-11-01", "purchase_price_paise": 0})
        assert response.status_code == 422


def test_inventory_date_rules():
    with TestClient(app) as client:
        login(client)
        item = client.post("/api/v1/inventory", json={"item_code": "DATE-001", "purchase_date": "2026-11-10", "purchase_price_paise": 10000}).json()
        assert client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-01", "expected_version": item["version"]}).status_code == 422
        future = (date.today() + timedelta(days=1)).isoformat()
        assert client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": future, "expected_version": item["version"]}).status_code == 422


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


def test_inventory_history_includes_archive_restore_and_clears_sale_date_after_reversal():
    with TestClient(app) as client:
        login(client)
        item = client.post("/api/v1/inventory", json={"item_code": "HISTORY-STATE-001", "purchase_date": "2026-11-01", "purchase_price_paise": 10000}).json()
        sold = client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-10", "expected_version": item["version"]}).json()
        reversed_item = client.post(f"/api/v1/inventory/{item['id']}/reverse-sale", json={"reversal_date": "2026-11-15", "reason": "Customer return", "expected_version": sold["version"]}).json()
        assert client.get(f"/api/v1/inventory?search=HISTORY-STATE-001").json()["items"][0]["sale_date"] is None
        assert client.delete(f"/api/v1/inventory/{item['id']}?expected_version={reversed_item['version']}").status_code == 204
        archived = client.get("/api/v1/inventory?archived=true").json()["items"][0]
        restored = client.post(f"/api/v1/inventory/{item['id']}/restore?expected_version={archived['version']}").json()
        history = client.get(f"/api/v1/inventory/{item['id']}/history").json()["entries"]
        assert [entry["event_type"] for entry in history] == ["PURCHASED", "SOLD", "SALE_REVERSED", "ARCHIVE", "RESTORE"]
        assert history[-2]["event_date"] is None
        assert history[-1]["event_date"] is None
        assert restored["archived_at"] is None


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
        original_execute = Session.execute
        def fail_inventory_update(self: Session, statement, *args, **kwargs):
            if getattr(getattr(statement, "table", None), "name", None) == InventoryItem.__table__.name:
                raise IntegrityError(
                    "UPDATE inventory_items",
                    {},
                    sqlite3.IntegrityError("UNIQUE constraint failed: inventory_items.item_code_normalized"),
                )
            return original_execute(self, statement, *args, **kwargs)
        monkeypatch.setattr(Session, "execute", fail_inventory_update)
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
        assert client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-11-11", "expected_version": created["version"]}).status_code == 409
        assert client.post(f"/api/v1/inventory/{created['id']}/reverse-sale", json={"reversal_date": "2026-11-11", "reason": "Correction", "expected_version": created["version"]}).status_code == 409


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
        client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-10-10", "expected_version": created["version"]})
        before = client.get("/api/v1/reports/dashboard?month=2026-10").json()
        assert before["cogs_paise"] == 10000
        updated = client.patch(f"/api/v1/inventory/{created['id']}", json={"item_code": "HISTORY-EDIT-001", "purchase_date": "2026-10-01", "purchase_price_paise": 12500, "expected_version": created["version"] + 1, "confirm_historical_correction": True})
        assert updated.status_code == 200
        after = client.get("/api/v1/reports/dashboard?month=2026-10").json()
        assert after["cogs_paise"] == 12500
        history = client.get(f"/api/v1/inventory/{created['id']}/history").json()["entries"]
        assert history[0]["event_type"] == "PURCHASED"
        correction = next(entry for entry in history if entry["event_type"] == "CORRECTION")
        assert history[0]["purchase_price_paise"] == 10000
        assert correction["purchase_price_paise"] == 12500
        assert correction["previous_purchase_price_paise"] == 10000


def test_sold_inventory_history_and_corrections_use_effective_sale_date():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "SALE-HISTORY-001", "purchase_date": "2026-09-01", "purchase_price_paise": 10000}).json()
        sold = client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-10-10", "expected_version": created["version"]}).json()
        updated = client.patch(f"/api/v1/inventory/{created['id']}", json={"item_code": "SALE-HISTORY-002", "purchase_date": "2026-09-02", "purchase_price_paise": 12000, "sale_date": "2026-09-20", "expected_version": sold["version"], "confirm_historical_correction": True})
        assert updated.status_code == 200
        assert client.get("/api/v1/inventory?status=SOLD").json()["items"][0]["sale_date"] == "2026-09-20"
        history = client.get(f"/api/v1/inventory/{created['id']}/history").json()["entries"]
        assert {entry["event_type"] for entry in history} == {"PURCHASED", "SOLD", "CORRECTION", "SALE_DATE_CORRECTION"}
        sale_correction = next(entry for entry in history if entry["event_type"] == "SALE_DATE_CORRECTION")
        assert sale_correction["previous_sale_date"] == "2026-10-10"
        assert sale_correction["sale_date"] == "2026-09-20"
        assert client.get("/api/v1/reports/dashboard?month=2026-09").json()["cogs_paise"] == 12000
        assert client.get("/api/v1/reports/dashboard?month=2026-10").json()["cogs_paise"] == 0

        corrected = client.patch(f"/api/v1/inventory/{created['id']}", json={"item_code": "SALE-HISTORY-002", "purchase_date": "2026-09-02", "purchase_price_paise": 12000, "sale_date": "2026-10-10", "expected_version": updated.json()["version"], "confirm_historical_correction": True})
        assert corrected.status_code == 200
        assert client.get("/api/v1/reports/dashboard?month=2026-10").json()["cogs_paise"] == 12000


def test_sold_inventory_uses_latest_sale_and_paginates_by_effective_date():
    with TestClient(app) as client:
        login(client)
        created_items = []
        for index in range(27):
            purchase_date = (date(2026, 10, 1) - timedelta(days=index)).isoformat()
            item = client.post("/api/v1/inventory", json={"item_code": f"SOLD-PAGE-{index:02d}", "purchase_date": purchase_date, "purchase_price_paise": 10000}).json()
            sold_date = "2026-11-10" if index in (1, 2) else (date(2026, 10, 1) + timedelta(days=index)).isoformat()
            sold = client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": sold_date, "expected_version": item["version"]}).json()
            created_items.append((item, sold))

        # Create a second sale for one item and leave a correction attached to its earlier sale.
        item, sold = created_items[0]
        reversed_item = client.post(f"/api/v1/inventory/{item['id']}/reverse-sale", json={"reversal_date": "2026-11-11", "reason": "Resale", "expected_version": sold["version"]}).json()
        resold = client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-20", "expected_version": reversed_item["version"]}).json()
        with SessionLocal() as db:
            old_sale = db.query(InventoryEvent).filter_by(inventory_item_id=UUID(item["id"]), event_type=EventType.SOLD).order_by(InventoryEvent.created_at, InventoryEvent.id).first()
            db.add(InventoryEvent(inventory_item_id=UUID(item["id"]), event_type=EventType.SALE_DATE_CORRECTION, event_date=date(2026, 12, 1), reference_event_id=old_sale.id))
            db.commit()

        assert client.get("/api/v1/inventory?status=SOLD&sold_from=2026-11-19").json()["items"][0]["sale_date"] == "2026-11-20"
        assert client.get("/api/v1/inventory?status=SOLD&sold_from=2026-12-01").json()["items"] == []
        first = client.get("/api/v1/inventory?status=SOLD&limit=25").json()
        second = client.get(f"/api/v1/inventory?status=SOLD&limit=25&cursor={first['next_cursor']}").json()
        all_rows = first["items"] + second["items"]
        assert first["has_more"] is True and second["has_more"] is False and second["next_cursor"] is None
        assert len(all_rows) == 27 and len({row["id"] for row in all_rows}) == 27
        assert [(row["sale_date"], row["id"]) for row in all_rows] == sorted(((row["sale_date"], row["id"]) for row in all_rows), reverse=True)
        assert next(row for row in all_rows if row["id"] == item["id"])["sale_date"] == "2026-11-20"


def test_corrected_purchase_date_restates_stock_valuation_month():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "HISTORY-DATE-001", "purchase_date": "2026-10-10", "purchase_price_paise": 10000}).json()
        client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-10-20", "expected_version": created["version"]})
        corrected = client.patch(f"/api/v1/inventory/{created['id']}", json={"item_code": "HISTORY-DATE-001", "purchase_date": "2026-09-15", "purchase_price_paise": 12000, "expected_version": created["version"] + 1, "confirm_historical_correction": True})
        assert corrected.status_code == 200
        september = client.get("/api/v1/reports/dashboard?month=2026-09").json()
        october = client.get("/api/v1/reports/dashboard?month=2026-10").json()
        assert september["purchases_paise"] == 12000
        assert september["closing_inventory_paise"] == 12000
        assert october["purchases_paise"] == 0
        assert october["cogs_paise"] == 12000


def test_resold_inventory_allows_same_day_reversal_and_preserves_event_order():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "RESALE-ORDER-001", "purchase_date": "2026-11-01", "purchase_price_paise": 10000}).json()
        sold = client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-11-10", "expected_version": created["version"]}).json()
        reversed_sale = client.post(f"/api/v1/inventory/{created['id']}/reverse-sale", json={"reversal_date": "2026-11-10", "reason": "Customer return", "expected_version": sold["version"]}).json()
        resold = client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-11-10", "expected_version": reversed_sale["version"]})
        assert resold.status_code == 200
        too_early = client.post(f"/api/v1/inventory/{created['id']}/reverse-sale", json={"reversal_date": "2026-11-09", "reason": "Invalid chronology", "expected_version": resold.json()["version"]})
        assert too_early.status_code == 422


def test_legacy_sale_date_endpoint_rejects_stale_version():
    with TestClient(app) as client:
        login(client)
        created = client.post("/api/v1/inventory", json={"item_code": "SALE-ENDPOINT-001", "purchase_date": "2026-11-01", "purchase_price_paise": 10000}).json()
        sold = client.post(f"/api/v1/inventory/{created['id']}/sell", json={"sold_date": "2026-11-10", "expected_version": created["version"]}).json()
        unconfirmed = client.post(f"/api/v1/inventory/{created['id']}/correct-sale-date", json={"sold_date": "2026-11-11", "expected_version": sold["version"]})
        assert unconfirmed.status_code == 409
        assert unconfirmed.json()["detail"] == "HISTORICAL_CORRECTION_CONFIRMATION_REQUIRED"
        history_before = client.get(f"/api/v1/inventory/{created['id']}/history").json()["entries"]
        assert [entry["event_type"] for entry in history_before].count("SALE_DATE_CORRECTION") == 0
        corrected = client.post(f"/api/v1/inventory/{created['id']}/correct-sale-date", json={"sold_date": "2026-11-11", "expected_version": sold["version"], "confirm_historical_correction": True})
        assert corrected.status_code == 200
        assert corrected.json()["sale_date"] == "2026-11-11"
        stale = client.post(f"/api/v1/inventory/{created['id']}/correct-sale-date", json={"sold_date": "2026-11-12", "expected_version": sold["version"], "confirm_historical_correction": True})
        assert stale.status_code == 409
        history_after_stale = client.get(f"/api/v1/inventory/{created['id']}/history").json()["entries"]
        assert [entry["event_type"] for entry in history_after_stale].count("SALE_DATE_CORRECTION") == 1


def test_history_timestamps_are_explicit_utc_for_sqlite_records():
    with TestClient(app) as client:
        login(client)
        item = client.post("/api/v1/inventory", json={"item_code": "UTC-HISTORY-001", "purchase_date": "2026-11-01", "purchase_price_paise": 10000}).json()
        history = client.get(f"/api/v1/inventory/{item['id']}/history").json()["entries"]
        assert history
        assert history[0]["recorded_at"].endswith("+00:00") or history[0]["recorded_at"].endswith("Z")
        sale = client.post("/api/v1/sales", json={"sale_date": "2026-11-10", "amount_paise": 50000}).json()
        audit = client.get(f"/api/v1/sales/{sale['id']}/history").json()["entries"]
        assert audit[0]["recorded_at"].endswith("+00:00") or audit[0]["recorded_at"].endswith("Z")
        expense = client.post("/api/v1/expenses", json={"expense_date": "2026-11-10", "description": "Delivery", "amount_paise": 25000}).json()
        expense_audit = client.get(f"/api/v1/expenses/{expense['id']}/history").json()["entries"]
        assert expense_audit[0]["recorded_at"].endswith("+00:00") or expense_audit[0]["recorded_at"].endswith("Z")


def test_future_purchase_date_is_rejected():
    with TestClient(app) as client:
        login(client)
        future = (date.today() + timedelta(days=1)).isoformat()
        response = client.post("/api/v1/inventory", json={"item_code": "FUTURE-001", "purchase_date": future, "purchase_price_paise": 10000})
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


def test_inventory_import_routes_removed():
    with TestClient(app) as client:
        login(client)
        assert client.post("/api/v1/inventory/import/preview").status_code == 404
        assert client.post("/api/v1/inventory/import/commit", json={}).status_code == 404


def test_expenses_and_dashboard_include_manual_expense_totals():
    with TestClient(app) as client:
        login(client)
        assert client.post("/api/v1/expenses", json={"expense_date": "2026-11-19", "category": "Transport", "description": "Delivery", "amount_paise": 25000}).status_code == 201
        dashboard = client.get("/api/v1/reports/dashboard?month=2026-11").json()
        assert dashboard["other_expenses_paise"] == 25000
        assert dashboard["net_operating_profit_paise"] == -25000


def test_dashboard_cogs_and_inventory_value():
    with TestClient(app) as client:
        login(client)
        item = client.post("/api/v1/inventory", json={"item_code": "REPORT-001", "purchase_date": "2026-11-01", "purchase_price_paise": 70000}).json()
        client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-12", "expected_version": item["version"]})
        dashboard = client.get("/api/v1/reports/dashboard?month=2026-11").json()
        assert dashboard["cogs_paise"] == 70000
        assert dashboard["closing_inventory_paise"] == 0


def test_dashboard_sale_reversal_posts_cogs_to_reversal_month_and_leaves_revenue_separate():
    with TestClient(app) as client:
        login(client)
        item = client.post(
            "/api/v1/inventory",
            json={"item_code": "REVERSAL-MONTH-001", "purchase_date": "2026-11-01", "purchase_price_paise": 80000},
        ).json()
        sold = client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-20", "expected_version": item["version"]})
        assert sold.status_code == 200
        reversed_sale = client.post(
            f"/api/v1/inventory/{item['id']}/reverse-sale",
            json={"reversal_date": "2026-12-01", "reason": "Customer requested reversal", "expected_version": sold.json()["version"]},
        )
        assert reversed_sale.status_code == 200
        november = client.get("/api/v1/reports/dashboard?month=2026-11").json()
        december = client.get("/api/v1/reports/dashboard?month=2026-12").json()
        assert november["sales_paise"] == 0
        assert november["cogs_paise"] == 80000
        assert november["closing_inventory_paise"] == 0
        assert december["sales_paise"] == 0
        assert december["cogs_paise"] == -80000
        assert december["closing_inventory_paise"] == 80000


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
        client.post(f"/api/v1/inventory/{item['id']}/sell", json={"sold_date": "2026-11-02", "expected_version": item["version"]})
        october = client.get("/api/v1/reports/dashboard?month=2026-10").json()
        november = client.get("/api/v1/reports/dashboard?month=2026-11").json()
        assert october["closing_inventory_paise"] == 45000
        assert november["closing_inventory_paise"] == 0
