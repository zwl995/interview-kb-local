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

推荐从 GitHub Releases 下载 zip，解压后运行：

```powershell
.\install.bat
.\start.bat
```

如果你想从源码获取：

```powershell
git clone https://github.com/zwl995/interview-kb-local.git
cd interview-kb-local
.\install.bat
.\start.bat
```

如果 `install.bat` 提示缺少 Python 或 Node.js，请先安装：

- Python: https://www.python.org/downloads/
- Node.js LTS: https://nodejs.org/

安装 Python 时勾选 `Add python.exe to PATH`。

`install.bat` 会安装依赖并尝试创建桌面快捷方式。之后日常使用可以双击桌面的 `Interview KB Local`，也可以在项目目录运行 `start.bat`。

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

生成 release zip：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\package-release.ps1 -Version v0.1.1
```

生成的文件会放在：

```text
releases\interview-kb-local-v0.1.1.zip
```

## 分支策略

- `main`：公开主线。
- `feature/*`：公开功能开发。
- `fix/*`：公开修复。
- `private`：作者私人使用分支，不推送到 GitHub。

## License

MIT
