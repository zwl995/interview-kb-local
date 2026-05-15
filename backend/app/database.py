import os
import sqlite3
from pathlib import Path
from typing import Iterator

from .migration_runner import run_migrations
from .seed import seed_defaults


APP_DIR_NAME = "InterviewKBLocal"


def get_app_data_dir() -> Path:
    local_appdata = os.environ.get("LOCALAPPDATA")
    if local_appdata:
        return Path(local_appdata) / APP_DIR_NAME
    return Path.home() / ".interview-kb-local"


def get_database_path() -> Path:
    return Path(os.environ.get("INTERVIEW_KB_DB", str(get_app_data_dir() / "app.db")))


def get_upload_dir() -> Path:
    return Path(os.environ.get("INTERVIEW_KB_UPLOAD_DIR", str(get_app_data_dir() / "uploads")))


def get_backup_dir() -> Path:
    return Path(os.environ.get("INTERVIEW_KB_BACKUP_DIR", str(get_app_data_dir() / "backups")))


def connect_database(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(db_path, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def get_connection() -> sqlite3.Connection:
    return connect_database(get_database_path())


def iter_connection() -> Iterator[sqlite3.Connection]:
    connection = get_connection()
    try:
        yield connection
    finally:
        connection.close()


def init_db() -> None:
    run_migrations(get_database_path(), get_backup_dir(), connect_database)
    with get_connection() as connection:
        seed_defaults(connection)
