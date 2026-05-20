import re
import shutil
from pathlib import Path
from sqlite3 import Connection
from typing import Optional
from uuid import uuid4

from fastapi import Depends, FastAPI, File, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .database import get_connection, get_upload_dir, init_db, iter_connection
from .models import build_qa, row_to_dict
from .schemas import DirectionPayload, ProjectPayload, QAPayload


QA_SELECT = """
SELECT
  q.*,
  d.name AS direction_name,
  d.created_at AS direction_created_at,
  d.updated_at AS direction_updated_at,
  p.name AS project_name,
  p.description AS project_description,
  p.tech_stack AS project_tech_stack,
  p.responsibilities AS project_responsibilities,
  p.challenges AS project_challenges,
  p.solutions AS project_solutions,
  p.highlights AS project_highlights,
  p.created_at AS project_created_at,
  p.updated_at AS project_updated_at
FROM qas q
LEFT JOIN directions d ON d.id = q.direction_id
LEFT JOIN projects p ON p.id = q.project_id
"""

IMAGE_EXTENSIONS = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
QA_REFERENCE_PATTERN = re.compile(r"\{\{qa:(\d+)\}\}")


def create_app() -> FastAPI:
    init_db()

    app = FastAPI(title="Interview KB Local")
    upload_dir = get_upload_dir()
    upload_dir.mkdir(parents=True, exist_ok=True)
    app.mount("/uploads", StaticFiles(directory=upload_dir), name="uploads")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/directions")
    def list_directions(connection: Connection = Depends(iter_connection)):
        rows = connection.execute("SELECT * FROM directions ORDER BY id").fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/directions")
    def create_direction(payload: DirectionPayload, connection: Connection = Depends(iter_connection)):
        cursor = connection.execute(
            "INSERT INTO directions (name) VALUES (?)",
            (payload.name.strip(),),
        )
        connection.commit()
        return get_direction_or_404(connection, cursor.lastrowid)

    @app.put("/api/directions/{direction_id}")
    def update_direction(direction_id: int, payload: DirectionPayload, connection: Connection = Depends(iter_connection)):
        connection.execute(
            "UPDATE directions SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (payload.name.strip(), direction_id),
        )
        connection.commit()
        return get_direction_or_404(connection, direction_id)

    @app.delete("/api/directions/{direction_id}")
    def delete_direction(direction_id: int, connection: Connection = Depends(iter_connection)):
        ensure_exists(connection, "directions", direction_id)
        connection.execute("DELETE FROM directions WHERE id = ?", (direction_id,))
        connection.commit()
        return {"ok": True}

    @app.get("/api/projects")
    def list_projects(connection: Connection = Depends(iter_connection)):
        rows = connection.execute("SELECT * FROM projects ORDER BY updated_at DESC, id DESC").fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/projects")
    def create_project(payload: ProjectPayload, connection: Connection = Depends(iter_connection)):
        cursor = connection.execute(
            """
            INSERT INTO projects
              (name, description, tech_stack, responsibilities, challenges, solutions, highlights)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            project_values(payload),
        )
        connection.commit()
        return get_project_or_404(connection, cursor.lastrowid)

    @app.put("/api/projects/{project_id}")
    def update_project(project_id: int, payload: ProjectPayload, connection: Connection = Depends(iter_connection)):
        connection.execute(
            """
            UPDATE projects
            SET name = ?, description = ?, tech_stack = ?, responsibilities = ?,
                challenges = ?, solutions = ?, highlights = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (*project_values(payload), project_id),
        )
        connection.commit()
        return get_project_or_404(connection, project_id)

    @app.delete("/api/projects/{project_id}")
    def delete_project(project_id: int, connection: Connection = Depends(iter_connection)):
        ensure_exists(connection, "projects", project_id)
        connection.execute("DELETE FROM projects WHERE id = ?", (project_id,))
        connection.commit()
        return {"ok": True}

    @app.get("/api/qas")
    def list_qas(
        search: str = "",
        direction_id: Optional[int] = None,
        project_id: Optional[int] = None,
        tag: str = "",
        difficulty: str = "",
        connection: Connection = Depends(iter_connection),
    ):
        query, params = build_qa_query(search, direction_id, project_id, tag, difficulty)
        rows = connection.execute(query, params).fetchall()
        return [build_qa(row) for row in rows]

    @app.post("/api/qas")
    def create_qa(payload: QAPayload, connection: Connection = Depends(iter_connection)):
        cursor = connection.execute(
            """
            INSERT INTO qas (question, answer, direction_id, project_id, tags, difficulty)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            qa_values(payload),
        )
        connection.commit()
        return get_qa_or_404(connection, cursor.lastrowid)

    @app.put("/api/qas/{qa_id}")
    def update_qa(qa_id: int, payload: QAPayload, connection: Connection = Depends(iter_connection)):
        connection.execute(
            """
            UPDATE qas
            SET question = ?, answer = ?, direction_id = ?, project_id = ?,
                tags = ?, difficulty = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (*qa_values(payload), qa_id),
        )
        connection.commit()
        return get_qa_or_404(connection, qa_id)

    @app.delete("/api/qas/{qa_id}")
    def delete_qa(qa_id: int, connection: Connection = Depends(iter_connection)):
        ensure_exists(connection, "qas", qa_id)
        connection.execute("DELETE FROM qas WHERE id = ?", (qa_id,))
        connection.commit()
        return {"ok": True}

    @app.post("/api/uploads/images")
    def upload_image(file: UploadFile = File(...)):
        extension = IMAGE_EXTENSIONS.get(file.content_type or "")
        if extension is None:
            raise HTTPException(status_code=400, detail="Only PNG, JPEG, WebP, and GIF images are supported.")

        filename = f"{uuid4().hex}{extension}"
        destination = upload_dir / filename
        with destination.open("wb") as output:
            shutil.copyfileobj(file.file, output)

        return {"url": f"/uploads/{filename}"}

    @app.get("/api/export/json")
    def export_json(
        search: str = "",
        direction_id: Optional[int] = None,
        project_id: Optional[int] = None,
        tag: str = "",
        difficulty: str = "",
        connection: Connection = Depends(iter_connection),
    ):
        query, params = build_qa_query(search, direction_id, project_id, tag, difficulty)
        rows = connection.execute(query, params).fetchall()
        return [build_qa(row) for row in rows]

    @app.get("/api/export/markdown")
    def export_markdown(
        search: str = "",
        direction_id: Optional[int] = None,
        project_id: Optional[int] = None,
        tag: str = "",
        difficulty: str = "",
        connection: Connection = Depends(iter_connection),
    ):
        query, params = build_qa_query(search, direction_id, project_id, tag, difficulty)
        rows = connection.execute(query, params).fetchall()
        reference_rows = connection.execute(QA_SELECT).fetchall()
        reference_lookup = {row["id"]: build_qa(row) for row in reference_rows}
        parts = ["# 面试问答知识库"]
        for row in rows:
            item = build_qa(row)
            direction = item["direction"]["name"] if item["direction"] else "未分类"
            project = item["project"]["name"] if item["project"] else "未绑定项目"
            answer, reference_lines = render_answer_references(item["answer"], reference_lookup)
            parts.extend(
                [
                    "",
                    f"## {item['question']}",
                    "",
                    f"- Direction: {direction}",
                    f"- Project: {project}",
                    f"- Tags: {item['tags'] or '无'}",
                    f"- Difficulty: {item['difficulty']}",
                    f"- Updated: {item['updated_at']}",
                    "",
                    answer,
                ]
            )
            if reference_lines:
                parts.extend(["", "### 引用清单", "", *reference_lines])
        return Response("\n".join(parts), media_type="text/markdown; charset=utf-8")

    return app


