from sqlite3 import Connection


def upgrade(connection: Connection) -> None:
    connection.executescript(
        """
        CREATE TABLE IF NOT EXISTS directions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS projects (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          tech_stack TEXT NOT NULL DEFAULT '',
          responsibilities TEXT NOT NULL DEFAULT '',
          challenges TEXT NOT NULL DEFAULT '',
          solutions TEXT NOT NULL DEFAULT '',
          highlights TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS qas (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          question TEXT NOT NULL,
          answer TEXT NOT NULL DEFAULT '',
          direction_id INTEGER,
          project_id INTEGER,
          tags TEXT NOT NULL DEFAULT '',
          difficulty TEXT NOT NULL DEFAULT 'medium',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(direction_id) REFERENCES directions(id) ON DELETE SET NULL,
          FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL
        );
        """
    )
