import os
import sqlite3
import subprocess
import sys
from pathlib import Path


def test_fresh_database_migrates_with_archived_by_foreign_key(tmp_path: Path):
    database = tmp_path / "fresh.db"
    environment = os.environ.copy()
    environment["DATABASE_URL"] = f"sqlite:///{database.as_posix()}"
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "head"],
        cwd=Path(__file__).parents[1],
        env=environment,
        check=True,
        capture_output=True,
        text=True,
    )
    with sqlite3.connect(database) as connection:
        foreign_keys = connection.execute("PRAGMA foreign_key_list(inventory_items)").fetchall()
    assert any(row[2] == "users" and row[3] == "archived_by" for row in foreign_keys)


def test_legacy_archival_schema_migrates_with_archived_by_foreign_key(tmp_path: Path):
    database = tmp_path / "legacy.db"
    environment = os.environ.copy()
    environment["DATABASE_URL"] = f"sqlite:///{database.as_posix()}"
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "20261129_07_inventory_archival"],
        cwd=Path(__file__).parents[1],
        env=environment,
        check=True,
        capture_output=True,
        text=True,
    )
    with sqlite3.connect(database) as connection:
        connection.execute("PRAGMA foreign_keys=OFF")
        connection.execute("ALTER TABLE inventory_items RENAME TO inventory_items_with_fk")
        connection.execute("""
            CREATE TABLE inventory_items (
                id CHAR(32) NOT NULL PRIMARY KEY,
                item_code VARCHAR(120) NOT NULL,
                item_code_normalized VARCHAR(120) NOT NULL,
                purchase_date DATE NOT NULL,
                purchase_price_paise INTEGER NOT NULL,
                current_status VARCHAR(20) NOT NULL,
                version INTEGER NOT NULL,
                created_at DATETIME,
                updated_at DATETIME,
                archived_at DATETIME,
                archived_by VARCHAR(32)
            )
        """)
        connection.execute("DROP TABLE inventory_items_with_fk")
        connection.execute("UPDATE alembic_version SET version_num = '20261129_07_inventory_archival'")
        connection.commit()
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "head"],
        cwd=Path(__file__).parents[1],
        env=environment,
        check=True,
        capture_output=True,
        text=True,
    )
    with sqlite3.connect(database) as connection:
        foreign_keys = connection.execute("PRAGMA foreign_key_list(inventory_items)").fetchall()
    assert any(row[2] == "users" and row[3] == "archived_by" for row in foreign_keys)


def test_inventory_code_migration_removes_whitespace_and_preserves_history_tables(tmp_path: Path):
    database = tmp_path / "codes.db"
    environment = os.environ.copy()
    environment["DATABASE_URL"] = f"sqlite:///{database.as_posix()}"
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "20261129_08_inventory_archived_by_fk"],
        cwd=Path(__file__).parents[1], env=environment, check=True, capture_output=True, text=True,
    )
    with sqlite3.connect(database) as connection:
        connection.execute(
            "INSERT INTO inventory_items (id, item_code, item_code_normalized, purchase_date, purchase_price_paise, current_status, version) VALUES (?, ?, ?, ?, ?, ?, ?)",
            ("a" * 32, " A B C-001 ", " a b c-001 ", "2026-11-01", 10000, "IN_STOCK", 1),
        )
        connection.commit()
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "head"],
        cwd=Path(__file__).parents[1], env=environment, check=True, capture_output=True, text=True,
    )
    with sqlite3.connect(database) as connection:
        row = connection.execute("SELECT item_code, item_code_normalized FROM inventory_items WHERE id = ?", ("a" * 32,)).fetchone()
        assert row == ("ABC-001", "abc-001")


def test_inventory_code_migration_suffixes_collisions_and_preserves_item_history(tmp_path: Path):
    database = tmp_path / "collision.db"
    environment = os.environ.copy()
    environment["DATABASE_URL"] = f"sqlite:///{database.as_posix()}"
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "20261129_08_inventory_archived_by_fk"],
        cwd=Path(__file__).parents[1], env=environment, check=True, capture_output=True, text=True,
    )
    first, second, third, reserved, event, revision = ("a" * 32, "b" * 32, "e" * 32, "f" * 32, "c" * 32, "d" * 32)
    with sqlite3.connect(database) as connection:
        connection.execute("INSERT INTO inventory_items (id, item_code, item_code_normalized, purchase_date, purchase_price_paise, current_status, version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (first, "11k746", "11k746", "2023-01-06", 230000, "IN_STOCK", 1, "2026-11-20 03:31:25"))
        connection.execute("INSERT INTO inventory_items (id, item_code, item_code_normalized, purchase_date, purchase_price_paise, current_status, version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (second, "11 K 746", "11 k 746", "2022-12-18", 230000, "IN_STOCK", 1, "2026-11-27 13:00:14"))
        connection.execute("INSERT INTO inventory_items (id, item_code, item_code_normalized, purchase_date, purchase_price_paise, current_status, version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (third, "11K 746", "11k 746", "2022-12-19", 230000, "IN_STOCK", 1, "2026-11-27 13:00:15"))
        connection.execute("INSERT INTO inventory_items (id, item_code, item_code_normalized, purchase_date, purchase_price_paise, current_status, version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (reserved, "11k746-2", "11k746-2", "2022-12-20", 230000, "IN_STOCK", 1, "2026-11-27 13:00:16"))
        connection.execute("INSERT INTO inventory_events (id, inventory_item_id, event_type, event_date) VALUES (?, ?, ?, ?)", (event, second, "PURCHASED", "2022-12-18"))
        connection.execute("INSERT INTO inventory_purchase_revisions (id, inventory_item_id, revision_number, purchase_date, purchase_price_paise, reason) VALUES (?, ?, ?, ?, ?, ?)", (revision, second, 1, "2022-12-18", 230000, "baseline"))
        connection.commit()
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "head"],
        cwd=Path(__file__).parents[1], env=environment, check=True, capture_output=True, text=True,
    )
    with sqlite3.connect(database) as connection:
        rows = connection.execute("SELECT id, item_code, item_code_normalized FROM inventory_items ORDER BY id").fetchall()
        assert rows == [(first, "11k746", "11k746"), (second, "11k746-3", "11k746-3"), (third, "11k746-4", "11k746-4"), (reserved, "11k746-2", "11k746-2")]
        assert connection.execute("SELECT inventory_item_id FROM inventory_events WHERE id = ?", (event,)).fetchone() == (second,)
        assert connection.execute("SELECT inventory_item_id FROM inventory_purchase_revisions WHERE id = ?", (revision,)).fetchone() == (second,)
        audit = connection.execute("SELECT old_values_json, new_values_json FROM audit_logs WHERE entity_id = ?", (second,)).fetchone()
        assert "11 K 746" in audit[0]
        assert "11k746-3" in audit[1]
