# Authentication and Authorization

The HTTP contract is documented in
[`../api/authentication.md`](../api/authentication.md). This page describes how
the implementation resolves identity, issues tokens and enforces permissions.

## Components

```mermaid
flowchart TD
    Request["HTTP request"] --> Extract["_extract_token\nAuthorization: Bearer\nor accessToken cookie"]
    Extract --> Verify["verify_token(expected_type='access')"]
    Verify --> Claims["JWT claims\nsub, email, role, accountType"]
    Claims --> User["user dict\nid, email, role, accountType"]
    User --> Role{"require_role\nadmin/tutor?"}
    User --> Owner{"require_self_or_admin\ncaller == user_id or admin?"}
    Role -->|no| Forbidden["403 ForbiddenException"]
    Owner -->|no| Forbidden
    Role -->|yes| Handler["Route handler"]
    Owner -->|yes| Handler
    Verify -->|invalid/expired| Unauthorized["401 UnauthorizedException"]
```

| Module | Role |
| --- | --- |
| `modules/authenticate/login.py` | Login, refresh, profile, guest creation |
| `modules/authenticate/signup.py` | Registered user creation |
| `modules/authenticate/logout.py` | Cookie clearing |
| `modules/authenticate/security.py` | bcrypt, JWT encode/decode, rate limiter, client IP |
| `modules/authenticate/dependencies.py` | Token extraction and authorization dependencies |
| `modules/authenticate/service.py` | Cookie helpers, user payload builder, shared error replies |
| `services/database/users.py` | User lookup/creation and atomic user+progress creation |

## Login and token issuance

```mermaid
sequenceDiagram
    participant C as Client
    participant L as login.py
    participant R as LoginRateLimiter
    participant D as DatabaseService
    participant S as security.py
    C->>L: POST /authenticate/sessions {email,password}
    L->>R: check(client_ip, email)
    R-->>L: allowed / locked
    L->>D: get_user_by_email(email)
    D-->>L: user or None
    L->>S: verify_password_with_timing_mitigation
    S-->>L: valid, needs_upgrade
    alt invalid
        L->>R: record_failure
        L-->>C: 401 or 429
    else valid
        L->>R: record_success
        L->>S: create_access_token + create_refresh_token
        L->>D: update_user_password (legacy hash only)
        L-->>C: accessToken + user + HttpOnly cookies
    end
```

The implementation is intentionally stateless after issuance:

- Access tokens carry the identity claims needed by `get_current_user`; the
  profile is only reloaded on `/authenticate/users/me`.
- Refresh tokens carry only `sub`, `type`, `jti`, `iat` and `exp`; the user is
  reloaded from the database during refresh.
- No session table, token denylist or server-side revocation exists.
- Logout clears cookies but cannot invalidate an already copied token.

## Password handling

`security.py` implements:

- `hash_password`: bcrypt with cost 12; rejects inputs over 72 UTF-8 bytes.
- `is_bcrypt_hash`: recognizes `$2a$`, `$2b$` and `$2y$` prefixes.
- `verify_password_internal`: bcrypt comparison, plus one-time acceptance of the
  legacy seeded `offbyone_demo_hash::…` format. A successful legacy login
  returns `needs_upgrade=True`, and the login handler replaces the stored value
  with a bcrypt hash.
- `verify_password_with_timing_mitigation`: when no stored hash exists, performs
  a dummy bcrypt comparison so unknown emails do not return noticeably faster.

Plaintext passwords are never stored.

## JWT validation

`verify_token(token, expected_type)`:

1. Rejects an empty token.
2. Resolves `API_JWT_KEY`; a missing key makes the token unusable.
3. Decodes with the configured HMAC algorithm and requires `exp`, `iat` and
   `sub` claims.
4. Rejects any `PyJWTError`.
5. Rejects a token whose `type` does not match `expected_type`.
6. Rejects a token with no `sub`.

`get_current_user` then maps `sub` → `id`, and defaults `role` to `student` and
`accountType` to `registered`.

## Authorization enforcement

Authorization is implemented as FastAPI dependencies, not middleware:

- `get_current_user` → authentication only.
- `require_role("admin", "tutor")` → wraps `get_current_user` and raises
  `ForbiddenException` when the role is not allowed.
- `require_self_or_admin(user_id, current_user)` → allows the caller's own id or
  any `admin`; otherwise raises `ForbiddenException`.

Mapping to routes:

| Route group | Enforcement |
| --- | --- |
| `POST /exercise/submissions` | `get_current_user` |
| `GET /authenticate/users/me` | `get_current_user` |
| `GET`/`PATCH /lecture/users/{user_id}/progress` | `get_current_user` + `require_self_or_admin` |
| `POST /lecture/documents` | `require_role("admin", "tutor")` |
| Public course reads, quiz grading, tutor guidance | No authentication |

The judge stores submissions under the token's `id`, so a client cannot submit
as another user by changing the request body.

## Login rate limiting

`LoginRateLimiter` is a thread-safe, process-local dictionary keyed by
`client_ip:email`:

- failures are counted per key;
- the third and fourth failure apply `min(30, API_LOGIN_LOCK_SECONDS)`;
- reaching `API_LOGIN_MAX_FAILURES` applies the full `API_LOGIN_LOCK_SECONDS`;
- a successful login removes the key;
- expired unlocked records are pruned on failure.

`get_client_ip` uses `request.client.host` unless
`API_TRUST_PROXY_HEADERS=true`; in that case it accepts a valid first
`X-Forwarded-For` address or `X-Real-IP`.

This design does not coordinate across uvicorn workers or replicas. A shared
store would be required for global enforcement.

## Cookies

`set_auth_cookies` always sets `HttpOnly` and `Path=/`, plus the configured
`SameSite`, `Secure` and optional `Domain`. `SameSite=None` forces `Secure`.
`clear_auth_cookies` deletes `accessToken`, `access_token`, `refreshToken` and
`refresh_token` with the same domain.

Login and registration set both cookies. Refresh sets only a new access cookie.
Guest creation sets only an access cookie, because guests cannot refresh.

## Failure behavior

- Missing/invalid access token → `401` with the standard error envelope.
- Role mismatch or ownership mismatch → `403`.
- Missing `API_JWT_KEY` during login/refresh/guest creation → `503` through
  `handle_configuration_error`.
- Database unavailability → `503` through `handle_database_error`.
- Unexpected authentication exceptions are not swallowed; the global handler
  returns `500`.

## Security boundaries and gaps

Implemented:

- bcrypt hashing and dummy-hash timing mitigation;
- signed, expiring access and refresh tokens;
- HttpOnly cookies and configurable `SameSite`/`Secure`;
- per-IP/email login throttling;
- role and ownership checks.

Not implemented:

- refresh-token rotation or revocation;
- token denylist on logout;
- CSRF tokens;
- distributed rate limiting;
- MFA or password-reset flows.
