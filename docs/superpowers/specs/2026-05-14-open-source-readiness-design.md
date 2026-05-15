# 开源准备与私有数据维护设计

## 目标

将当前本地求职知识库整理成适合开源的项目，同时保留作者自己的私有数据和私有使用分支。开源代码应方便 Windows 用户 clone 后快速安装、启动和升级；私有分支应能持续同步公开主线的新功能，但不会被推送到 GitHub。

## 已确认决策

- 开源分支不跟踪 `backend/app.db`，首次启动时自动创建用户自己的 SQLite 数据库。
- 私有内容分支命名为 `private`，只推送到 Gitee 私有远端。
- GitHub 公开主线命名为 `main`，只包含公开代码、脚本、文档、迁移逻辑和默认种子数据。
- Windows 安装器采用轻量模式：检查 Python 和 Node.js，缺失时提示安装；存在时自动安装项目依赖。
- 数据库迁移在应用启动时自动执行，迁移前自动备份数据库，迁移失败时停止启动并保留原库。
- 后续 GitHub 仓库建议命名为 `interview-kb-local`。

## 分支与远端策略

分支职责如下：

```text
private        私人使用分支，只推 Gitee 私有远端
main           GitHub 开源主线，只放公开代码
feature/*      从 main 拉出，用于公开新功能开发
fix/*          从 main 拉出，用于公开 bugfix
v*             从 main 打版本标签，例如 v0.2.0
```

远端命名如下：

```text
gitee-private  -> Gitee 私有仓库
github-public  -> GitHub 公开仓库
```

推送纪律：

- `private` 只推送到 `gitee-private`。
- `main`、`feature/*`、`fix/*` 和版本 tag 只推送到 `github-public`。
- 不把 `private` 推送到 `github-public`。
- 不把 `backend/app.db`、其他 `*.db`、用户上传文件或 `.env` 放入 `main`。

公开开发流程：

```text
main -> feature/* 或 fix/* -> main -> tag
```

私有同步流程：

```text
main -> private
```

当公开主线稳定后，在 `private` 分支合入 `main`，然后启动应用。启动过程中的自动迁移负责升级个人数据库。

## GitHub 仓库建议

推荐仓库名：

```text
interview-kb-local
```

推荐描述：

```text
A local-first interview preparation knowledge base for Windows, built with FastAPI, React, and SQLite.
```

推荐 topics：

```text
interview-prep
knowledge-base
local-first
fastapi
react
sqlite
windows
```

推荐开源协议为 MIT。该协议简单、宽松，适合本项目作为个人工具开源并允许别人复用。

## Windows 安装与启动

根目录提供两个用户入口：

```text
install.bat
start.bat
```

脚本实现放在：

```text
scripts/install.ps1
scripts/start.ps1
```

`install.bat` 负责安装和更新依赖：

- 检查 Python 是否可用。
- 检查 Node.js 和 npm 是否可用。
- 如果缺失，打印清晰的安装链接或 `winget` 提示并退出。
- 创建 `backend/.venv`。
- 安装 `backend/requirements.txt`。
- 使用 `frontend/package-lock.json` 安装前端依赖。
- 创建本机数据目录。

`start.bat` 负责启动应用：

- 检查后端虚拟环境和前端依赖是否存在。
- 启动 FastAPI 后端。
- 启动 Vite 前端服务或本地预览服务。
- 打开浏览器。
- 关闭窗口或中断时停止后端和前端进程。

默认数据目录从仓库内迁移到 Windows 用户目录：

```text
%LOCALAPPDATA%\InterviewKBLocal\app.db
%LOCALAPPDATA%\InterviewKBLocal\uploads\
%LOCALAPPDATA%\InterviewKBLocal\backups\
```

保留环境变量覆盖能力：

```text
INTERVIEW_KB_DB
INTERVIEW_KB_UPLOAD_DIR
INTERVIEW_KB_BACKUP_DIR
```

这样代码仓库和用户数据分离，clone、pull、切分支不会直接影响个人数据库。

## 数据库迁移与备份

新增迁移记录表：

```text
schema_migrations
  version
  name
  applied_at
```

迁移文件放在：

```text
backend/app/migrations/
  0001_initial.py
  0002_add_image_uploads.py
```

启动时数据库流程：

```text
解析数据库路径
如果数据库存在，备份到 backups/app-YYYYMMDD-HHMMSS.db
读取当前 schema version
按顺序执行未应用迁移
迁移全部成功后启动应用
迁移失败则停止启动，保留原数据库和备份
执行幂等默认种子数据
```

迁移测试覆盖：

- 空数据库首次初始化。
- 旧版本数据库迁移到新版本。
- 迁移后原有方向、项目、问答和上传引用仍可读取。
- 新字段或新表存在。
- 迁移失败时不会破坏原数据库。

## 版本维护

采用语义化版本：

```text
v0.1.0  当前稳定 MVP 整理后的首个开源版
v0.2.0  有新功能或数据库 schema 变化
v0.2.1  bugfix，不改变数据结构
v1.0.0  数据迁移、安装启动、核心功能都稳定后
```

版本发布从 `main` 打 tag。包含数据库 schema 变化的版本必须附带迁移文件和迁移测试。

## 私有分支更新流程

GitHub 公开远端建立后，私有分支同步公开更新：

```powershell
git switch private
git fetch github-public
git merge github-public/main
.\start.bat
```

如果公开远端尚未建立，可先在本地同步：

```powershell
git switch private
git merge main
.\start.bat
```

启动应用后，迁移系统自动备份并升级个人数据库。

## 开源前检查

新增一个公开发布检查脚本：

```text
scripts/check-public-ready.ps1
```

检查内容：

- 当前分支不是 `private`。
- 即将推送的远端不是 `gitee-private`。
- `git ls-files` 不包含 `backend/app.db` 或其他 `*.db`。
- `git ls-files` 不包含用户上传文件。
- `.gitignore` 覆盖数据库、上传文件、虚拟环境、前端构建产物和本地环境文件。
- 后端测试通过。
- 前端构建通过。
- 空数据目录首次启动成功。
- 旧数据库迁移测试通过。

## 实施边界

本设计只定义开源准备、分支管理、Windows 安装启动、数据库迁移和版本维护。它不改变当前产品功能，不重设计前端界面，不引入云端服务，也不要求用户注册登录。
