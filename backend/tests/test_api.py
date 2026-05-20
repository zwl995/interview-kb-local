import sqlite3
from pathlib import Path
from threading import Thread

from fastapi.testclient import TestClient


def test_sqlite_connection_can_be_closed_from_fastapi_worker_thread(tmp_path, monkeypatch):
    db_path = tmp_path / "threaded.db"
    monkeypatch.setenv("INTERVIEW_KB_DB", str(db_path))

    from backend.app.database import get_connection

    connection = get_connection()
    errors = []

    def close_connection():
        try:
            connection.close()
        except Exception as exc:
            errors.append(exc)

    thread = Thread(target=close_connection)
    thread.start()
    thread.join()

    assert errors == []


def test_image_upload_saves_file_and_returns_upload_url(tmp_path, monkeypatch):
    db_path = tmp_path / "test.db"
    upload_dir = tmp_path / "uploads"
    monkeypatch.setenv("INTERVIEW_KB_DB", str(db_path))
    monkeypatch.setenv("INTERVIEW_KB_UPLOAD_DIR", str(upload_dir))

    from backend.app.main import create_app

    client = TestClient(create_app())
    response = client.post(
        "/api/uploads/images",
        files={"file": ("note.png", b"\x89PNG\r\n\x1a\nimage", "image/png")},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["url"].startswith("/uploads/")
    assert data["url"].endswith(".png")
    assert (upload_dir / Path(data["url"]).name).read_bytes() == b"\x89PNG\r\n\x1a\nimage"


def test_image_upload_rejects_non_images(tmp_path, monkeypatch):
    db_path = tmp_path / "test.db"
    upload_dir = tmp_path / "uploads"
    monkeypatch.setenv("INTERVIEW_KB_DB", str(db_path))
    monkeypatch.setenv("INTERVIEW_KB_UPLOAD_DIR", str(upload_dir))

    from backend.app.main import create_app

    client = TestClient(create_app())
    response = client.post(
        "/api/uploads/images",
        files={"file": ("note.txt", b"plain text", "text/plain")},
    )

    assert response.status_code == 400


def test_local_kb_crud_search_filters_and_exports(tmp_path, monkeypatch):
    db_path = tmp_path / "test.db"
    monkeypatch.setenv("INTERVIEW_KB_DB", str(db_path))

    from backend.app.main import create_app

    client = TestClient(create_app())

    directions = client.get("/api/directions").json()
    assert [item["name"] for item in directions] == ["SfM", "SLAM", "3DGS", "4DGS"]

    project_payload = {
        "name": "Realtime Reconstruction",
        "description": "Local mapping and reconstruction pipeline",
        "tech_stack": "Python, C++, FastAPI",
        "responsibilities": "Owned tracking and reconstruction modules",
        "challenges": "Noisy feature tracks",
        "solutions": "Robust filtering and bundle adjustment",
        "highlights": "Improved reconstruction stability",
    }
    project = client.post("/api/projects", json=project_payload).json()
    assert project["id"] > 0

    sfm_id = directions[0]["id"]
    qa_payload = {
        "question": "What does bundle adjustment optimize in SfM?",
        "answer": "It jointly optimizes camera poses and 3D points by minimizing reprojection error.",
        "direction_id": sfm_id,
        "project_id": project["id"],
        "tags": "BA, optimization",
        "difficulty": "medium",
    }
    created = client.post("/api/qas", json=qa_payload).json()
    assert created["project"]["name"] == "Realtime Reconstruction"
    assert created["direction"]["name"] == "SfM"

    slam_payload = {
        "question": "How does loop closure help SLAM?",
        "answer": "It reduces accumulated drift after revisiting a known place.",
        "direction_id": directions[1]["id"],
        "project_id": None,
        "tags": "loop closure",
        "difficulty": "hard",
    }
    slam_created = client.post("/api/qas", json=slam_payload).json()

    keyword_results = client.get("/api/qas", params={"search": "reprojection"}).json()
    assert [item["id"] for item in keyword_results] == [created["id"]]

    tag_results = client.get("/api/qas", params={"tag": "optimization"}).json()
    assert [item["id"] for item in tag_results] == [created["id"]]

    project_results = client.get("/api/qas", params={"project_id": project["id"]}).json()
    assert [item["id"] for item in project_results] == [created["id"]]

    difficulty_results = client.get("/api/qas", params={"difficulty": "hard"}).json()
    assert [item["id"] for item in difficulty_results] == [slam_created["id"]]

    direction_difficulty_results = client.get(
        "/api/qas",
        params={"direction_id": sfm_id, "difficulty": "medium"},
    ).json()
    assert [item["id"] for item in direction_difficulty_results] == [created["id"]]

    direction_difficulty_empty_results = client.get(
        "/api/qas",
        params={"direction_id": sfm_id, "difficulty": "hard"},
    ).json()
    assert direction_difficulty_empty_results == []

    tag_difficulty_results = client.get(
        "/api/qas",
        params={"tag": "loop", "difficulty": "hard"},
    ).json()
    assert [item["id"] for item in tag_difficulty_results] == [slam_created["id"]]

    json_export = client.get("/api/export/json")
    assert json_export.status_code == 200
    assert qa_payload["question"] in [item["question"] for item in json_export.json()]

    markdown_export = client.get("/api/export/markdown")
    assert markdown_export.status_code == 200
    assert "## What does bundle adjustment optimize in SfM?" in markdown_export.text
    assert "Direction: SfM" in markdown_export.text

    sfm_json_export = client.get("/api/export/json", params={"direction_id": sfm_id})
    assert sfm_json_export.status_code == 200
    assert [item["id"] for item in sfm_json_export.json()] == [created["id"]]

    hard_json_export = client.get("/api/export/json", params={"difficulty": "hard"})
    assert hard_json_export.status_code == 200
    assert [item["id"] for item in hard_json_export.json()] == [slam_created["id"]]

    sfm_markdown_export = client.get("/api/export/markdown", params={"direction_id": sfm_id})
    assert sfm_markdown_export.status_code == 200
    assert "## What does bundle adjustment optimize in SfM?" in sfm_markdown_export.text
    assert "## How does loop closure help SLAM?" not in sfm_markdown_export.text
    assert slam_created["id"] not in [item["id"] for item in sfm_json_export.json()]

    hard_markdown_export = client.get("/api/export/markdown", params={"difficulty": "hard"})
    assert hard_markdown_export.status_code == 200
    assert "## How does loop closure help SLAM?" in hard_markdown_export.text
    assert "## What does bundle adjustment optimize in SfM?" not in hard_markdown_export.text
    assert Path(db_path).exists()


def test_markdown_export_renders_qa_reference_markers(tmp_path, monkeypatch):
    db_path = tmp_path / "test.db"
    monkeypatch.setenv("INTERVIEW_KB_DB", str(db_path))

    from backend.app.main import create_app

    client = TestClient(create_app())

    referenced = client.post(
        "/api/qas",
        json={
            "question": "How does bundle adjustment help reconstruction?",
            "answer": "It reduces reprojection error across related views.",
            "direction_id": None,
            "project_id": None,
            "tags": "BA",
            "difficulty": "medium",
        },
    ).json()
    source = client.post(
        "/api/qas",
        json={
            "question": "How should I explain SfM optimization?",
            "answer": f"Start from camera geometry.\n\n{{{{qa:{referenced['id']}}}}}\n\n{{{{qa:9999}}}}",
            "direction_id": None,
            "project_id": None,
            "tags": "SfM",
            "difficulty": "medium",
        },
    ).json()

    json_export = client.get("/api/export/json")
    source_json = next(item for item in json_export.json() if item["id"] == source["id"])
    assert f"{{{{qa:{referenced['id']}}}}}" in source_json["answer"]

    markdown_export = client.get("/api/export/markdown")

    assert markdown_export.status_code == 200
    assert f"参考问答：How does bundle adjustment help reconstruction? (#{referenced['id']})" in markdown_export.text
    assert "参考问答已删除 (#9999)" in markdown_export.text
    assert "引用清单" in markdown_export.text
    assert f"- #{referenced['id']} How does bundle adjustment help reconstruction?" in markdown_export.text
    assert "- #9999 引用问答已删除" in markdown_export.text


def test_default_paths_use_local_appdata(tmp_path, monkeypatch):
    local_appdata = tmp_path / "LocalAppData"
    monkeypatch.setenv("LOCALAPPDATA", str(local_appdata))
    monkeypatch.delenv("INTERVIEW_KB_DB", raising=False)
    monkeypatch.delenv("INTERVIEW_KB_UPLOAD_DIR", raising=False)
    monkeypatch.delenv("INTERVIEW_KB_BACKUP_DIR", raising=False)

    from backend.app.database import get_backup_dir, get_database_path, get_upload_dir

    expected_root = local_appdata / "InterviewKBLocal"
    assert get_database_path() == expected_root / "app.db"
    assert get_upload_dir() == expected_root / "uploads"
    assert get_backup_dir() == expected_root / "backups"


def test_init_db_records_initial_migration(tmp_path, monkeypatch):
    db_path = tmp_path / "app.db"
    backup_dir = tmp_path / "backups"
    monkeypatch.setenv("INTERVIEW_KB_DB", str(db_path))
    monkeypatch.setenv("INTERVIEW_KB_BACKUP_DIR", str(backup_dir))

    from backend.app.database import init_db

    init_db()

    with sqlite3.connect(db_path) as connection:
        versions = connection.execute(
            "SELECT version, name FROM schema_migrations ORDER BY version"
        ).fetchall()
        directions = connection.execute("SELECT name FROM directions ORDER BY id").fetchall()

    assert versions == [(1, "initial")]
    assert [row[0] for row in directions] == ["SfM", "SLAM", "3DGS", "4DGS"]


def test_init_db_backs_up_existing_database_before_migration(tmp_path, monkeypatch):
    db_path = tmp_path / "app.db"
    backup_dir = tmp_path / "backups"
    monkeypatch.setenv("INTERVIEW_KB_DB", str(db_path))
    monkeypatch.setenv("INTERVIEW_KB_BACKUP_DIR", str(backup_dir))

    with sqlite3.connect(db_path) as connection:
        connection.execute(
            "CREATE TABLE directions ("
            "id INTEGER PRIMARY KEY AUTOINCREMENT, "
            "name TEXT NOT NULL UNIQUE, "
            "created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, "
            "updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
        )
        connection.execute("INSERT INTO directions (name) VALUES ('Private Direction')")
        connection.commit()

    from backend.app.database import init_db

    init_db()

    backup_files = list(backup_dir.glob("app-*.db"))
    assert len(backup_files) == 1

    with sqlite3.connect(db_path) as connection:
        names = connection.execute("SELECT name FROM directions ORDER BY id").fetchall()
        versions = connection.execute("SELECT version, name FROM schema_migrations").fetchall()

    assert ("Private Direction",) in names
    assert versions == [(1, "initial")]
