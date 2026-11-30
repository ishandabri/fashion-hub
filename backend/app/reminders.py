"""Server-side web-push reminders, invoked periodically by systemd."""
import argparse
import json
import os
from datetime import date, datetime, time, timedelta

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from .business_time import KOLKATA
from .config import get_settings
from .db import SessionLocal
from .models import DailySale, PushSubscription, ReminderDelivery

try:
    import fcntl
except ImportError:  # pragma: no cover - production runs on Linux
    fcntl = None

MESSAGES = {
    "sales": ("Add today's sales", "No sales entry has been recorded for today. Add it now to keep your daily totals up to date."),
    "expenses": ("Record this month's expenses", "Before the month ends, add any outstanding expenses so your monthly profit stays accurate."),
}


def last_monday(day: date) -> date:
    next_month = date(day.year + (day.month == 12), 1 if day.month == 12 else day.month + 1, 1)
    last = next_month - timedelta(days=1)
    return last - timedelta(days=last.weekday())


def due_reminders(now: datetime) -> list[tuple[str, date]]:
    """Return the latest due occurrence, allowing one idempotent catch-up."""
    local = now.astimezone(KOLKATA)
    today = local.date()
    due: list[tuple[str, date]] = []
    sales_day = today
    if sales_day.weekday() == 6 or local.time() < time(21):
        sales_day -= timedelta(days=1)
    while sales_day.weekday() == 6:
        sales_day -= timedelta(days=1)
    due.append(("sales", sales_day))
    month_last_monday = last_monday(today)
    if today == month_last_monday and local.time() < time(20):
        return due
    if today < month_last_monday:
        previous_month_end = date(today.year, today.month, 1) - timedelta(days=1)
        month_last_monday = last_monday(previous_month_end)
    due.append(("expenses", month_last_monday))
    return due


def _dispatch(now: datetime | None = None) -> int:
    settings = get_settings()
    if not (settings.vapid_private_key and settings.vapid_subject):
        return 0
    from pywebpush import WebPushException, webpush

    sent = 0
    with SessionLocal() as db:
        subscriptions = list(db.scalars(select(PushSubscription)).all())
        for kind, day in due_reminders(now or datetime.now(KOLKATA)):
            if kind == "sales" and db.scalar(select(DailySale.id).where(DailySale.sale_date == day, DailySale.deleted_at.is_(None))):
                continue
            key = f"{kind}:{day.isoformat()}"
            title, body = MESSAGES[kind]
            for subscription in subscriptions:
                try:
                    with db.begin_nested():
                        db.add(ReminderDelivery(subscription_id=subscription.id, reminder_key=key))
                        db.flush()
                except IntegrityError:
                    continue
                try:
                    webpush(
                        subscription_info={"endpoint": subscription.endpoint, "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth}},
                        data=json.dumps({"title": title, "body": body, "url": "/entries"}),
                        vapid_private_key=settings.vapid_private_key,
                        vapid_claims={"sub": settings.vapid_subject},
                    )
                except WebPushException as error:
                    db.execute(delete(ReminderDelivery).where(ReminderDelivery.subscription_id == subscription.id, ReminderDelivery.reminder_key == key))
                    if getattr(error, "response", None) is not None and error.response.status_code in (404, 410):
                        db.execute(delete(ReminderDelivery).where(ReminderDelivery.subscription_id == subscription.id))
                        db.delete(subscription)
                    continue
                sent += 1
        db.commit()
    return sent


def dispatch(now: datetime | None = None) -> int:
    """Serialize timer invocations so a second Pi process cannot double-send."""
    if fcntl is None:
        return _dispatch(now)
    os.makedirs("./data", exist_ok=True)
    with open("./data/reminders.lock", "w", encoding="utf-8") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        return _dispatch(now)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--now")
    args = parser.parse_args()
    dispatch(datetime.fromisoformat(args.now).astimezone(KOLKATA) if args.now else None)
