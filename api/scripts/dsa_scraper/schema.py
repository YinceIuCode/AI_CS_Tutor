from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

DEFAULT_CPP_STARTER = (
    "#include <iostream>\n"
    "#include <vector>\n"
    "#include <string>\n"
    "#include <algorithm>\n"
    "using namespace std;\n\n"
    "int main() {\n"
    "    ios::sync_with_stdio(false);\n"
    "    cin.tie(nullptr);\n\n"
    "    // TODO: Write your solution here\n"
    "    return 0;\n"
    "}\n"
)

AOJ_COURSE_IDS: dict[str, int] = {
    "ALDS1": 1,
    "ITP1": 2,
    "DSL": 3,
    "CGL": 4,
    "GRL": 5,
    "NTL": 6,
    "DPL": 7,
    "ITP2": 8,
}

DEFAULT_AOJ_COURSES: tuple[str, ...] = ("ITP1", "ALDS1", "ITP2", "DSL")

AOJ_TOPIC_MAP: dict[str, tuple[str, str]] = {
    "ITP1_1": ("introductory", "Introductory & I/O"),
    "ITP1_2": ("control-flow", "Branching & Conditionals"),
    "ITP1_3": ("loops", "Loops & Iteration"),
    "ITP1_4": ("computation", "Arithmetic & Computation"),
    "ITP1_5": ("loops", "Structured Loops & Patterns"),
    "ITP1_6": ("arrays", "Arrays"),
    "ITP1_7": ("arrays", "2D Arrays & Structured Logic"),
    "ITP1_8": ("strings", "Characters & Strings"),
    "ITP1_9": ("strings", "String Manipulation"),
    "ITP1_10": ("math", "Math Functions"),
    "ITP1_11": ("structs-classes", "Structures & Classes"),
    "ALDS1_1": ("sorting-basics", "Getting Started & Insertion Sort"),
    "ALDS1_2": ("sorting-basics", "Elementary Sorting"),
    "ALDS1_3": ("elementary-data-structures", "Stack, Queue & Linked List"),
    "ALDS1_4": ("searching-hashing", "Searching & Hashing"),
    "ALDS1_5": ("recursion-divide-conquer", "Recursion & Divide and Conquer"),
    "ALDS1_6": ("sorting-advanced", "Counting, Partition & Quick Sort"),
    "ALDS1_7": ("trees", "Trees & Traversals"),
    "ALDS1_8": ("binary-search-trees", "Binary Search Trees"),
    "ALDS1_9": ("heaps", "Heaps & Priority Queues"),
    "ALDS1_10": ("dynamic-programming", "Dynamic Programming"),
    "ALDS1_11": ("graphs", "Graph Traversal (DFS & BFS)"),
    "ALDS1_12": ("graphs", "Weighted Graphs (MST & Shortest Path)"),
    "ALDS1_13": ("heuristic-search", "Backtracking & Heuristic Search"),
    "ALDS1_14": ("strings", "String Matching"),
    "ALDS1_15": ("greedy", "Greedy Algorithms"),
    "ITP2_1": ("stl-containers", "Dynamic Arrays, Deque & Linked List"),
    "ITP2_2": ("elementary-data-structures", "STL Stack, Queue & Priority Queue"),
    "ITP2_3": ("stl-algorithms", "Min-Max & Sequence Operations"),
    "ITP2_4": ("stl-algorithms", "Sequence Modifications"),
    "ITP2_5": ("sorting-basics", "Pairs, Tuples & Permutations"),
    "ITP2_6": ("searching-hashing", "Binary Search & Bounds"),
    "ITP2_7": ("sets-maps", "Sets & Balanced Trees"),
    "ITP2_8": ("sets-maps", "Dictionaries & Maps"),
    "ITP2_9": ("sets-maps", "Set Operations"),
    "ITP2_10": ("bitwise", "Bitsets & Bitwise Operations"),
    "ITP2_11": ("bitwise", "Subset & Combination Enumeration"),
    "DSL_1": ("disjoint-set", "Disjoint Set (Union-Find)"),
    "DSL_2": ("range-queries", "Range Queries & Segment Trees"),
    "DSL_3": ("sliding-window", "Sliding Window & Two Pointers"),
    "DSL_4": ("coordinate-compression", "Coordinate Compression"),
    "DSL_5": ("prefix-sums", "Cumulative Sums"),
    "GRL_1": ("graphs", "Shortest Paths"),
    "GRL_2": ("graphs", "Minimum Spanning Trees"),
    "GRL_3": ("graphs", "Connected Components & Bridges"),
    "GRL_4": ("graphs", "Cycle Detection & Topological Sort"),
    "GRL_5": ("trees", "Tree Algorithms & LCA"),
    "GRL_6": ("graphs", "Network Flow"),
    "GRL_7": ("graphs", "Bipartite Matching"),
}

_VLA_PATTERN = re.compile(r"\b(?:int|long\s+long|double|char|bool)\s+\w+\s*\[[a-zA-Z_]\w*\]")


class TestCaseItem(BaseModel):
    label: str = Field(..., min_length=1)
    input: str
    expected: str
    isPublic: bool = True


class ProblemExample(BaseModel):
    input: str
    output: str
    explanation: str = ""


class ComplexityInfo(BaseModel):
    timeComplexity: str = ""
    spaceComplexity: str = ""
    optimalNote: str = ""
    timeLimitSec: float | None = None
    memoryLimitKb: int | None = None
    solvedUser: int | None = None
    successRate: float | None = None


class ReferenceSolutionMeta(BaseModel):
    language: str
    judgeId: int
    author: str = ""
    cpuTimeMs: int | None = None
    memoryKb: int | None = None


class TaskContent(BaseModel):
    language: str = "C++"
    fileName: str = "solution.cpp"
    difficulty: Literal["Easy", "Medium", "Hard"] = "Easy"
    description: str = Field(..., min_length=1)
    inputFormat: str = Field(..., min_length=1)
    outputFormat: str = Field(..., min_length=1)
    constraints: list[str] = Field(default_factory=list)
    examples: list[ProblemExample] = Field(default_factory=list)
    starterCode: str = DEFAULT_CPP_STARTER
    testCases: list[TestCaseItem] = Field(..., min_length=1)
    referenceSolution: ReferenceSolutionMeta | None = None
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
    course_code: str = Field(..., min_length=1)
    topic_slug: str = Field(..., min_length=1)
    topic_label: str = Field(..., min_length=1)
    difficulty: Literal["Easy", "Medium", "Hard"] = "Easy"
    title: str = Field(..., min_length=1)
    source: str = "aoj"
    source_url: str = Field(..., min_length=1)
    tags: list[str] = Field(default_factory=list)
    solution_code: str | None = None
    solution_language: str | None = None
    content: TaskContent

    def to_db_row(self) -> dict:
        return {
            "id": self.id,
            "course_code": self.course_code,
            "topic_slug": self.topic_slug,
            "topic_label": self.topic_label,
            "difficulty": self.difficulty,
            "title": self.title,
            "source": self.source,
            "source_url": self.source_url,
            "tags": self.tags,
            "solution_code": self.solution_code,
            "solution_language": self.solution_language,
            "content": self.content.model_dump(),
        }


def resolve_aoj_topic(topic_short_name: str, fallback_label: str) -> tuple[str, str]:
    if topic_short_name in AOJ_TOPIC_MAP:
        return AOJ_TOPIC_MAP[topic_short_name]
    slug = re.sub(r"[^a-z0-9]+", "-", fallback_label.lower()).strip("-")
    return (slug or "general", fallback_label)
