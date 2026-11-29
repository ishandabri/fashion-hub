"""Preserve immutable purchase values for historical accounting."""

from alembic import op
from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, Column, inspect, text
from uuid import uuid4


revision = "20261129_06_inventory_purchase_revisions"
down_revision = "20261120_01_current_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if "inventory_purchase_revisions" not in inspect(bind).get_table_names():
        op.create_table(
            "inventory_purchase_revisions",
            Column("id", String(32), primary_key=True),
            Column("inventory_item_id", String(32), ForeignKey("inventory_items.id"), nullable=False),
            Column("revision_number", Integer, nullable=False),
            Column("purchase_date", Date, nullable=False),
            Column("purchase_price_paise", Integer, nullable=False),
            Column("reason", String(255), nullable=False),
            Column("created_at", DateTime, server_default=text("CURRENT_TIMESTAMP"), nullable=False),
            Column("created_by", String(32), ForeignKey("users.id"), nullable=True),
        )
        op.create_index("ix_inventory_purchase_revisions_inventory_item_id", "inventory_purchase_revisions", ["inventory_item_id"])
        op.create_index("ix_inventory_purchase_revisions_purchase_date", "inventory_purchase_revisions", ["purchase_date"])
        op.create_index("ix_inventory_purchase_revisions_created_at", "inventory_purchase_revisions", ["created_at"])
        op.create_index("uq_inventory_purchase_revisions_item_number", "inventory_purchase_revisions", ["inventory_item_id", "revision_number"], unique=True)

    rows = bind.execute(text("SELECT id, purchase_date, purchase_price_paise FROM inventory_items WHERE id NOT IN (SELECT inventory_item_id FROM inventory_purchase_revisions)"))
    for item_id, purchase_date, purchase_price_paise in rows:
        bind.execute(
            text("INSERT INTO inventory_purchase_revisions (id, inventory_item_id, revision_number, purchase_date, purchase_price_paise, reason) VALUES (:id, :item_id, 1, :purchase_date, :price, :reason)"),
            {"id": uuid4().hex, "item_id": item_id, "purchase_date": purchase_date, "price": purchase_price_paise, "reason": "Legacy baseline created from current item values"},
        )


def downgrade() -> None:
    pass
