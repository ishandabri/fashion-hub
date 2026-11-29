"""Enforce the inventory archival user relationship."""

from alembic import op
import sqlalchemy as sa

revision = "20261129_08_inventory_archived_by_fk"
down_revision = "20261129_07_inventory_archival"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    foreign_keys = inspector.get_foreign_keys("inventory_items")
    if any(foreign_key.get("constrained_columns") == ["archived_by"] and foreign_key.get("referred_table") == "users" for foreign_key in foreign_keys):
        return

    orphan = bind.execute(sa.text("SELECT archived_by FROM inventory_items WHERE archived_by IS NOT NULL AND archived_by NOT IN (SELECT id FROM users) LIMIT 1")).scalar()
    if orphan is not None:
        raise RuntimeError(f"Cannot add archived_by foreign key: unknown user {orphan}")

    with op.batch_alter_table("inventory_items", recreate="always") as batch:
        batch.create_foreign_key("fk_inventory_items_archived_by_users", "users", ["archived_by"], ["id"])


def downgrade() -> None:
    pass
