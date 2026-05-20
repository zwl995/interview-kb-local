import type { Direction, DirectionPayload, Project, ProjectPayload, QA, QAPayload } from "./types";

const API_BASE = import.meta.env.VITE_API_BASE ?? "";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {})
    },
    ...options
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `请求失败：${response.status}`);
  }
  return response.json() as Promise<T>;
}

export async function fetchExportMarkdown(query: QAQuery = {}) {
  return requestText(exportPath("/api/export/markdown", query));
}

export async function fetchExportJson(query: QAQuery = {}) {
  const data = await request<unknown>(exportPath("/api/export/json", query));
  return `${JSON.stringify(data, null, 2)}\n`;
}

function exportPath(path: string, query: QAQuery) {
  const params = buildQAParams(query);
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return `${path}${suffix}`;
}

async function requestText(path: string): Promise<string> {
  const response = await fetch(`${API_BASE}${path}`);
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `请求失败：${response.status}`);
  }
  return response.text();
}

export function listDirections() {
  return request<Direction[]>("/api/directions");
}

export function createDirection(payload: DirectionPayload) {
  return request<Direction>("/api/directions", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function updateDirection(id: number, payload: DirectionPayload) {
  return request<Direction>(`/api/directions/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload)
  });
}

export function deleteDirection(id: number) {
  return request<{ ok: boolean }>(`/api/directions/${id}`, { method: "DELETE" });
}

export function listProjects() {
  return request<Project[]>("/api/projects");
}

export function createProject(payload: ProjectPayload) {
  return request<Project>("/api/projects", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function updateProject(id: number, payload: ProjectPayload) {
  return request<Project>(`/api/projects/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload)
  });
}

export function deleteProject(id: number) {
  return request<{ ok: boolean }>(`/api/projects/${id}`, { method: "DELETE" });
}

export interface QAQuery {
  search?: string;
  direction_id?: number | null;
  project_id?: number | null;
  tag?: string;
  difficulty?: string;
}

export function listQAs(query: QAQuery) {
  const params = buildQAParams(query);
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return request<QA[]>(`/api/qas${suffix}`);
}

function buildQAParams(query: QAQuery) {
  const params = new URLSearchParams();
  if (query.search) params.set("search", query.search);
  if (query.direction_id) params.set("direction_id", String(query.direction_id));
  if (query.project_id) params.set("project_id", String(query.project_id));
  if (query.tag) params.set("tag", query.tag);
  if (query.difficulty) params.set("difficulty", query.difficulty);
  return params;
}

export function createQA(payload: QAPayload) {
  return request<QA>("/api/qas", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function updateQA(id: number, payload: QAPayload) {
  return request<QA>(`/api/qas/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload)
  });
}

export function deleteQA(id: number) {
  return request<{ ok: boolean }>(`/api/qas/${id}`, { method: "DELETE" });
}

export async function uploadImage(file: File) {
  const formData = new FormData();
  formData.append("file", file);
  const response = await fetch(`${API_BASE}/api/uploads/images`, {
    method: "POST",
    body: formData
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `图片上传失败：${response.status}`);
  }
  return response.json() as Promise<{ url: string }>;
}
