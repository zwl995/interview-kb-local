import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Box,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FolderPlus,
  Loader2,
  Play,
  Plus,
  Save,
  Search,
  Tag,
  Trash2,
  X
} from "lucide-react";
import { marked } from "marked";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createDirection,
  createProject,
  createQA,
  deleteDirection,
  deleteProject,
  deleteQA,
  fetchExportJson,
  fetchExportMarkdown,
  listDirections,
  listProjects,
  listQAs,
  updateDirection,
  updateProject,
  updateQA
} from "./api";
import { AnswerEditor, RichTextEditor } from "./AnswerEditor";
import { createInterviewItems, type InterviewMode } from "./interviewSession";
import type { Direction, Project, ProjectPayload, QA, QAPayload } from "./types";

interface SaveFilePickerType {
  description: string;
  accept: Record<string, string[]>;
}

interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: SaveFilePickerType[];
}

interface FileSystemWritableFileStream {
  write(data: BlobPart): Promise<void>;
  close(): Promise<void>;
}

interface FileSystemFileHandle {
  createWritable(): Promise<FileSystemWritableFileStream>;
}

declare global {
  interface Window {
    showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandle>;
  }
}

const blankQA: QAPayload = {
  question: "",
  answer: "",
  direction_id: null,
  project_id: null,
  tags: "",
  difficulty: "中等"
};

const blankProject: ProjectPayload = {
  name: "",
  description: "",
  tech_stack: "",
  responsibilities: "",
  challenges: "",
  solutions: "",
  highlights: ""
};

type EditorMode = "qa" | "project" | "direction";
type ToastTone = "info" | "success" | "error";
type ProjectRichTextField = Exclude<keyof ProjectPayload, "name" | "tech_stack">;

const projectRichTextFields: Array<{ key: ProjectRichTextField; label: string }> = [
  { key: "description", label: "项目描述" },
  { key: "responsibilities", label: "我的职责" },
  { key: "challenges", label: "难点" },
  { key: "solutions", label: "解决方案" },
  { key: "highlights", label: "亮点" }
];

function inferExportLabel(directionName: string | undefined, projectName: string | undefined, searchText: string, tagFilter: string) {
  if (directionName) return `${directionName}-问答`;
  if (projectName) return `${projectName}-问答`;
  if (searchText.trim()) return `${searchText.trim()}-问答`;
  if (tagFilter.trim()) return `${tagFilter.trim()}-问答`;
  return "全部问答";
}

function sanitizeFileName(name: string) {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.\-\s]+|[.\-\s]+$/g, "");
  return (cleaned || "导出问答").slice(0, 80);
}

const directionPillClasses = ["pill-blue", "pill-sky", "pill-cyan", "pill-violet", "pill-rose", "pill-emerald"];
const tagPillClasses = ["pill-sky", "pill-cyan", "pill-emerald", "pill-amber", "pill-violet", "pill-rose"];

function splitTags(tags: string) {
  return tags
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function stableHash(value: string) {
  return [...value].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 0);
}

function getStablePillClass(value: string | null | undefined, classes: string[]) {
  const normalized = value?.trim();
  if (!normalized) return "pill-slate";
  return classes[stableHash(normalized) % classes.length];
}

function getDirectionPillClass(name?: string | null) {
  return getStablePillClass(name, directionPillClasses);
}

function getTagPillClass(tag: string) {
  return getStablePillClass(tag, tagPillClasses);
}

function getDifficultyPillClass(difficulty: string) {
  const normalized = difficulty.trim().toLowerCase();
  if (normalized === "简单" || normalized === "easy") return "pill-difficulty-easy";
  if (normalized === "中等" || normalized === "medium") return "pill-difficulty-medium";
  if (normalized === "困难" || normalized === "hard") return "pill-difficulty-hard";
  return "pill-difficulty-unknown";
}

