# Code Evaluation (Exercise)

The code judge is implemented by `modules/exercise/evaluate.py` (lifecycle and
HTTP routes) and `modules/exercise/sandbox.py` (execution boundary). It compiles
a submission once, runs every selected test case in a child process, and
aggregates the worst verdict.

## HTTP entry points

| Route | Auth | Cases executed | Persistence |
| --- | --- | --- | --- |
| `POST /exercise/runs` | None | Public/sample only | None |
| `POST /exercise/submissions` | Access token | Public + hidden | `code_submissions`; progress on `AC` |

Both accept `taskId`, `code` and `language`. The task id is in the body because
the operation evaluates code against a task; it is not a task sub-resource
creation.

## Lifecycle

```mermaid
sequenceDiagram
    participant C as Client
    participant R as evaluate.py router
    participant DB as DatabaseService
    participant J as Judge
    participant S as Sandbox
    participant P as gcc/g++/python
    C->>R: POST /exercise/runs or /submissions
    R->>R: Pydantic validation
    R->>DB: get_task_by_id(taskId)
    DB-->>R: task or DatabaseError
    alt task missing / not coding
        R-->>C: 404 / 400
    end
    R->>R: extract_test_cases(content, public_only)
    alt no usable cases
        R-->>C: 422
    end
    R->>J: evaluate(source, language, test_cases)
    J->>J: normalize language, validate source
    J->>J: acquire non-blocking worker slot
    J->>S: run(compile command)
    S->>P: bubblewrap or process backend
    P-->>S: stdout/stderr/exit/timeout
    S-->>J: SandboxResult
    alt compilation failed
        J-->>R: JudgeResult(CE)
    else compiled
        loop each test case
            J->>S: run(program, stdin=case.input)
            S->>P: execute with rlimits
            P-->>S: stdout/stderr/exit/timeout
            S-->>J: SandboxResult
            J->>J: classify -> TestOutcome
        end
        J-->>R: JudgeResult(aggregate)
    end
    opt /submissions
        R->>DB: record_submission(payload)
        opt verdict is AC
            R->>DB: mark_task_completed(user_id, task_id, True)
        end
    end
    R-->>C: success_response / error_response
```

## Request validation

1. FastAPI validates `ExerciseRunRequest` / `ExerciseSubmissionRequest`:
   - `taskId`: 1–200 characters;
   - `code`: 1–64 KiB;
   - `language`: up to 32 characters, default `C++`.
2. `_load_coding_task(task_id)` calls `DatabaseService.get_task_by_id`:
   - `DatabaseError` → `503`;
   - no task → `404`;
   - `task_type != "coding"` → `400`.
3. `extract_test_cases(content, public_only=...)` reads:
   - `content.testCases` or `content.test_cases`; otherwise
   - `content.problem.examples` with `output` as the expected value.

   Each case takes `input`/`stdin`, `expected`/`output`/`expectedOutput`,
   `label`, and `isPublic`/`is_public` (default true). Non-dictionary entries are
   skipped.
4. `Judge.evaluate` normalizes the language and calls `_validate_source`:
   - empty/whitespace source → `NoSubmission` (`422`);
   - NUL byte → `NoSubmission`;
   - over `API_JUDGE_MAX_SOURCE_BYTES` → `NoSubmission`.
5. It rejects an empty case list, more than `API_JUDGE_MAX_TEST_CASES` cases, or
   an input larger than `API_JUDGE_MAX_INPUT_BYTES` as `NoTestFound` (`422`).
6. A non-blocking `threading.BoundedSemaphore(API_JUDGE_WORKERS)` slot is
   acquired. If all slots are busy, `NoCodeJudge` becomes `503`.

## Compilation

Compilation happens once per submission inside the sandbox:

| Language | Command |
| --- | --- |
| Python | No compile step |
| C | `gcc -O2 -fmax-errors=10 /w/main.c -o /b/a -lm` |
| C++ | `g++ -O2 -fmax-errors=10 /w/main.cpp -o /b/a` |

Compilation uses `API_JUDGE_COMPILE_TIME_LIMIT` (10 s) and
`API_JUDGE_COMPILE_MEMORY` (512 MB). With bubblewrap, the work directory is
mounted read-only at `/w`; the binary directory is writable at `/b` only during
compilation. The `process` backend rewrites those paths to the real work
directory and does not provide isolation.

Compilation results:

- timeout → `CE` with `Compilation timed out`;
- compiler output over the limit → `CE`;
- non-zero exit → `CE` with stderr (truncated to 4000 characters);
- success → proceed to test cases.

## Test execution

Each case runs:

- Python: `python3 /w/main.py`;
- C/C++: `/b/a`.

The case input is written to the sandbox stdin file. Execution uses
`API_JUDGE_TIME_LIMIT` (2 s), `API_JUDGE_MEMORY` (256 MB) and
`API_JUDGE_PIDS` (64). The judge collects stdout, stderr, exit code, duration
and max RSS.

## Verdict classification

`Judge._classify` maps a `SandboxResult` to a verdict:

