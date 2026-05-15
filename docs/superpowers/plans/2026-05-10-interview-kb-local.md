# 本地求职知识库实施计划

> **给 agentic workers 的要求：** 实施本计划时必须使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans`，并按任务逐项执行。步骤使用复选框（`- [ ]`）追踪。

**目标：** 使用 FastAPI、SQLite、React、Vite、TypeScript 和 TailwindCSS 构建一个可本地运行的求职面试知识库 MVP。

**架构：** FastAPI 后端提供 CRUD、搜索筛选和导出 API，并使用本地 SQLite 持久化数据。React 前端渲染已确认的三栏工作台，通过一个小型类型化 API 客户端调用后端。

**技术栈：** FastAPI、Uvicorn、Pydantic、SQLite、pytest、React、Vite、TypeScript、TailwindCSS。

---

## 项目目录结构

```text
interview-kb-local/
  backend/
    app/
      __init__.py
      database.py
      main.py
      models.py
      schemas.py
      seed.py
    tests/
      test_api.py
    requirements.txt
  frontend/
    src/
      App.tsx
      api.ts
      main.tsx
      styles.css
      types.ts
    index.html
    package.json
    postcss.config.js
    tailwind.config.js
    tsconfig.json
    tsconfig.node.json
    vite.config.ts
  docs/
    superpowers/
      plans/
      specs/
  .gitignore
  README.md
```

### 任务 1：后端 API

**文件：**
- 新建：`backend/app/database.py`
- 新建：`backend/app/main.py`
- 新建：`backend/app/models.py`
- 新建：`backend/app/schemas.py`
- 新建：`backend/app/seed.py`
- 新建：`backend/tests/test_api.py`
- 新建：`backend/requirements.txt`

- [ ] **步骤 1：先写失败测试**

创建一个 pytest，用临时 SQLite 数据库初始化应用，断言默认方向存在，创建简历项目，创建绑定项目的问答，按关键词/标签/项目筛选，并验证 JSON 和 Markdown 导出。

- [ ] **步骤 2：运行后端测试，确认失败**

运行：`python -m pytest backend/tests/test_api.py -q`

预期：失败，因为后端模块尚未实现。

- [ ] **步骤 3：实现 FastAPI 应用**

实现 SQLite 建表、默认方向初始化、CRUD 接口、问答搜索筛选查询，以及 Markdown/JSON 导出接口。

- [ ] **步骤 4：再次运行后端测试，确认通过**

运行：`python -m pytest backend/tests/test_api.py -q`

预期：测试通过。

### 任务 2：前端工作台

**文件：**
- 新建：`frontend/src/App.tsx`
- 新建：`frontend/src/api.ts`
- 新建：`frontend/src/main.tsx`
- 新建：`frontend/src/styles.css`
- 新建：`frontend/src/types.ts`
- 新建：`frontend/index.html`
- 新建：`frontend/package.json`
- 新建：`frontend/postcss.config.js`
- 新建：`frontend/tailwind.config.js`
- 新建：`frontend/tsconfig.json`
- 新建：`frontend/tsconfig.node.json`
- 新建：`frontend/vite.config.ts`

- [ ] **步骤 1：添加类型和 API 客户端**

定义 `Direction`、`Project`、`QA` 和请求载荷类型。实现所有后端接口的 fetch 封装，并提供导出 URL。

- [ ] **步骤 2：实现三栏界面**

渲染左侧方向/项目导航，中间问答列表与筛选，右侧问答编辑器、项目编辑器、方向编辑器，以及导出按钮。

- [ ] **步骤 3：验证前端构建**

在 `frontend` 目录运行：`cmd /c npm install`，然后运行 `cmd /c npm run build`。

预期：生产构建成功。

### 任务 3：本地启动与 Gitee

**文件：**
- 新建：`README.md`
- 修改：`.gitignore`

- [ ] **步骤 1：编写中文启动文档**

记录后端虚拟环境创建、依赖安装、后端启动、前端依赖安装、前端启动，以及 Gitee 远端使用方式。

- [ ] **步骤 2：配置 Git**

将远端 `origin` 配置为 `https://gitee.com/lxcz995/interview-kb-local.git`，并使用提供的用户名和邮箱。

- [ ] **步骤 3：最终验证**

运行后端测试和前端构建。如果依赖安装因为网络限制失败，记录明确阻塞原因，并在 README 中保留可复现的启动命令。
