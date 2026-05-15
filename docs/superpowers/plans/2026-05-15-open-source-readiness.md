# 开源准备实施计划

> **给 agentic workers 的要求：** 实施本计划时必须使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans`，并按任务逐项执行。步骤使用复选框（`- [ ]`）追踪。

**目标：** 将当前项目整理成可安全发布到 GitHub 的开源版本，同时保留作者的私有数据、私有分支和 Gitee 私有远端。

**架构：** 应用数据默认移出仓库，保存到 `%LOCALAPPDATA%\InterviewKBLocal`。后端启动时运行 SQLite 迁移器，迁移前自动备份数据库。Windows 入口拆成安装脚本和启动脚本，并增加公开发布检查脚本，防止误把私有分支或数据库推到 GitHub。

**技术栈：** FastAPI、SQLite、pytest、React、Vite、TypeScript、PowerShell、Windows batch、Git。

---

## 范围检查

本计划覆盖一个完整的开源准备切片：分支安全、公开数据隔离、数据库迁移、Windows 安装启动、发布检查和文档。公开 `main` 分支必须在数据库不再被 Git 跟踪、发布检查脚本可验证状态之后再创建。

## 文件结构

- 修改 `.gitignore`：忽略 SQLite 数据库和用户上传文件，仅保留 `backend/uploads/.gitkeep`。
- 从 Git 索引移除 `backend/app.db`：保留本地文件，不再让公开分支跟踪个人数据库。
- 修改 `backend/app/database.py`：默认数据库、上传目录、备份目录都解析到 `%LOCALAPPDATA%\InterviewKBLocal`，并由 `init_db()` 调用迁移器和默认种子数据。
- 新建 `backend/app/migration_runner.py`：发现迁移文件、备份旧库、执行待迁移脚本、写入 `schema_migrations`。
- 新建 `backend/app/migrations/__init__.py`：迁移包标记。
- 新建 `backend/app/migrations/0001_initial.py`：当前初始表结构。
- 修改 `backend/app/main.py`：从 `backend/app/database.py` 复用 `get_upload_dir()`，保持上传路径只有一个来源。
- 修改 `backend/tests/test_api.py`：增加默认路径、迁移记录、迁移前备份测试。
- 新建 `install.bat`：根目录双击安装入口。
- 新建 `start.bat`：根目录双击启动入口。
- 新建 `scripts/install.ps1`：检查 Python/Node/npm，创建虚拟环境，安装依赖，创建数据目录。
- 新建 `scripts/start.ps1`：使用虚拟环境启动后端，启动前端，打开浏览器，关闭时清理进程。
- 修改 `run.bat`：兼容入口，调用 `start.bat`。
- 修改 `启动.bat`：兼容入口，调用 `start.bat`。
- 新建 `scripts/check-public-ready.ps1`：检查当前分支、远端、数据库跟踪、上传文件跟踪、测试和前端构建。
- 修改 `README.md`：说明安装、启动、数据目录、迁移、分支模型、GitHub 仓库建议和发布流程。
- 新建 `LICENSE`：MIT 协议。

---

### 任务 1：分支、远端和个人数据库备份

**文件：**
- 不修改代码文件。
- 本地数据副本：`%LOCALAPPDATA%\InterviewKBLocal\app.db`
- 本地备份副本：`%LOCALAPPDATA%\InterviewKBLocal\backups\app-before-open-source-readiness.db`

- [ ] **步骤 1：确认当前工作区状态**

运行：

```powershell
git status --short --branch
git remote -v
```

预期：

```text
当前分支可能仍是旧名称。
backend/app.db 可能存在本地改动。
暂存区没有无关文件。
origin 指向当前 Gitee 仓库。
```

- [ ] **步骤 2：将当前分支重命名为 `private`**

运行：

```powershell
git branch -m private
git status --short --branch
```

预期：

```text
当前分支名为 private。
backend/app.db 仍保留在本地，没有丢失。
```

- [ ] **步骤 3：将 Gitee 远端重命名为 `gitee-private`**

运行：

```powershell
git remote rename origin gitee-private
git remote -v
```

预期：

```text
gitee-private 的 fetch 和 push 都指向现有 Gitee 仓库。
在用户提供 GitHub 地址前，不配置 github-public。
```

- [ ] **步骤 4：复制当前数据库到 Windows 应用数据目录**

运行：

```powershell
$dataRoot = Join-Path $env:LOCALAPPDATA "InterviewKBLocal"
$backupRoot = Join-Path $dataRoot "backups"
New-Item -ItemType Directory -Force -Path $dataRoot, $backupRoot | Out-Null
Copy-Item -LiteralPath "backend\app.db" -Destination (Join-Path $dataRoot "app.db") -Force
Copy-Item -LiteralPath "backend\app.db" -Destination (Join-Path $backupRoot "app-before-open-source-readiness.db") -Force
Get-Item (Join-Path $dataRoot "app.db"), (Join-Path $backupRoot "app-before-open-source-readiness.db")
```

预期：

```text
两个数据库副本都存在，且文件大小大于 0。
```

- [ ] **步骤 5：确认分支和远端操作不需要仓库提交**

`git branch -m` 和 `git remote rename` 只修改本地 Git 元数据，不需要 commit。不要提交 `backend/app.db`。

---

### 任务 2：数据路径默认值和数据库迁移器

**文件：**
- 修改：`backend/app/database.py`
- 新建：`backend/app/migration_runner.py`
- 新建：`backend/app/migrations/__init__.py`
- 新建：`backend/app/migrations/0001_initial.py`
- 修改：`backend/app/main.py`
- 修改：`backend/tests/test_api.py`

- [ ] **步骤 1：先写失败测试**

在 `backend/tests/test_api.py` 追加：

```python
import sqlite3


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
        connection.execute("CREATE TABLE directions (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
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
```

- [ ] **步骤 2：运行新测试，确认失败**

运行：

```powershell
python -m pytest backend/tests/test_api.py::test_default_paths_use_local_appdata backend/tests/test_api.py::test_init_db_records_initial_migration backend/tests/test_api.py::test_init_db_backs_up_existing_database_before_migration -q
```

预期：

```text
测试失败，因为 get_backup_dir、get_upload_dir 和 schema_migrations 尚未实现到 backend.app.database。
```

- [ ] **步骤 3：替换 `backend/app/database.py` 的路径和初始化逻辑**

实现：

```python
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
```

- [ ] **步骤 4：新建 `backend/app/migration_runner.py`**

写入：

```python
import importlib.util
import shutil
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from sqlite3 import Connection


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


def backup_database(db_path: Path, backup_dir: Path) -> Path | None:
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
```

- [ ] **步骤 5：新建初始迁移文件**

新建空文件：

```text
backend/app/migrations/__init__.py
```

新建 `backend/app/migrations/0001_initial.py`：

```python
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
```

- [ ] **步骤 6：让 `backend/app/main.py` 使用统一上传目录**

修改导入：

```python
from .database import get_connection, get_upload_dir, init_db, iter_connection
```

删除导入：

```python
from .seed import seed_defaults
```

删除本地函数：

```python
def get_upload_dir() -> Path:
    default_path = Path(__file__).resolve().parents[1] / "uploads"
    return Path(os.environ.get("INTERVIEW_KB_UPLOAD_DIR", str(default_path)))
```

删除 `create_app()` 中的显式种子数据调用：

```python
with get_connection() as connection:
    seed_defaults(connection)
```

如果删除后 `os` 不再使用，也删除 `import os`。

- [ ] **步骤 7：运行后端测试**

运行：

```powershell
python -m pytest backend/tests/test_api.py -q
```

预期：

```text
所有后端测试通过。
```

- [ ] **步骤 8：提交迁移和数据路径改动**

运行：

```powershell
git add backend/app/database.py backend/app/main.py backend/app/migration_runner.py backend/app/migrations/__init__.py backend/app/migrations/0001_initial.py backend/tests/test_api.py
git commit -m "feat: add local app data migrations"
```

预期：

```text
提交不包含 backend/app.db。
```

---

### 任务 3：停止跟踪仓库内数据库和上传数据

**文件：**
- 修改：`.gitignore`
- 仅从 Git 索引移除：`backend/app.db`
- 继续跟踪：`backend/uploads/.gitkeep`

- [ ] **步骤 1：更新 `.gitignore`**

替换为：

```gitignore
.venv/
venv/
backend/.venv/
__pycache__/
*.pyc

*.db
backend/*.db

backend/uploads/*
!backend/uploads/.gitkeep

.pytest_cache/
pytest-cache-files-*/

node_modules/
dist/
frontend/dist/
*.tsbuildinfo

.env
.env.*
.superpowers/
```

- [ ] **步骤 2：从 Git 跟踪中移除数据库，但保留本地文件**

运行：

```powershell
git rm --cached backend/app.db
git status --short
Test-Path backend\app.db
```

预期：

```text
backend/app.db 在 Git 中表现为 staged deleted。
本地 backend/app.db 文件仍存在。
```

- [ ] **步骤 3：确认已跟踪文件不再包含数据库**

运行：

```powershell
git ls-files | Select-String -Pattern '\.db$|backend/app\.db'
```

预期：

```text
无输出。
```

- [ ] **步骤 4：提交忽略规则和索引清理**

运行：

```powershell
git add .gitignore
git commit -m "chore: stop tracking local database"
```

预期：

```text
提交移除 backend/app.db 的 Git 跟踪，并更新 .gitignore。
```

---

### 任务 4：Windows 安装和启动脚本

**文件：**
- 新建：`install.bat`
- 新建：`start.bat`
- 新建：`scripts/install.ps1`
- 新建：`scripts/start.ps1`
- 修改：`run.bat`
- 修改：`启动.bat`

- [ ] **步骤 1：新建 `install.bat`**

内容：

```bat
@echo off
chcp 65001 >nul
set "ROOT=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%scripts\install.ps1"
pause
```

- [ ] **步骤 2：新建 `start.bat`**

内容：

```bat
@echo off
chcp 65001 >nul
set "ROOT=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%scripts\start.ps1"
pause
```

- [ ] **步骤 3：新建 `scripts/install.ps1`**

内容：

```powershell
param(
  [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$venv = Join-Path $backend ".venv"
$dataRoot = Join-Path $env:LOCALAPPDATA "InterviewKBLocal"
$uploadRoot = Join-Path $dataRoot "uploads"
$backupRoot = Join-Path $dataRoot "backups"

function Assert-Command {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Name,
    [Parameter(Mandatory = $true)]
    [string]$InstallHint
  )

  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "$Name was not found. $InstallHint"
  }
}

Write-Host "Interview KB Local installer" -ForegroundColor Cyan
Write-Host "Project path: $root"

Assert-Command -Name "python" -InstallHint "Install Python from https://www.python.org/downloads/ and enable Add python.exe to PATH."
Assert-Command -Name "node" -InstallHint "Install Node.js LTS from https://nodejs.org/."
Assert-Command -Name "npm" -InstallHint "Install Node.js LTS from https://nodejs.org/."

New-Item -ItemType Directory -Force -Path $dataRoot, $uploadRoot, $backupRoot | Out-Null
Write-Host "Data directory: $dataRoot"

if ($CheckOnly) {
  Write-Host "CheckOnly completed. Dependencies were not installed." -ForegroundColor Green
  exit 0
}

if (-not (Test-Path $venv)) {
  Write-Host "Creating Python virtual environment..."
  python -m venv $venv
}

$python = Join-Path $venv "Scripts\python.exe"
if (-not (Test-Path $python)) {
  throw "Virtual environment python was not found at $python"
}

Write-Host "Installing backend dependencies..."
& $python -m pip install --upgrade pip
& $python -m pip install -r (Join-Path $backend "requirements.txt")

Write-Host "Installing frontend dependencies..."
Push-Location $frontend
cmd /d /c npm ci
if ($LASTEXITCODE -ne 0) {
  throw "Frontend dependency installation failed."
}
Pop-Location

Write-Host "Installation completed." -ForegroundColor Green
```

- [ ] **步骤 4：新建 `scripts/start.ps1`**

基于现有 `scripts/start-local.ps1` 的进程生命周期逻辑实现，但不在启动阶段安装依赖；后端必须通过 `backend\.venv\Scripts\python.exe` 启动。脚本顶部使用：

```powershell
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$python = Join-Path $backend ".venv\Scripts\python.exe"
$backendUrl = "http://127.0.0.1:8000"
$frontendPort = 5173
$frontendUrl = "http://localhost:$frontendPort"
$dataRoot = Join-Path $env:LOCALAPPDATA "InterviewKBLocal"
$dbPath = Join-Path $dataRoot "app.db"
$uploadRoot = Join-Path $dataRoot "uploads"
$backupRoot = Join-Path $dataRoot "backups"

Write-Host "Interview KB Local launcher" -ForegroundColor Cyan
Write-Host "Project path: $root"
Write-Host "Database file: $dbPath"
Write-Host "Uploads: $uploadRoot"
Write-Host "Backups: $backupRoot"

if (-not (Test-Path $python)) {
  throw "Backend virtual environment was not found. Run install.bat first."
}

if (-not (Test-Path (Join-Path $frontend "node_modules"))) {
  throw "Frontend dependencies were not found. Run install.bat first."
}

$env:INTERVIEW_KB_DB = $dbPath
$env:INTERVIEW_KB_UPLOAD_DIR = $uploadRoot
$env:INTERVIEW_KB_BACKUP_DIR = $backupRoot
```

后端启动块使用：

```powershell
$backendService = Start-LocalService `
  -Name "backend" `
  -FilePath $python `
  -ArgumentList @("-m", "uvicorn", "app.main:app", "--reload", "--host", "127.0.0.1", "--port", "8000") `
  -WorkingDirectory $backend
```

保留现有 `Stop-ProcessTree`、`Clear-ProjectPort`、`Find-AvailablePort`、服务 readiness 检查、打开浏览器和 finally 清理流程。

- [ ] **步骤 5：让旧入口调用 `start.bat`**

`run.bat` 内容：

```bat
@echo off
chcp 65001 >nul
call "%~dp0start.bat"
```

`启动.bat` 内容：

```bat
@echo off
chcp 65001 >nul
call "%~dp0start.bat"
```

- [ ] **步骤 6：检查 PowerShell 脚本语法**

运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "[scriptblock]::Create((Get-Content -Raw scripts\install.ps1)) | Out-Null; [scriptblock]::Create((Get-Content -Raw scripts\start.ps1)) | Out-Null; 'syntax ok'"
```

预期：

```text
syntax ok
```

- [ ] **步骤 7：运行安装器检查模式**

运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install.ps1 -CheckOnly
```

预期：

```text
命令打印项目路径和数据目录，验证 Python、Node.js、npm 存在，然后以 exit code 0 退出。
```

- [ ] **步骤 8：提交脚本**

运行：

```powershell
git add install.bat start.bat scripts/install.ps1 scripts/start.ps1 run.bat "启动.bat"
git commit -m "feat: add Windows install and start scripts"
```

预期：

```text
提交只包含安装和启动脚本。
```

---

### 任务 5：公开发布检查脚本

**文件：**
- 新建：`scripts/check-public-ready.ps1`

- [ ] **步骤 1：新建 `scripts/check-public-ready.ps1`**

内容：

```powershell
param(
  [switch]$AllowPrivateBranch,
  [switch]$SkipTests,
  [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$currentBranch = (git -C $root branch --show-current).Trim()
$trackedFiles = git -C $root ls-files

if ($currentBranch -eq "private" -and -not $AllowPrivateBranch) {
  throw "Current branch is private. Switch to main before publishing to GitHub."
}

$forbiddenPatterns = @(
  '\.db$',
  '^backend/app\.db$',
  '^backend/uploads/(?!\.gitkeep$)'
)

foreach ($file in $trackedFiles) {
  foreach ($pattern in $forbiddenPatterns) {
    if ($file -match $pattern) {
      throw "Forbidden tracked file for public release: $file"
    }
  }
}

$remotes = git -C $root remote -v
foreach ($line in $remotes) {
  if ($line -match '^github-public\s+' -and $line -match 'gitee\.com') {
    throw "github-public remote points to Gitee. Fix remote configuration before publishing."
  }
}

if (-not $SkipTests) {
  python -m pytest backend/tests/test_api.py -q
}

if (-not $SkipBuild) {
  Push-Location (Join-Path $root "frontend")
  cmd /d /c npm run build
  if ($LASTEXITCODE -ne 0) {
    throw "Frontend build failed."
  }
  Pop-Location
}

Write-Host "Public readiness checks passed." -ForegroundColor Green
```

- [ ] **步骤 2：检查脚本语法**

运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "[scriptblock]::Create((Get-Content -Raw scripts\check-public-ready.ps1)) | Out-Null; 'syntax ok'"
```

预期：

```text
syntax ok
```

- [ ] **步骤 3：确认脚本会拦截 private 分支**

在 `private` 上运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-public-ready.ps1 -SkipTests -SkipBuild
```

预期：

```text
命令失败，提示 Current branch is private.
```

- [ ] **步骤 4：确认显式允许 private 检查时可以通过**

运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-public-ready.ps1 -AllowPrivateBranch -SkipTests -SkipBuild
```

预期：

```text
Public readiness checks passed.
```

- [ ] **步骤 5：提交发布检查脚本**

运行：

```powershell
git add scripts/check-public-ready.ps1
git commit -m "chore: add public readiness checks"
```

预期：

```text
提交新增一个 PowerShell 脚本。
```

---

### 任务 6：公开 README 和许可证

**文件：**
- 修改：`README.md`
- 新建：`LICENSE`

- [ ] **步骤 1：将 README 替换为公开用户文档**

结构：

````markdown
# Interview KB Local

本地优先的面试准备知识库，用于维护技术方向、简历项目、面试问答、图片素材和导出内容。应用默认把数据保存在 Windows 用户目录，不会把个人数据库写进 Git 仓库。

## 功能

- 技术方向管理。
- 简历项目管理。
- 面试问答管理。
- 富文本答案编辑和图片上传。
- 关键词、方向、项目和标签筛选。
- Markdown 和 JSON 导出。
- SQLite 本地存储。
- 启动时自动数据库迁移，迁移前自动备份。

## Windows 快速开始

```powershell
git clone https://github.com/lxcz995/interview-kb-local.git
cd interview-kb-local
.\install.bat
.\start.bat
```

如果 `install.bat` 提示缺少 Python 或 Node.js，请先安装：

- Python: https://www.python.org/downloads/
- Node.js LTS: https://nodejs.org/

安装 Python 时勾选 `Add python.exe to PATH`。

## 数据位置

默认数据目录：

```text
%LOCALAPPDATA%\InterviewKBLocal\
```

默认文件：

```text
%LOCALAPPDATA%\InterviewKBLocal\app.db
%LOCALAPPDATA%\InterviewKBLocal\uploads\
%LOCALAPPDATA%\InterviewKBLocal\backups\
```

可以用环境变量覆盖：

```powershell
$env:INTERVIEW_KB_DB="D:\InterviewKB\app.db"
$env:INTERVIEW_KB_UPLOAD_DIR="D:\InterviewKB\uploads"
$env:INTERVIEW_KB_BACKUP_DIR="D:\InterviewKB\backups"
.\start.bat
```

## 开发命令

后端测试：

```powershell
python -m pytest backend/tests/test_api.py -q
```

前端构建：

```powershell
cd frontend
cmd /d /c npm run build
```

公开发布检查：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-public-ready.ps1
```

## 分支策略

- `main`：公开主线。
- `feature/*`：公开功能开发。
- `fix/*`：公开修复。
- `private`：作者私人使用分支，不推送到 GitHub。

## License

MIT
````

如果执行前用户提供了不同的 GitHub URL，用用户提供的 URL 替换 `https://github.com/lxcz995/interview-kb-local.git`。

- [ ] **步骤 2：新建 MIT License**

`LICENSE` 内容：

```text
MIT License

Copyright (c) 2026

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

- [ ] **步骤 3：运行文档相关检查**

运行：

```powershell
git ls-files | Select-String -Pattern '\.db$|backend/app\.db'
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-public-ready.ps1 -AllowPrivateBranch -SkipTests -SkipBuild
```

预期：

```text
第一条命令没有输出已跟踪数据库文件。
第二条命令输出 Public readiness checks passed.
```

- [ ] **步骤 4：提交 README 和许可证**

运行：

```powershell
git add README.md LICENSE
git commit -m "docs: add public setup guide"
```

预期：

```text
提交包含 README.md 和 LICENSE。
```

---

### 任务 7：创建公开分支前的完整验证

**文件：**
- 不修改代码文件。

- [ ] **步骤 1：运行后端测试**

运行：

```powershell
python -m pytest backend/tests/test_api.py -q
```

预期：

```text
所有后端测试通过。
```

- [ ] **步骤 2：运行前端构建**

运行：

```powershell
Push-Location frontend
cmd /d /c npm run build
Pop-Location
```

预期：

```text
Vite 生产构建以 exit code 0 结束。
```

- [ ] **步骤 3：在 private 检查模式下运行公开发布检查**

运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-public-ready.ps1 -AllowPrivateBranch
```

预期：

```text
Public readiness checks passed.
```

- [ ] **步骤 4：确认 Git 状态**

运行：

```powershell
git status --short --branch
```

预期：

```text
当前分支是 private。
工作区干净；数据库文件只作为被忽略的本地数据存在。
```

---

### 任务 8：创建干净的公开 `main` 分支

**文件：**
- Git 分支状态。

- [ ] **步骤 1：从已验证工作树创建无历史公开分支**

在 `private` 上完成任务 7 后运行：

```powershell
git switch --orphan main
git rm -r --cached .
git add -A
git status --short
```

预期：

```text
公开源码文件都作为新增文件进入暂存区。
backend/app.db 没有进入暂存区。
没有任何 *.db 文件进入暂存区。
```

- [ ] **步骤 2：提交公开分支根提交**

运行：

```powershell
git commit -m "chore: prepare public main"
```

预期：

```text
新的 main 分支拥有一个没有父提交的根提交。
```

- [ ] **步骤 3：在 `main` 上运行公开发布检查**

运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-public-ready.ps1
```

预期：

```text
Public readiness checks passed.
```

- [ ] **步骤 4：将 `private` 与公开历史连接，但不改变 private 文件内容**

运行：

```powershell
git switch private
git merge --allow-unrelated-histories -s ours main -m "chore: connect public main history"
```

预期：

```text
private 记录 main 已合入，但保留 private 当前工作树。
后续从 main 合入 private 时不再需要 --allow-unrelated-histories。
```

- [ ] **步骤 5：将 `private` 推到 Gitee**

运行：

```powershell
git push -u gitee-private private
```

预期：

```text
private 只推送到 Gitee。
```

- [ ] **步骤 6：用户提供 GitHub 地址后添加公开远端**

如果用户确认 GitHub 地址为 `https://github.com/lxcz995/interview-kb-local.git`，运行：

```powershell
git remote add github-public https://github.com/lxcz995/interview-kb-local.git
git remote -v
```

预期：

```text
github-public 指向 GitHub。
gitee-private 指向 Gitee。
```

如果用户提供了不同 GitHub URL，使用用户提供的地址。

- [ ] **步骤 7：推送 `main` 到 GitHub**

运行：

```powershell
git switch main
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-public-ready.ps1
git push -u github-public main
```

预期：

```text
main 推送到 GitHub。
private 没有推送到 GitHub。
```

- [ ] **步骤 8：打第一个公开版本标签**

运行：

```powershell
git tag v0.1.0
git push github-public v0.1.0
```

预期：

```text
GitHub 上存在 v0.1.0 标签，指向已验证的 public main 提交。
```

---

## 最终验证清单

- [ ] 在 `main` 上运行 `git ls-files | Select-String -Pattern '\.db$|backend/app\.db'`，没有输出数据库文件。
- [ ] `python -m pytest backend/tests/test_api.py -q` 通过。
- [ ] 在 `frontend` 目录运行 `cmd /d /c npm run build` 通过。
- [ ] 在 `main` 上运行 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-public-ready.ps1` 通过。
- [ ] 启动应用后 `%LOCALAPPDATA%\InterviewKBLocal\app.db` 存在。
- [ ] 迁移已有数据库时，`%LOCALAPPDATA%\InterviewKBLocal\backups\` 生成备份。
- [ ] `git remote -v` 显示 `gitee-private` 指向 Gitee，`github-public` 指向 GitHub。
- [ ] 推送 GitHub 前，`git branch --show-current` 输出 `main`。
- [ ] 推送 Gitee 前，`git branch --show-current` 输出 `private`。
