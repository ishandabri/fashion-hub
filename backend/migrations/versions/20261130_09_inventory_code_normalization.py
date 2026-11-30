"""Normalize inventory codes to remove whitespace and compare case-insensitively."""

import re
import json
from uuid import uuid4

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
    rows = connection.execute(sa.text("SELECT id, item_code, created_at FROM inventory_items")).mappings().all()
    normalized: dict[str, list[dict[str, str]]] = {}
    for row in rows:
        code = str(row["item_code"])
        key = _normalize(code)
        if not key:
            raise RuntimeError(f"Cannot normalize empty inventory code for item {row['id']}")
        normalized.setdefault(key, []).append({"id": str(row["id"]), "code": code, "created_at": str(row["created_at"] or "")})

    singleton_codes = {key for key, values in normalized.items() if len(values) == 1}
    assignments: dict[str, tuple[str, str]] = {}
    used_codes = set(singleton_codes)
    for key, values in sorted(normalized.items()):
        ordered = sorted(values, key=lambda value: (value["created_at"], value["id"]))
        base_code = re.sub(r"\s+", "", ordered[0]["code"])
        for index, value in enumerate(ordered, start=1):
            candidate = base_code if index == 1 else f"{base_code}-{index}"
            suffix = index
            while candidate.casefold() in used_codes and candidate.casefold() != key:
                suffix += 1
                candidate = f"{base_code}-{suffix}"
            assignments[value["id"]] = (value["code"], candidate)
            used_codes.add(candidate.casefold())

    # Stage every row away from unique indexes before writing final normalized values.
    for row in rows:
        temporary = f"__fashion_hub_normalizing__{uuid4().hex}"
        connection.execute(
            sa.text("UPDATE inventory_items SET item_code = :code, item_code_normalized = :normalized WHERE id = :id"),
            {"id": row["id"], "code": temporary, "normalized": temporary.casefold()},
        )
    for row in rows:
        old_code, code = assignments[str(row["id"])]
        connection.execute(
            sa.text("UPDATE inventory_items SET item_code = :code, item_code_normalized = :normalized WHERE id = :id"),
            {"id": row["id"], "code": code, "normalized": code.casefold()},
        )
        if old_code != code:
            connection.execute(
                sa.text("INSERT INTO audit_logs (id, entity_type, entity_id, action, old_values_json, new_values_json) VALUES (:id, :entity_type, :entity_id, :action, :old_values, :new_values)"),
                {"id": uuid4().hex, "entity_type": "inventory_item", "entity_id": str(row["id"]), "action": "NORMALIZE_CODE", "old_values": json.dumps({"item_code": old_code}), "new_values": json.dumps({"item_code": code})},
            )


def downgrade() -> None:
    # Original whitespace/casing is not recoverable after normalization.
    pass
