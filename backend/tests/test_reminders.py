from datetime import datetime, timezone

from app.reminders import due_reminders, last_monday
from app.schemas import PushSubscriptionCreate
from pydantic import ValidationError


def test_sales_due_after_nine_and_not_sunday():
    friday = datetime(2026, 11, 27, 15, 31, tzinfo=timezone.utc)  # 21:01 IST
    assert ("sales", friday.date()) in due_reminders(friday)
    sunday = datetime(2026, 11, 29, 16, 0, tzinfo=timezone.utc)  # 21:30 IST
    assert not any(kind == "sales" and day == sunday.date() for kind, day in due_reminders(sunday))


def test_last_monday_expense_reminder_and_catch_up():
    day = last_monday(__import__("datetime").date(2026, 11, 30))
    before = datetime(2026, 11, 30, 13, 30, tzinfo=timezone.utc)  # 19:00 IST
    assert ("expenses", day) not in due_reminders(before)
    resumed = datetime(2026, 12, 1, 4, 30, tzinfo=timezone.utc)  # next day 10:00 IST
    assert ("expenses", day) in due_reminders(resumed)
    assert [kind for kind, _ in due_reminders(resumed) if kind == "sales"] == ["sales"]


def test_push_endpoint_rejects_non_https_and_private_hosts():
    for endpoint in ("http://push.example.test/x", "https://127.0.0.1/push", "https://localhost/push"):
        try:
            PushSubscriptionCreate(endpoint=endpoint, p256dh="key", auth="auth")
        except ValidationError:
            continue
        raise AssertionError(f"endpoint was accepted: {endpoint}")
