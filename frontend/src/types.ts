export interface Direction {
  id: number;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface Project {
  id: number;
  name: string;
  description: string;
  tech_stack: string;
  responsibilities: string;
  challenges: string;
  solutions: string;
  highlights: string;
  created_at: string;
  updated_at: string;
}

export interface QA {
  id: number;
  question: string;
  answer: string;
  direction_id: number | null;
  project_id: number | null;
  tags: string;
  difficulty: string;
  created_at: string;
  updated_at: string;
  direction: Direction | null;
  project: Project | null;
}

export type DirectionPayload = Pick<Direction, "name">;

export type ProjectPayload = Pick<
  Project,
  | "name"
  | "description"
  | "tech_stack"
  | "responsibilities"
  | "challenges"
  | "solutions"
  | "highlights"
>;

export type QAPayload = Pick<QA, "question" | "answer" | "direction_id" | "project_id" | "tags" | "difficulty">;