def build_qa_query(
    search: str = "",
    direction_id: Optional[int] = None,
    project_id: Optional[int] = None,
    tag: str = "",
    difficulty: str = "",
) -> tuple[str, list[object]]:
    query = QA_SELECT
    clauses: list[str] = []
    params: list[object] = []
    if search:
        like = f"%{search.strip()}%"
        clauses.append("(q.question LIKE ? OR q.answer LIKE ? OR q.tags LIKE ?)")
        params.extend([like, like, like])
    if direction_id:
        clauses.append("q.direction_id = ?")
        params.append(direction_id)
    if project_id:
        clauses.append("q.project_id = ?")
        params.append(project_id)
    if tag:
        clauses.append("q.tags LIKE ?")
        params.append(f"%{tag.strip()}%")
    if difficulty:
        clauses.append("q.difficulty = ?")
        params.append(difficulty.strip())
    if clauses:
        query += " WHERE " + " AND ".join(clauses)
    query += " ORDER BY q.updated_at DESC, q.id DESC"
    return query, params


def project_values(payload: ProjectPayload) -> tuple[str, str, str, str, str, str, str]:
    return (
        payload.name.strip(),
        payload.description,
        payload.tech_stack,
        payload.responsibilities,
        payload.challenges,
        payload.solutions,
        payload.highlights,
    )


def qa_values(payload: QAPayload) -> tuple[str, str, Optional[int], Optional[int], str, str]:
    return (
        payload.question.strip(),
        payload.answer,
        payload.direction_id,
        payload.project_id,
        payload.tags,
        payload.difficulty,
    )


def render_answer_references(answer: str, reference_lookup: dict[int, dict[str, object]]) -> tuple[str, list[str]]:
    seen_ids: list[int] = []

    def replacement(match: re.Match[str]) -> str:
        reference_id = int(match.group(1))
        if reference_id not in seen_ids:
            seen_ids.append(reference_id)

        reference = reference_lookup.get(reference_id)
        if reference is None:
            return f"参考问答已删除 (#{reference_id})"
        return f"参考问答：{reference['question']} (#{reference_id})"

    rendered_answer = QA_REFERENCE_PATTERN.sub(replacement, answer)
    reference_lines = []
    for reference_id in seen_ids:
        reference = reference_lookup.get(reference_id)
        if reference is None:
            reference_lines.append(f"- #{reference_id} 引用问答已删除")
        else:
            reference_lines.append(f"- #{reference_id} {reference['question']}")
    return rendered_answer, reference_lines


def ensure_exists(connection: Connection, table: str, item_id: int) -> None:
    row = connection.execute(f"SELECT id FROM {table} WHERE id = ?", (item_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="记录不存在")


def get_direction_or_404(connection: Connection, direction_id: int):
    row = connection.execute("SELECT * FROM directions WHERE id = ?", (direction_id,)).fetchone()
    item = row_to_dict(row)
    if item is None:
        raise HTTPException(status_code=404, detail="方向不存在")
    return item


def get_project_or_404(connection: Connection, project_id: int):
    row = connection.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
    item = row_to_dict(row)
    if item is None:
        raise HTTPException(status_code=404, detail="项目不存在")
    return item


def get_qa_or_404(connection: Connection, qa_id: int):
    row = connection.execute(QA_SELECT + " WHERE q.id = ?", (qa_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="问答不存在")
    return build_qa(row)


app = create_app()
