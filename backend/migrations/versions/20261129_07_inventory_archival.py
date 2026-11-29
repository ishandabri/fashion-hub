"""Add recoverable archival metadata for inventory items."""

from alembic import op
import sqlalchemy as sa

revision = "20261129_07_inventory_archival"
down_revision = "20261129_06_inventory_purchase_revisions"
branch_labels = None
depends_on = None

def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {column["name"] for column in inspector.get_columns("inventory_items")}
    if "archived_at" not in columns:
        op.add_column("inventory_items", sa.Column("archived_at", sa.DateTime(), nullable=True))
    if "archived_by" not in columns:
        op.add_column("inventory_items", sa.Column("archived_by", sa.String(32), nullable=True))
    if "ix_inventory_items_archived_at" not in {index["name"] for index in inspector.get_indexes("inventory_items")}:
        op.create_index("ix_inventory_items_archived_at", "inventory_items", ["archived_at"])

def downgrade() -> None:
    pass
