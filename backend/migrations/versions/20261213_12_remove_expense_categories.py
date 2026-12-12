"""Remove expense categories from storage and historical expense snapshots."""

import json

from alembic import op
import sqlalchemy as sa


revision = "20261213_12_remove_expense_categories"
down_revision = "20261201_11_remove_recurring_expenses"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "audit_logs" in tables:
        rows = bind.execute(sa.text(
            "SELECT id, old_values_json, new_values_json FROM audit_logs "
            "WHERE entity_type = 'other_expense'"
        )).mappings()
        for row in rows:
            values = {}
            changed = False
            for field in ("old_values_json", "new_values_json"):
                raw = row[field]
                if not raw:
                    values[field] = raw
                    continue
                try:
                    snapshot = json.loads(raw)
                except (TypeError, json.JSONDecodeError):
                    values[field] = raw
                    continue
                if isinstance(snapshot, dict):
                    if "category" in snapshot:
                        changed = True
                        snapshot.pop("category")
                    if "category_id" in snapshot:
                        changed = True
                        snapshot.pop("category_id")
                values[field] = json.dumps(snapshot)
            if changed:
                bind.execute(
                    sa.text("UPDATE audit_logs SET old_values_json=:old, new_values_json=:new WHERE id=:id"),
                    {"id": row["id"], "old": values["old_values_json"], "new": values["new_values_json"]},
                )

    if "other_expenses" in tables:
        columns = {column["name"] for column in inspector.get_columns("other_expenses")}
        for column in ("category_id", "category"):
            if column in columns:
                with op.batch_alter_table("other_expenses") as batch:
                    batch.drop_column(column)

    if "expense_categories" in tables:
        op.drop_table("expense_categories")


def downgrade() -> None:
    # Removed category values cannot be reconstructed after upgrade.
    pass
