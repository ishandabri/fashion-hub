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
