# Exercise API

The `/exercise` prefix is implemented by `modules/exercise/evaluate.py`. Both
routes accept:

```json
{
  "taskId": "task-uuid",
  "code": "print('hello')",
  "language": "python"
}
```

`language` accepts `python`, `python3`, `py`, `c`, `cpp`, `c++`, `cxx` or `cc`
(case-insensitive). Source is capped at `API_JUDGE_MAX_SOURCE_BYTES` (64 KiB by
default).

## `POST /exercise/runs`

Runs only the **public/sample** test cases for fast feedback. No authentication
is required.

- Task must exist and have `task_type="coding"`.
- Test cases come from `content.testCases` / `content.test_cases`, or from
  `content.problem.examples` (`output` is used as the expected value).
- Only cases with `isPublic` / `is_public` true are executed.
- The task is not persisted and progress is not changed.

Success `200` (`action` is `run`):

```json
{
  "success": true,
  "message": "Run completed.",
  "action": "run",
  "verdict": "WA",
  "status": "failed",
  "metrics": { "runtimeMs": 42, "memoryMb": "98.9 MB" },
  "passedCount": 0,
  "totalCount": 1,
  "testCases": [
    {
      "id": 1,
      "label": "sample",
      "passed": false,
      "input": "2 3\n",
      "expected": "5\n",
      "actual": "6\n",
      "error": "WA"
    }
  ],
  "stdout": "6\n",
  "errorType": "Wrong Answer",
  "errorTitle": "Wrong Answer on sample",
  "errorMessage": "WA on sample"
}
```

## `POST /exercise/submissions`

Requires an access token. Runs **all** test cases (public and hidden), persists a
`code_submissions` row, and marks the task complete in `user_progress` when the
overall verdict is `AC`.

Success `200` (`action` is `submit`):

```json
{
  "success": true,
  "message": "Submission graded.",
  "action": "submit",
  "verdict": "AC",
  "status": "success",
  "metrics": { "runtimeMs": 12, "memoryMb": "8.1 MB" },
  "passedCount": 2,
  "totalCount": 2,
  "testCases": [
    {
      "id": 1,
      "label": "sample",
      "passed": true,
      "input": "2 3\n",
      "expected": "5\n",
      "actual": "5\n"
    },
    {
      "id": 2,
      "label": "hidden",
      "passed": true,
      "input": "",
      "expected": "",
      "actual": "",
      "hidden": true
    }
  ],
  "stdout": "5\n",
  "complexity": {
    "timeComplexity": "O(1)",
    "spaceComplexity": "O(1)",
    "optimal": true,
    "optimalNote": ""
  },
  "submissionId": "uuid",
  "recorded": true
}
```

Hidden cases are executed for submissions but never expose their contents:
`input`, `expected` and `actual` are empty strings with `hidden: true`. The
`/exercise/runs` route does not execute hidden cases at all.

### Persistence

`_persist_submission` writes to `code_submissions`:

- `action_type="submit"`, the source and normalized language;
- `status` derived from the verdict (`success`, `compilation_error`, `timeout`
  or `failed`);
- `passed_test_cases`, `total_test_cases`, `runtime_ms`, `memory_mb`;
- `stdout`, `error_details` and the masked per-case results.

If the insert fails, the judge response is still returned but `submissionId` is
`null` and `recorded` is `false`. Database failures are logged, not converted
into a judge error.

When the verdict is `AC`, `_mark_task_completed` calls
`DatabaseService.mark_task_completed(user_id, task_id, True)`. A progress write
failure is logged and does not change the grading response.

## Verdicts

| Verdict | Meaning |
| --- | --- |
| `AC` | Accepted: output matched for every case |
| `WA` | Wrong answer, or output limit exceeded |
| `TLE` | Time limit exceeded or timeout race detected |
| `MLE` | Memory limit exceeded (allocator markers) |
| `CE` | Compilation failed or compiler timed out |
| `RE` | Runtime error |

The aggregate verdict is the worst verdict by rank
`AC < WA < RE < TLE < MLE < CE`. Each test case reports its own verdict in
`error`.

Output comparison is configurable with `API_JUDGE_OUTPUT_COMPARISON`:

- `tokens` (default): split on whitespace and compare token lists;
- `trimmed_lines`: compare lines with trailing whitespace removed;
- `exact`: byte-for-byte comparison.

## Errors

| Status | Cause |
| --- | --- |
| `400` | Unsupported language or task is not `coding` |
| `401` | Missing/invalid token on `/submissions` |
| `404` | Task not found |
| `422` | Empty source, NUL byte, source too large, no test cases, too many test cases or an input over the limit |
| `503` | Database unavailable, no secure sandbox, or all judge workers busy |
| `500` | Unexpected judge failure |

The execution engine, sandbox boundary and resource limits are documented in
[`../architecture/evaluation.md`](../architecture/evaluation.md).
