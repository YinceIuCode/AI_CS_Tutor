from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

DEFAULT_CPP_STARTER = (
    "#include <iostream>\n"
    "#include <vector>\n"
    "#include <algorithm>\n"
    "using namespace std;\n\n"
    "int main() {\n"
    "    ios::sync_with_stdio(false);\n"
    "    cin.tie(nullptr);\n\n"
    "    // TODO: Write your solution here\n"
    "    return 0;\n"
    "}\n"
)

TOPIC_SLUG_MAP: dict[str, str] = {
    "Introductory Problems": "introductory",
    "Sorting and Searching": "sorting-searching",
    "Dynamic Programming": "dynamic-programming",
    "Graph Algorithms": "graphs",
    "Range Queries": "range-queries",
    "Tree Algorithms": "trees",
    "Mathematics": "mathematics",
    "String Algorithms": "strings",
    "Geometry": "geometry",
    "Advanced Techniques": "advanced-techniques",
    "Sliding Window Problems": "sliding-window",
    "Interactive Problems": "interactive",
    "Bitwise Operations": "bitwise",
    "Construction Problems": "constructive",
    "Advanced Graph Problems": "advanced-graphs",
    "Counting Problems": "counting",
    "Additional Problems": "additional",
    "Additional Problems I": "additional",
    "Additional Problems II": "additional",
}

CORE_DSA_TOPICS: tuple[str, ...] = (
    "Introductory Problems",
    "Sorting and Searching",
    "Dynamic Programming",
    "Graph Algorithms",
    "Range Queries",
    "Tree Algorithms",
    "String Algorithms",
)

_VLA_PATTERN = re.compile(r"\b(?:int|long\s+long|double|char|bool)\s+\w+\s*\[[a-zA-Z_]\w*\]")


class TestCaseItem(BaseModel):
    label: str = Field(..., min_length=1)
    input: str
    expected: str
    isPublic: bool = True


class ComplexityInfo(BaseModel):
    timeComplexity: str = ""
    spaceComplexity: str = ""
    optimalNote: str = ""


class TaskContent(BaseModel):
    language: str = "C++"
    fileName: str = "solution.cpp"
    difficulty: Literal["Easy", "Medium", "Hard"] = "Easy"
    description: str = Field(..., min_length=1)
    inputFormat: str = Field(..., min_length=1)
    outputFormat: str = Field(..., min_length=1)
    constraints: list[str] = Field(default_factory=list)
    starterCode: str = DEFAULT_CPP_STARTER
    testCases: list[TestCaseItem] = Field(..., min_length=1)
    analysis: ComplexityInfo = Field(default_factory=ComplexityInfo)

    @field_validator("starterCode")
    @classmethod
    def validate_starter_code(cls, value: str) -> str:
        if "#include" not in value:
            raise ValueError("starterCode must include standard C++17 headers")
        if "// TODO" not in value:
            raise ValueError("starterCode must contain '// TODO'")
        if _VLA_PATTERN.search(value):
            raise ValueError("starterCode must not use variable-length arrays (VLA)")
        return value


class ScrapedDSAProblem(BaseModel):
    id: str = Field(..., min_length=1)
    topic_slug: str = Field(..., min_length=1)
    topic_label: str = Field(..., min_length=1)
    difficulty: Literal["Easy", "Medium", "Hard"] = "Easy"
    title: str = Field(..., min_length=1)
    source: str = "cses"
    source_url: str = Field(..., min_length=1)
    tags: list[str] = Field(default_factory=list)
    content: TaskContent

    def to_db_row(self) -> dict:
        return {
            "id": self.id,
            "topic_slug": self.topic_slug,
            "topic_label": self.topic_label,
            "difficulty": self.difficulty,
            "title": self.title,
            "source": self.source,
            "source_url": self.source_url,
            "tags": self.tags,
            "content": self.content.model_dump(),
        }


def resolve_topic_slug(topic_label: str) -> str:
    if topic_label in TOPIC_SLUG_MAP:
        return TOPIC_SLUG_MAP[topic_label]
    slug = re.sub(r"[^a-z0-9]+", "-", topic_label.lower()).strip("-")
    return slug or "general"
