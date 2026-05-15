from sqlite3 import Connection


DEFAULT_DIRECTIONS = ["SfM", "SLAM", "3DGS", "4DGS"]


def seed_defaults(connection: Connection) -> None:
    for name in DEFAULT_DIRECTIONS:
        connection.execute(
            "INSERT OR IGNORE INTO directions (name) VALUES (?)",
            (name,),
        )
    connection.commit()
