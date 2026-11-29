"""Normalize inventory codes to remove whitespace and compare case-insensitively."""

import re

from alembic import op
import sqlalchemy as sa

revision = "20261130_09_inventory_code_normalization"
down_revision = "20261129_08_inventory_archived_by_fk"
branch_labels = None
depends_on = None


def _normalize(value: str) -> str:
    return re.sub(r"\s+", "", value).casefold()


def upgrade() -> None:
    connection = op.get_bind()
    rows = connection.execute(sa.text("SELECT id, item_code FROM inventory_items")).mappings().all()
    normalized: dict[str, list[tuple[str, str]]] = {}
    for row in rows:
        code = str(row["item_code"])
        key = _normalize(code)
        if not key:
            raise RuntimeError(f"Cannot normalize empty inventory code for item {row['id']}")
        normalized.setdefault(key, []).append((str(row["id"]), code))
    collisions = {key: values for key, values in normalized.items() if len(values) > 1}
    if collisions:
        details = "; ".join(f"{key}: {values}" for key, values in collisions.items())
        raise RuntimeError(f"Inventory code normalization collision: {details}")
    for row in rows:
        code = re.sub(r"\s+", "", str(row["item_code"]))
        connection.execute(
            sa.text("UPDATE inventory_items SET item_code = :code, item_code_normalized = :normalized WHERE id = :id"),
            {"id": row["id"], "code": code, "normalized": code.casefold()},
        )


def downgrade() -> None:
    # Original whitespace/casing is not recoverable after normalization.
    pass
