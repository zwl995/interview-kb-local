from sqlite3 import Row
from typing import Any, Optional


def row_to_dict(row: Optional[Row]) -> Optional[dict[str, Any]]:
    if row is None:
        return None
    return dict(row)


def build_qa(row: Row) -> dict[str, Any]:
    item = {
        "id": row["id"],
        "question": row["question"],
        "answer": row["answer"],
        "direction_id": row["direction_id"],
        "project_id": row["project_id"],
        "tags": row["tags"],
        "difficulty": row["difficulty"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "direction": None,
        "project": None,
    }
    if row["direction_name"] is not None:
        item["direction"] = {
            "id": row["direction_id"],
            "name": row["direction_name"],
            "created_at": row["direction_created_at"],
            "updated_at": row["direction_updated_at"],
        }
    if row["project_name"] is not None:
        item["project"] = {
            "id": row["project_id"],
            "name": row["project_name"],
            "description": row["project_description"],
            "tech_stack": row["project_tech_stack"],
            "responsibilities": row["project_responsibilities"],
            "challenges": row["project_challenges"],
            "solutions": row["project_solutions"],
            "highlights": row["project_highlights"],
            "created_at": row["project_created_at"],
            "updated_at": row["project_updated_at"],
        }
    return item
