from typing import Optional

from pydantic import BaseModel


class DirectionPayload(BaseModel):
    name: str


class Direction(DirectionPayload):
    id: int
    created_at: str
    updated_at: str


class ProjectPayload(BaseModel):
    name: str
    description: str = ""
    tech_stack: str = ""
    responsibilities: str = ""
    challenges: str = ""
    solutions: str = ""
    highlights: str = ""


class Project(ProjectPayload):
    id: int
    created_at: str
    updated_at: str


class QAPayload(BaseModel):
    question: str
    answer: str = ""
    direction_id: Optional[int] = None
    project_id: Optional[int] = None
    tags: str = ""
    difficulty: str = "medium"


class QA(QAPayload):
    id: int
    created_at: str
    updated_at: str
    direction: Optional[Direction] = None
    project: Optional[Project] = None