| Condition | Verdict |
| --- | --- |
| `timed_out` | `TLE` |
| output exceeded or return code `-25` (`SIGXFSZ`) | `WA` |
| exit code `0` and output matches | `AC` |
| exit code `0` and output differs | `WA` |
| stderr/stdout contains a memory marker (`memoryerror`, `bad_alloc`, `out of memory`, etc.) | `MLE` |
| return code `-24` (`SIGXCPU`) | `TLE` |
| return code `-9` and duration ≥ 90% of the time limit | `TLE` |
| any other non-zero exit | `RE` |

The aggregate verdict is the worst by rank:

```text
AC < WA < RE < TLE < MLE < CE
```

Output comparison is controlled by `API_JUDGE_OUTPUT_COMPARISON`:

- `tokens` (default): whitespace token lists must match;
- `trimmed_lines`: lines compared after stripping trailing whitespace;
- `exact`: exact string equality.

## Sandbox boundary

### Backend selection

`Sandbox(backend=...)` resolves the backend once:

- `process` is used only when explicitly requested;
- `auto` and `bubblewrap` require `bwrap` on `PATH` and a successful
  `_bwrap_works()` probe;
- if bubblewrap is unavailable:
  - `bubblewrap` raises `NoSandbox`;
  - `auto` fails closed with `NoSandbox` rather than falling back to `process`;
- unknown values raise `NoSandbox`.

The `process` backend is for local development and tests only. It applies
resource limits but no filesystem or network isolation.

### Bubblewrap configuration

`_build_bwrap_args` creates:

- `--unshare-all --unshare-user --disable-userns` for fresh namespaces;
- `--die-with-parent --new-session --clearenv --hostname judge --cap-drop ALL`;
- private `/proc`, `/dev` and `/tmp`;
- read-only bind of the submission work directory at `/w`;
- writable bind of the binary directory at `/b` during compilation;
- a read-write bind of the I/O directory at `/io` for stdin/stdout/stderr;
- read-only binds of `/usr`, `/usr/local`, `/lib`, `/lib64`, `/bin`, `/sbin`
  and selected `/etc` files when they exist;
- a minimal environment (`PATH`, `HOME=/tmp`, `TMPDIR=/tmp`, `LANG=C.UTF-8`).

The shell wrapper applies:

```text
ulimit -t <ceil(timeout)>      CPU seconds
ulimit -v <memory_kb>          virtual memory
ulimit -f <file_limit_kb>      file size
ulimit -u <pids>               process count (bubblewrap only)
ulimit -n 64                   open files
ulimit -c 0                    no core dumps
```

`_cpu_affinity_prefix` prefixes the process with `taskset -c` for the first
`API_JUDGE_CPUS` allowed logical CPUs when `taskset` is available. Otherwise the
container cgroup quota is the effective CPU limit.

### Process execution

`_spawn_and_wait` starts a new session with `start_new_session=True`, waits for
`timeout + 1` seconds, and on expiry sends `SIGKILL` to the whole process group
(`os.killpg`). It then waits up to 2 seconds for termination. Wrapper stderr is
captured separately and prepended to program stderr.

### Output bounds

The I/O files are read up to `API_JUDGE_MAX_OUTPUT` KiB + 1 byte. A file larger
than the limit sets `output_exceeded=True`, which becomes `WA`. The file-size
`ulimit` is derived from the same output limit.

### Resource measurement

Max RSS is read from `resource.getrusage(RUSAGE_CHILDREN).ru_maxrss`, converted
to MiB and rounded. Because this counter is process-wide, it reflects the
largest terminated child seen by the backend process, not an isolated per-case
measurement.

## Persistence and progress

For `POST /exercise/submissions`:

- `_persist_submission` builds a `code_submissions` payload with status
  `success`, `compilation_error`, `timeout` or `failed`, the source, language,
  counts, runtime, memory, stdout, error details and masked case results.
- A database error is logged; the response still returns with
  `submissionId=null`, `recorded=false`.
- On `AC`, `_mark_task_completed` calls
  `DatabaseService.mark_task_completed(user_id, task_id, True)`. A failure is
  logged and does not change the response.

Hidden cases are never sent in the response: `input`, `expected` and `actual`
are empty strings with `hidden: true`.

## Error mapping

| Error | Status |
| --- | --- |
| `UnsupportedLanguage` | `400` |
| `_JudgeApiError` (missing/non-coding task, database unavailable) | `404` / `400` / `503` |
| `NoSubmission`, `NoTestFound` | `422` |
| `NoSandbox`, `NoCodeJudge` | `503` |
| unexpected exception | `500` |

## Deployment dependency

The sandbox expects `bwrap`, `gcc`, `g++`, `python3` and `taskset` inside the
backend container. The backend does not install its own seccomp filter; on hosts
whose Docker seccomp profile blocks unprivileged user namespaces, bubblewrap
fails its probe and the judge returns `503`. The documented deployment uses
`--security-opt seccomp=unconfined` (or a narrower custom profile) and never
`--privileged`.

## Limitations

- The `process` backend is unsandboxed and must not be used in production.
- The judge is synchronous and bounded by the in-process worker semaphore; there
  is no queue, priority or cancellation API.
- Max RSS is process-wide, as noted above.
- Resource limits use POSIX rlimits and namespaces, not cgroups per submission.
- Only C, C++ and Python are supported.
