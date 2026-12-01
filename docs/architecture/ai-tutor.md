# Socratic Tutor

The tutor is implemented by `modules/lecture/tutor.py` (HTTP route and task
context) and `services/ai/client.py` (`AIService`). It is stateless: each request
loads the task, optionally its roadmap node, asks Gemini for guidance and
returns a reply. No conversation history or tutor message is stored.

## Request flow

```mermaid
sequenceDiagram
    participant C as Client
    participant R as tutor.py
    participant DB as DatabaseService
    participant AI as AIService
    participant G as Gemini REST API
    C->>R: POST /lecture/tasks/{task_id}/guidance
    R->>DB: get_task_by_id(task_id)
    alt database error
        R-->>C: 503
    else task missing
        R-->>C: 404
    end
    R->>R: node_id = payload.nodeId or task.node_id
    opt node_id present
        R->>DB: get_roadmap_node_by_id(node_id)
        DB-->>R: node or DatabaseError
    end
    R->>AI: generate_socratic_guidance(topic, task, code, question, error, profile)
    alt GEMINI_KEY configured
        AI->>G: generateContent
        alt success and non-empty reply
            G-->>AI: text
            AI-->>R: source="gemini"
        else provider error/timeout/empty
            AI->>AI: deterministic fallback
            AI-->>R: source="socratic_engine"
        end
    else no key
        AI->>AI: deterministic fallback
        AI-->>R: source="socratic_engine"
    end
    R-->>C: success envelope with reply + source
```

## Route behavior

`create_task_guidance`:

1. Reads the task from `DatabaseService.get_task_by_id`. A database error logs
   and returns `503`; a missing task returns `404`.
2. Chooses the node id from `payload.nodeId` first, then `task.node_id`.
3. If a node id exists, calls `get_roadmap_node_by_id`. A database error is
   logged as a warning and the request continues with an empty node profile.
4. Calls `AIService.generate_socratic_guidance` with:
   - `topic_label`: node label, then task title, then `"Course topic"`;
   - `task_title`: task title or `"Current task"`;
   - student code, student message and error log;
   - the node's `socratic_profile` or `{}`.
5. Returns the service result in the standard success envelope.

The request model is:

| Field | Required | Limit |
| --- | --- | --- |
| `nodeId` | No | 200 characters |
| `studentCode` | No (default empty) | 64 KiB |
| `studentMessage` | Yes | 1–8000 characters |
| `errorLog` | No | 8000 characters |

`taskId` is **not** a body field on the new API; it is in the path.

## Gemini integration

`AIService.generate_socratic_guidance` first checks
`settings.is_ai_configured` (`GEMINI_KEY` non-empty). Without a key it returns a
fallback immediately and never performs a network call.

With a key, `_call_gemini` sends a synchronous `httpx.Client` POST to:

```text
https://generativelanguage.googleapis.com/v1beta/models/<API_AI_MODEL>:generateContent?key=<GEMINI_KEY>
```

The request body contains:

- a system instruction with the zero-spoiler policy;
- one user message built from topic, task, slide reference, invariants,
  misconceptions, student question, student code (first 4000 characters) and
  error log (first 2000 characters);
- `generationConfig` with temperature `0.4` and `maxOutputTokens` `320`.

The client timeout is `API_AI_TIMEOUT_SECONDS` (default 20). `response.raise_for_status()`
turns non-2xx responses into `httpx.HTTPError` exceptions.

The system prompt enforces:

1. never provide a complete solution, working code or final answer;
2. at most two short focused questions per reply;
3. progress from concepts to invariants to boundary cases, using the supplied
   profile;
4. refer to the student's code or error log when useful;
5. keep the reply under 180 words and use plain text.

## Deterministic fallback

`_fallback_reply` builds a reply from the node's `socratic_profile`:

1. If `progressiveHints` (or `progressive_hints`) is a list, return the first
   non-empty hint, supporting either string entries or dictionaries with a
   `content` field.
2. Otherwise, if `keyInvariants` (or `key_invariants`) is non-empty, join the
   first three values into a question about which step could break the
   invariant and which boundary case would expose it.
3. Otherwise, ask the student to consider the smallest input and the data
   structure state before and after the operation, including the first 160
   characters of the student's question.

The fallback is used when:

- `GEMINI_KEY` is empty;
- the provider raises `httpx.HTTPError`, `AttributeError`, `KeyError`,
  `IndexError`, `TypeError` or `ValueError`;
- the provider returns an empty/whitespace reply.

Provider failures are logged as warnings and do not surface as HTTP errors. The
response always includes `source`, so the client can distinguish provider output
from the fallback.

## Response

```json
{
  "success": true,
  "message": "Tutor response generated.",
  "reply": "What happens to your pointer when ...?",
  "source": "gemini"
}
```

`source` is `"gemini"` or `"socratic_engine"`.

## Error behavior

| Failure | Status |
| --- | --- |
| Missing `studentMessage` or over-limit fields | `422` via Pydantic |
| Unknown task | `404` |
| Database unavailable during task lookup | `503` |
| `DatabaseError` during node lookup | Ignored; guidance continues with an empty profile |
| Gemini failure or missing key | Fallback reply; `200` |

## Scope and limitations

- The route is public; it does not require an access token.
- No conversation history, message ids or persistence.
- No streaming, token usage reporting or provider retry loop.
- No retrieval from `document_chunks`; the profile and task content are the only
  course context.
- The fallback is deterministic but not personalized beyond the node profile and
  the first 160 characters of the student's question.