export default function App() {
  const [directions, setDirections] = useState<Direction[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [qas, setQas] = useState<QA[]>([]);
  const [referenceQAs, setReferenceQAs] = useState<QA[]>([]);
  const [selectedQA, setSelectedQA] = useState<QA | null>(null);
  const [qaDraft, setQaDraft] = useState<QAPayload>(blankQA);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [projectDraft, setProjectDraft] = useState<ProjectPayload>(blankProject);
  const [selectedDirection, setSelectedDirection] = useState<Direction | null>(null);
  const [directionName, setDirectionName] = useState("");
  const [mode, setMode] = useState<EditorMode>("qa");
  const [searchText, setSearchText] = useState("");
  const [activeDirectionId, setActiveDirectionId] = useState<number | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null);
  const [tagFilter, setTagFilter] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("");
  const [isInterviewMode, setIsInterviewMode] = useState(false);
  const [interviewRunMode, setInterviewRunMode] = useState<InterviewMode>("sequence");
  const [interviewDifficulty, setInterviewDifficulty] = useState("");
  const [interviewItems, setInterviewItems] = useState<QA[]>([]);
  const [interviewIndex, setInterviewIndex] = useState(0);
  const [isInterviewAnswerVisible, setIsInterviewAnswerVisible] = useState(false);
  const exportQuery = useMemo(
    () => ({
      search: searchText,
      direction_id: activeDirectionId,
      project_id: activeProjectId,
      tag: tagFilter,
      difficulty: difficultyFilter
    }),
    [activeDirectionId, activeProjectId, difficultyFilter, searchText, tagFilter]
  );
  const activeDirection = directions.find((direction) => direction.id === activeDirectionId) ?? null;
  const activeProject = projects.find((project) => project.id === activeProjectId) ?? null;
  const directionCounts = useMemo(() => {
    const counts = new Map<number, number>();
    qas.forEach((qa) => {
      if (qa.direction_id) counts.set(qa.direction_id, (counts.get(qa.direction_id) ?? 0) + 1);
    });
    return counts;
  }, [qas]);
  const projectCounts = useMemo(() => {
    const counts = new Map<number, number>();
    qas.forEach((qa) => {
      if (qa.project_id) counts.set(qa.project_id, (counts.get(qa.project_id) ?? 0) + 1);
    });
    return counts;
  }, [qas]);
  const [status, setStatus] = useState("正在加载本地知识库...");
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null);
  const [savingMode, setSavingMode] = useState<EditorMode | null>(null);

  const notify = useCallback((message: string, tone: ToastTone = "info") => {
    setStatus(message);
    setToast({ id: Date.now(), message, tone });
  }, []);

  const reloadMeta = useCallback(async () => {
    const [directionItems, projectItems] = await Promise.all([listDirections(), listProjects()]);
    setDirections(directionItems);
    setProjects(projectItems);
  }, []);

  const reloadQAs = useCallback(async () => {
    const [items, allItems] = await Promise.all([
      listQAs({
        search: searchText,
        direction_id: activeDirectionId,
        project_id: activeProjectId,
        tag: tagFilter,
        difficulty: difficultyFilter
      }),
      listQAs({})
    ]);
    setQas(items);
    setReferenceQAs(allItems);
    setSelectedQA((current) => {
      if (!current) return items[0] ?? null;
      return items.find((item) => item.id === current.id) ?? items[0] ?? null;
    });
  }, [activeDirectionId, activeProjectId, difficultyFilter, searchText, tagFilter]);

  useEffect(() => {
    reloadMeta()
      .then(reloadQAs)
      .then(() => setStatus("已连接本地 SQLite 知识库"))
      .catch((error: Error) => setStatus(error.message));
  }, [reloadMeta, reloadQAs]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!selectedQA) {
      setQaDraft(blankQA);
      return;
    }
    setQaDraft({
      question: selectedQA.question,
      answer: selectedQA.answer,
      direction_id: selectedQA.direction_id,
      project_id: selectedQA.project_id,
      tags: selectedQA.tags,
      difficulty: selectedQA.difficulty
    });
  }, [selectedQA]);

  useEffect(() => {
    if (!selectedProject) {
      setProjectDraft(blankProject);
      return;
    }
    setProjectDraft({
      name: selectedProject.name,
      description: selectedProject.description,
      tech_stack: selectedProject.tech_stack,
      responsibilities: selectedProject.responsibilities,
      challenges: selectedProject.challenges,
      solutions: selectedProject.solutions,
      highlights: selectedProject.highlights
    });
  }, [selectedProject]);

  useEffect(() => {
    setDirectionName(selectedDirection?.name ?? "");
  }, [selectedDirection]);

  const allTags = useMemo(() => {
    const tags = new Set<string>();
    qas.forEach((qa) => {
      splitTags(qa.tags).forEach((tag) => tags.add(tag));
    });
    return [...tags].sort();
  }, [qas]);

  async function exportCurrent(format: "markdown" | "json") {
    if (!window.showSaveFilePicker) {
      notify("当前浏览器不支持系统保存弹窗，请使用 Chrome 或 Edge。", "error");
      return;
    }

    const extension = format === "markdown" ? "md" : "json";
    const acceptMimeType = format === "markdown" ? "text/markdown" : "application/json";
    const blobMimeType = `${acceptMimeType};charset=utf-8`;
    const label = inferExportLabel(activeDirection?.name, activeProject?.name, searchText, tagFilter);
    const suggestedName = `${sanitizeFileName(label)}.${extension}`;

    try {
      notify("请选择导出文件保存位置...");
      const handle = await window.showSaveFilePicker({
        suggestedName,
        types: [
          {
            description: format === "markdown" ? "Markdown 文件" : "JSON 文件",
            accept: {
              [acceptMimeType]: [`.${extension}`]
            }
          }
        ]
      });
      notify("正在准备导出文件...");
      const content = format === "markdown" ? await fetchExportMarkdown(exportQuery) : await fetchExportJson(exportQuery);
      const writable = await handle.createWritable();
      await writable.write(new Blob([content], { type: blobMimeType }));
      await writable.close();
      notify(`已导出 ${suggestedName}`, "success");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        notify("已取消导出");
        return;
      }
      notify(error instanceof Error ? error.message : "导出失败", "error");
    }
  }

  async function saveQA() {
    if (!qaDraft.question.trim()) {
      notify("问题不能为空", "error");
      return;
    }
    setSavingMode("qa");
    notify("正在保存问答...");
    try {
      const saved = selectedQA ? await updateQA(selectedQA.id, qaDraft) : await createQA(qaDraft);
      await reloadMeta();
      await reloadQAs();
      setSelectedQA(saved);
      setMode("qa");
      notify("问答已保存", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "保存问答失败", "error");
    } finally {
      setSavingMode(null);
    }
  }

  async function removeQA() {
    if (!selectedQA) return;
    await deleteQA(selectedQA.id);
    setSelectedQA(null);
    await reloadQAs();
    notify("问答已删除", "success");
  }

  async function saveProject() {
    if (!projectDraft.name.trim()) {
      notify("项目名称不能为空", "error");
      return;
    }
    setSavingMode("project");
    notify("正在保存项目...");
    try {
      const saved = selectedProject
        ? await updateProject(selectedProject.id, projectDraft)
        : await createProject(projectDraft);
      await reloadMeta();
      setSelectedProject(saved);
      setMode("project");
      notify("项目已保存", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "保存项目失败", "error");
    } finally {
      setSavingMode(null);
    }
  }

  async function removeProject() {
    if (!selectedProject) return;
    await deleteProject(selectedProject.id);
    setSelectedProject(null);
    setActiveProjectId(null);
    await reloadMeta();
    await reloadQAs();
    notify("项目已删除", "success");
  }

  async function saveDirection() {
    if (!directionName.trim()) {
      notify("方向名称不能为空", "error");
      return;
    }
    setSavingMode("direction");
    notify("正在保存方向...");
    try {
      const saved = selectedDirection
        ? await updateDirection(selectedDirection.id, { name: directionName })
        : await createDirection({ name: directionName });
      await reloadMeta();
      setSelectedDirection(saved);
      setActiveDirectionId(saved.id);
      setMode("direction");
      notify("方向已保存", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "保存方向失败", "error");
    } finally {
      setSavingMode(null);
    }
  }

  async function removeDirection() {
    if (!selectedDirection) return;
    await deleteDirection(selectedDirection.id);
    setSelectedDirection(null);
    setActiveDirectionId(null);
    await reloadMeta();
    await reloadQAs();
    notify("方向已删除", "success");
  }

  function startNewQA() {
    setSelectedQA(null);
    setQaDraft({ ...blankQA, direction_id: activeDirectionId, project_id: activeProjectId });
    setMode("qa");
  }

  function openReferencedQA(referenceId: number) {
    const referencedQA = referenceQAs.find((qa) => qa.id === referenceId);
    if (!referencedQA) {
      notify(`引用问答 #${referenceId} 已不存在`, "error");
      return;
    }
    setSearchText("");
    setTagFilter("");
    setDifficultyFilter("");
    setActiveDirectionId(null);
    setActiveProjectId(null);
    setSelectedDirection(null);
    setSelectedProject(null);
    setSelectedQA(referencedQA);
    setMode("qa");
    notify(`已打开引用问答：${referencedQA.question}`, "success");
  }

  function chooseDirection(direction: Direction | null) {
    setActiveDirectionId(direction?.id ?? null);
    setSelectedDirection(direction);
    setMode(direction ? "direction" : "qa");
  }

  function chooseProject(project: Project | null) {
    setActiveProjectId(project?.id ?? null);
    setSelectedProject(project);
    setMode(project ? "project" : "qa");
  }

  function startInterviewMode() {
    const items = createInterviewItems(qas, {
      mode: interviewRunMode,
      difficulty: interviewDifficulty
    });
    if (items.length === 0) {
      notify("当前筛选条件下没有可用于面试的题目。", "error");
      return;
    }
    setInterviewItems(items);
    setInterviewIndex(0);
    setIsInterviewAnswerVisible(false);
    setIsInterviewMode(true);
    notify(`面试模式已开始，共 ${items.length} 题。`, "success");
  }

  function exitInterviewMode() {
    setIsInterviewMode(false);
    setIsInterviewAnswerVisible(false);
    notify("已退出面试模式。");
  }

  function showPreviousInterviewQuestion() {
    setInterviewIndex((index) => Math.max(0, index - 1));
    setIsInterviewAnswerVisible(false);
  }

  function showNextInterviewQuestion() {
    setInterviewIndex((index) => Math.min(interviewItems.length - 1, index + 1));
    setIsInterviewAnswerVisible(false);
  }

  return (
    <div className="h-screen min-h-[680px] overflow-hidden bg-[#f5f8fc] text-slate-950">
      <header className="flex h-16 items-center gap-3 border-b border-slate-200/80 bg-white/95 px-4 shadow-sm shadow-slate-200/60">
        <div className="mr-1 flex min-w-[220px] items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm shadow-blue-200">
            <Box className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold">本地求职知识库</h1>
            <p className="text-xs text-slate-500">{status}</p>
          </div>
        </div>
        <div className="relative max-w-[620px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm shadow-inner shadow-slate-100 focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
            placeholder="搜索问题、答案、标签"
            autoComplete="off"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </div>
        <input
          className="h-10 w-36 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
          placeholder="标签筛选"
          autoComplete="off"
          value={tagFilter}
          onChange={(event) => setTagFilter(event.target.value)}
        />
        <select
          className="h-10 w-32 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
          value={difficultyFilter}
          onChange={(event) => setDifficultyFilter(event.target.value)}
        >
          <option value="">全部难度</option>
          <option value="简单">简单</option>
          <option value="中等">中等</option>
          <option value="困难">困难</option>
        </select>
        <select
          className="h-10 w-24 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
          value={interviewRunMode}
          onChange={(event) => setInterviewRunMode(event.target.value as InterviewMode)}
        >
          <option value="sequence">顺序</option>
          <option value="random">随机</option>
        </select>
        <select
          className="h-10 w-32 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
          value={interviewDifficulty}
          onChange={(event) => setInterviewDifficulty(event.target.value)}
        >
          <option value="">面试混合</option>
          <option value="简单">面试简单</option>
          <option value="中等">面试中等</option>
          <option value="困难">面试困难</option>
        </select>
        <button className="toolbar-link" onClick={startInterviewMode} type="button">
          <Play className="h-4 w-4" />
          面试模式
        </button>
        <IconButton label="新增问答" onClick={startNewQA}>
          <Plus className="h-4 w-4" />
          <span>新增问答</span>
        </IconButton>
        <button className="toolbar-link" onClick={() => exportCurrent("markdown")} type="button">
          <Download className="h-4 w-4" />
          Markdown
        </button>
        <button className="toolbar-link" onClick={() => exportCurrent("json")} type="button">
          <FileJson className="h-4 w-4" />
          JSON
        </button>
      </header>

      {isInterviewMode ? (
        <InterviewPanel
          items={interviewItems}
          currentIndex={interviewIndex}
          isAnswerVisible={isInterviewAnswerVisible}
          runMode={interviewRunMode}
          difficulty={interviewDifficulty}
          onToggleAnswer={() => setIsInterviewAnswerVisible((isVisible) => !isVisible)}
          onPrevious={showPreviousInterviewQuestion}
          onNext={showNextInterviewQuestion}
          onExit={exitInterviewMode}
        />
      ) : (
      <div className="grid h-[calc(100vh-64px)] grid-cols-[240px_330px_minmax(0,1fr)]">
        <aside className="overflow-y-auto border-r border-slate-200/80 bg-gradient-to-b from-slate-50 to-blue-50/45 p-4">
          <SectionTitle title="技术方向" action="新增" onAction={() => {
            setSelectedDirection(null);
            setDirectionName("");
            setMode("direction");
          }} />
          <NavItem active={activeDirectionId === null} count={qas.length} label="全部方向" onClick={() => chooseDirection(null)} />
          {directions.map((direction) => (
            <NavItem
              key={direction.id}
              active={activeDirectionId === direction.id}
              count={directionCounts.get(direction.id) ?? 0}
              label={direction.name}
              onClick={() => chooseDirection(direction)}
            />
          ))}

          <SectionTitle
            title="简历项目"
            action="新增"
            onAction={() => {
              setSelectedProject(null);
              setProjectDraft(blankProject);
              setMode("project");
            }}
          />
          <NavItem active={activeProjectId === null} count={qas.length} label="全部项目" onClick={() => chooseProject(null)} />
          {projects.map((project) => (
            <NavItem
              key={project.id}
              active={activeProjectId === project.id}
              count={projectCounts.get(project.id) ?? 0}
              label={project.name}
              onClick={() => chooseProject(project)}
            />
          ))}

          {allTags.length > 0 && (
            <>
              <div className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">常用标签</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-700 hover:border-blue-400"
                    onClick={() => setTagFilter(tag)}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </>
          )}
        </aside>

        <main className="overflow-y-auto border-r border-slate-200/80 bg-white/80">
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur">
            <div>
              <div className="text-sm font-semibold">问题列表</div>
              <div className="text-xs text-slate-500">{qas.length} 条记录</div>
            </div>
            <button className="compact-button" onClick={reloadQAs}>刷新</button>
          </div>
          <div className="grid gap-2.5 p-4">
            {qas.map((qa) => {
              const tags = splitTags(qa.tags);
              return (
                <button
                  key={qa.id}
                  className={`rounded-lg border p-3 text-left shadow-sm transition ${
                    selectedQA?.id === qa.id
                      ? "border-blue-500 bg-blue-50/80 shadow-blue-100"
                      : "border-slate-200 bg-white hover:border-blue-200 hover:bg-slate-50 hover:shadow-md"
                  }`}
                  onClick={() => {
                    setSelectedQA(qa);
                    setMode("qa");
                  }}
                >
                  <div className="line-clamp-2 text-sm font-semibold leading-5 text-slate-950">{qa.question}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                    <span className={`pill ${getDirectionPillClass(qa.direction?.name)}`}>{qa.direction?.name ?? "未分类"}</span>
                    <span className="pill pill-slate">{qa.project?.name ?? "未绑定项目"}</span>
                    <span className={`pill ${getDifficultyPillClass(qa.difficulty)}`}>{qa.difficulty}</span>
                  </div>
                  {tags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                      {tags.map((tag, index) => (
                        <span key={`${tag}-${index}`} className={`pill ${getTagPillClass(tag)}`}>
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
            {qas.length === 0 && (
              <div className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                当前筛选下暂无问答，点击右上角新增。
              </div>
            )}
          </div>
        </main>

        <section className={`bg-gradient-to-br from-white to-slate-50 p-4 ${mode === "qa" || mode === "project" ? "overflow-hidden" : "overflow-y-auto"}`}>
          {mode === "qa" && (
            <QAEditor
              draft={qaDraft}
              directions={directions}
              projects={projects}
              referenceQAs={referenceQAs}
              selected={selectedQA}
              onChange={setQaDraft}
              onStatus={notify}
              onOpenReference={openReferencedQA}
              onSave={saveQA}
              onDelete={removeQA}
              isSaving={savingMode === "qa"}
            />
          )}
          {mode === "project" && (
            <ProjectEditor
              draft={projectDraft}
              selected={selectedProject}
              onChange={setProjectDraft}
              onStatus={notify}
              onSave={saveProject}
              onDelete={removeProject}
              isSaving={savingMode === "project"}
            />
          )}
          {mode === "direction" && (
            <DirectionEditor
              name={directionName}
              selected={selectedDirection}
              onChange={setDirectionName}
              onSave={saveDirection}
              onDelete={removeDirection}
              isSaving={savingMode === "direction"}
            />
          )}
        </section>
      </div>
      )}
      {toast && <StatusToast key={toast.id} message={toast.message} tone={toast.tone} />}
    </div>
  );
}

function InterviewPanel(props: {
  items: QA[];
  currentIndex: number;
  isAnswerVisible: boolean;
  runMode: InterviewMode;
  difficulty: string;
  onToggleAnswer: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onExit: () => void;
}) {
  const { items, currentIndex, isAnswerVisible, runMode, difficulty, onToggleAnswer, onPrevious, onNext, onExit } = props;
  const current = items[currentIndex] ?? null;
  const answerHtml = useMemo(
    () => marked.parse(current?.answer || "暂无答案内容", { async: false }) as string,
    [current?.answer]
  );
  const tags = current ? splitTags(current.tags) : [];
  const isFirst = currentIndex <= 0;
  const isLast = currentIndex >= items.length - 1;

  return (
    <main className="h-[calc(100vh-64px)] overflow-y-auto bg-slate-50 p-5">
      <div className="mx-auto flex min-h-full max-w-5xl flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <div>
            <div className="text-sm font-semibold text-slate-950">面试模式</div>
            <div className="text-xs text-slate-500">
              {runMode === "sequence" ? "顺序出题" : "随机抽问"} · {difficulty || "混合难度"} · 第 {currentIndex + 1} / {items.length} 题
            </div>
          </div>
          <button className="compact-button" type="button" onClick={onExit}>
            <X className="h-4 w-4" />
            退出
          </button>
        </div>

        {current && (
          <section className="flex min-h-0 flex-1 flex-col rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className={`pill ${getDirectionPillClass(current.direction?.name)}`}>{current.direction?.name ?? "未分类"}</span>
              <span className="pill pill-slate">{current.project?.name ?? "未绑定项目"}</span>
              <span className={`pill ${getDifficultyPillClass(current.difficulty)}`}>{current.difficulty}</span>
              {tags.map((tag, index) => (
                <span key={`${tag}-${index}`} className={`pill ${getTagPillClass(tag)}`}>
                  {tag}
                </span>
              ))}
            </div>

            <div className="mt-5 rounded-lg border border-blue-100 bg-blue-50/60 p-5">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-blue-700">题目</div>
              <h2 className="text-xl font-semibold leading-8 text-slate-950">{current.question}</h2>
            </div>

            <div className="mt-4 min-h-0 flex-1 rounded-lg border border-slate-200 bg-slate-50">
              {isAnswerVisible ? (
                <div className="answer-editor-content max-h-[46vh] rounded-lg bg-white" dangerouslySetInnerHTML={{ __html: answerHtml }} />
              ) : (
                <div className="flex min-h-[220px] items-center justify-center p-6 text-center text-sm text-slate-500">
                  答案已隐藏，先试着口述一遍，再查看答案。
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <button className="compact-button" type="button" onClick={onPrevious} disabled={isFirst}>
                <ArrowLeft className="h-4 w-4" />
                上一题
              </button>
              <div className="flex flex-wrap gap-2">
                <button className="compact-button" type="button" onClick={onToggleAnswer}>
                  {isAnswerVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  {isAnswerVisible ? "隐藏答案" : "查看答案"}
                </button>
                <button className="toolbar-button" type="button" onClick={onNext} disabled={isLast}>
                  下一题
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {isLast && (
              <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
                已到本轮最后一题，可查看上一题复盘或退出面试模式。
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

function QAEditor(props: {
  draft: QAPayload;
  directions: Direction[];
  projects: Project[];
  referenceQAs: QA[];
  selected: QA | null;
  onChange: (draft: QAPayload) => void;
  onStatus: (message: string) => void;
  onOpenReference: (id: number) => void;
  onSave: () => void;
  onDelete: () => void;
  isSaving: boolean;
}) {
  const { draft, directions, projects, referenceQAs, selected, onChange, onStatus, onOpenReference, onSave, onDelete, isSaving } = props;
  return (
    <div className="qa-editor-card flex h-full min-h-0 flex-col gap-3 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <EditorHeader title={selected ? "编辑问答" : "新增问答"} onSave={onSave} onDelete={selected ? onDelete : undefined} isSaving={isSaving} />
      <Field label="问题">
        <input className="form-input" autoComplete="off" value={draft.question} onChange={(event) => onChange({ ...draft, question: event.target.value })} />
      </Field>
      <Field label="答案">
        <AnswerEditor
          value={draft.answer}
          documentKey={selected ? `qa-${selected.id}` : "qa-new"}
          onChange={(answer) => onChange({ ...draft, answer })}
          onStatus={onStatus}
          referenceQAs={referenceQAs}
          currentQAId={selected?.id ?? null}
          onOpenReference={onOpenReference}
        />
      </Field>
      <div className="grid shrink-0 grid-cols-2 gap-x-3 gap-y-2">
        <Field label="方向">
          <select
            className="form-input"
            value={draft.direction_id ?? ""}
            onChange={(event) => onChange({ ...draft, direction_id: event.target.value ? Number(event.target.value) : null })}
          >
            <option value="">未分类</option>
            {directions.map((direction) => (
              <option key={direction.id} value={direction.id}>{direction.name}</option>
            ))}
          </select>
        </Field>
        <Field label="绑定项目">
          <select
            className="form-input"
            value={draft.project_id ?? ""}
            onChange={(event) => onChange({ ...draft, project_id: event.target.value ? Number(event.target.value) : null })}
          >
            <option value="">未绑定项目</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>{project.name}</option>
            ))}
          </select>
        </Field>
        <Field label="标签">
          <input className="form-input" autoComplete="off" value={draft.tags} onChange={(event) => onChange({ ...draft, tags: event.target.value })} />
        </Field>
        <Field label="难度">
          <select className="form-input" value={draft.difficulty} onChange={(event) => onChange({ ...draft, difficulty: event.target.value })}>
            <option>简单</option>
            <option>中等</option>
            <option>困难</option>
          </select>
        </Field>
      </div>
      <div className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        更新时间：{selected?.updated_at ?? "保存后生成"}
      </div>
    </div>
  );
}

function ProjectEditor(props: {
  draft: ProjectPayload;
  selected: Project | null;
  onChange: (draft: ProjectPayload) => void;
  onStatus: (message: string) => void;
  onSave: () => void;
  onDelete: () => void;
  isSaving: boolean;
}) {
  const { draft, selected, onChange, onStatus, onSave, onDelete, isSaving } = props;
  const [activeField, setActiveField] = useState<ProjectRichTextField>("description");
  const activeFieldConfig = projectRichTextFields.find((field) => field.key === activeField) ?? projectRichTextFields[0];

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-hidden rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <EditorHeader title={selected ? "编辑简历项目" : "新增简历项目"} onSave={onSave} onDelete={selected ? onDelete : undefined} isSaving={isSaving} />
      <Field label="项目名称">
        <input className="form-input" autoComplete="off" value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} />
      </Field>
      <Field label="技术栈">
        <input className="form-input" autoComplete="off" value={draft.tech_stack} onChange={(event) => onChange({ ...draft, tech_stack: event.target.value })} />
      </Field>
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap gap-1.5">
          {projectRichTextFields.map((field) => (
            <button
              key={field.key}
              className={`project-field-tab ${activeField === field.key ? "project-field-tab-active" : ""}`}
              type="button"
              onClick={() => setActiveField(field.key)}
            >
              {field.label}
            </button>
          ))}
        </div>
        <div className="text-xs font-semibold text-slate-500">{activeFieldConfig.label}</div>
        <RichTextEditor
          value={draft[activeField]}
          documentKey={selected ? `project-${selected.id}-${activeField}` : `project-new-${activeField}`}
          onChange={(value) => onChange({ ...draft, [activeField]: value })}
          onStatus={onStatus}
          loadingLabel={`${activeFieldConfig.label}编辑器`}
        />
      </div>
    </div>
  );
}

function DirectionEditor(props: {
  name: string;
  selected: Direction | null;
  onChange: (name: string) => void;
  onSave: () => void;
  onDelete: () => void;
  isSaving: boolean;
}) {
  const { name, selected, onChange, onSave, onDelete, isSaving } = props;
  return (
    <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <EditorHeader title={selected ? "编辑技术方向" : "新增技术方向"} onSave={onSave} onDelete={selected ? onDelete : undefined} isSaving={isSaving} />
      <Field label="方向名称">
        <input className="form-input" autoComplete="off" value={name} onChange={(event) => onChange(event.target.value)} />
      </Field>
      <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
        可用于 SfM、SLAM、3DGS、4DGS 或你后续新增的任何技术准备方向。
      </div>
    </div>
  );
}

function EditorHeader(props: { title: string; onSave: () => void; onDelete?: () => void; isSaving?: boolean }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-200 pb-2">
      <h2 className="text-base font-semibold">{props.title}</h2>
      <div className="flex gap-2">
        <button className="compact-button" disabled={props.isSaving} onClick={props.onSave}>
          {props.isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {props.isSaving ? "保存中..." : "保存"}
        </button>
        {props.onDelete && (
          <button className="danger-button" onClick={props.onDelete}>
            <Trash2 className="h-4 w-4" />
            删除
          </button>
        )}
      </div>
    </div>
  );
}

function StatusToast(props: { message: string; tone: ToastTone }) {
  const toneClass =
    props.tone === "success"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800 shadow-emerald-100"
      : props.tone === "error"
        ? "border-red-200 bg-red-50 text-red-800 shadow-red-100"
        : "border-blue-200 bg-blue-50 text-blue-800 shadow-blue-100";
  const icon =
    props.tone === "success" ? (
      <CheckCircle2 className="h-4 w-4 shrink-0" />
    ) : props.tone === "error" ? (
      <AlertCircle className="h-4 w-4 shrink-0" />
    ) : (
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
    );

  return (
    <div className={`fixed right-5 top-20 z-50 flex max-w-sm items-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium shadow-lg ${toneClass}`}>
      {icon}
      <span className="min-w-0">{props.message}</span>
    </div>
  );
}

function Field(props: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-500">{props.label}</span>
      {props.children}
    </label>
  );
}

function SectionTitle(props: { title: string; action: string; onAction: () => void }) {
  return (
    <div className="mb-1.5 mt-3 flex items-center justify-between first:mt-0">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{props.title}</div>
      <button className="flex items-center gap-1 text-xs text-blue-700 hover:text-blue-900" onClick={props.onAction}>
        <FolderPlus className="h-3.5 w-3.5" />
        {props.action}
      </button>
    </div>
  );
}

function NavItem(props: { active: boolean; label: string; onClick: () => void; count?: number; icon?: React.ReactNode }) {
  return (
    <button
      className={`mb-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition ${
        props.active ? "bg-blue-100 font-semibold text-blue-800 shadow-sm" : "text-slate-700 hover:bg-white hover:shadow-sm"
      }`}
      onClick={props.onClick}
    >
      <span className="text-slate-500">{props.icon ?? <Tag className="h-4 w-4" />}</span>
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      {typeof props.count === "number" && <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-xs text-slate-600">{props.count}</span>}
    </button>
  );
}

function IconButton(props: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button className="toolbar-button" aria-label={props.label} onClick={props.onClick}>
      {props.children}
    </button>
  );
}
