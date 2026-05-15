# 本地求职知识库 MVP 设计规格

## 目标

构建一个可在本地运行的求职面试知识库，用于维护技术方向问题、答案、简历项目，以及项目相关的面试追问。

## 已确认布局

MVP 使用你已经确认的三栏工作台布局：

- 左侧：技术方向与简历项目导航。
- 中间：可搜索、可筛选的问题列表。
- 右侧：问答详情编辑区。
- 顶部：关键词搜索与新增入口。

这是一个面向个人高频维护的本地工具，不做营销页或登录页。

## 架构

项目采用前后端分离：

- 后端使用 FastAPI，负责本地 SQLite 数据存储、CRUD、搜索筛选、初始化种子数据和导出接口。
- 前端使用 React + Vite + TypeScript + TailwindCSS，负责三栏工作台界面、表单编辑、筛选状态和导出入口。
- 所有数据保存在 `backend/app.db`，不依赖云端服务，不需要登录。

## 数据模型

`directions` 表用于维护技术方向：

- `id`
- `name`
- `created_at`
- `updated_at`

`projects` 表用于维护简历项目：

- `id`
- `name`
- `description`
- `tech_stack`
- `responsibilities`
- `challenges`
- `solutions`
- `highlights`
- `created_at`
- `updated_at`

`qas` 表用于维护问答：

- `id`
- `question`
- `answer`
- `direction_id`
- `project_id`
- `tags`
- `difficulty`
- `created_at`
- `updated_at`

MVP 阶段标签使用逗号分隔字符串存储和展示，避免过早引入复杂多表标签系统。

## 核心功能

- 新增、编辑、删除技术方向。
- 新增、编辑、删除简历项目。
- 新增、编辑、删除问答记录。
- 问答可绑定到某个简历项目，用于维护项目追问。
- 支持按关键词搜索问题、答案和标签。
- 支持按方向、项目、标签筛选问答。
- 支持将全部问答导出为 Markdown 和 JSON。
- 首次启动时初始化默认方向：SfM、SLAM、3DGS、4DGS。

## API 设计

- `GET /api/directions`
- `POST /api/directions`
- `PUT /api/directions/{id}`
- `DELETE /api/directions/{id}`
- `GET /api/projects`
- `POST /api/projects`
- `PUT /api/projects/{id}`
- `DELETE /api/projects/{id}`
- `GET /api/qas`
- `POST /api/qas`
- `PUT /api/qas/{id}`
- `DELETE /api/qas/{id}`
- `GET /api/export/json`
- `GET /api/export/markdown`

## 错误处理

后端在实体不存在时返回 `404`。如果删除方向或项目会影响已有问答，返回 `400` 并提示先处理关联问答。前端显示简洁状态提示，保存失败时保留用户正在编辑的内容。

## 验证方式

后端使用 pytest 和临时 SQLite 数据库验证核心行为：默认方向初始化、项目创建、问答创建与项目绑定、关键词/标签/项目筛选，以及 JSON/Markdown 导出。

前端使用 TypeScript 编译和 Vite 生产构建验证类型与打包结果。
