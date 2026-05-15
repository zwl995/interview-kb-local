import importlib.util
import shutil
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from sqlite3 import Connection
from typing import Optional


MigrationConnect = Callable[[Path], Connection]
MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"


def list_migration_files() -> list[Path]:
    return sorted(MIGRATIONS_DIR.glob("[0-9][0-9][0-9][0-9]_*.py"))


def load_migration(path: Path):
    module_name = f"interview_kb_migration_{path.stem}"
    spec = importlib.util.spec_from_file_location(module_name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load migration file: {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def backup_database(db_path: Path, backup_dir: Path) -> Optional[Path]:
    if not db_path.exists() or db_path.stat().st_size == 0:
        return None

    backup_dir.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup_path = backup_dir / f"{db_path.stem}-{timestamp}{db_path.suffix}"
    shutil.copy2(db_path, backup_path)
    return backup_path


def ensure_migration_table(connection: Connection) -> None:
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    connection.commit()


def applied_versions(connection: Connection) -> set[int]:
    rows = connection.execute("SELECT version FROM schema_migrations").fetchall()
    return {int(row["version"]) for row in rows}


def read_applied_versions(db_path: Path, connect: MigrationConnect) -> set[int]:
    if not db_path.exists() or db_path.stat().st_size == 0:
        return set()

    with connect(db_path) as connection:
        row = connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'"
        ).fetchone()
        if row is None:
            return set()
        return applied_versions(connection)


def run_migrations(db_path: Path, backup_dir: Path, connect: MigrationConnect) -> None:
    migration_files = list_migration_files()
    applied = read_applied_versions(db_path, connect)
    pending = [
        path for path in migration_files
        if int(path.name.split("_", 1)[0]) not in applied
    ]
    if not pending:
        return

    backup_database(db_path, backup_dir)

    with connect(db_path) as connection:
        ensure_migration_table(connection)

        for path in pending:
            migration = load_migration(path)
            version = int(path.name.split("_", 1)[0])
            name = path.stem.split("_", 1)[1]

            migration.upgrade(connection)
            connection.execute(
                "INSERT INTO schema_migrations (version, name) VALUES (?, ?)",
                (version, name),
            )
            connection.commit()
