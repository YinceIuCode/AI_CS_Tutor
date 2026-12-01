# Authentication API

Authentication is implemented by `modules/authenticate/`:

| File | Responsibility |
| --- | --- |
| `login.py` | Session creation, access-token refresh, current profile, guest accounts |
| `signup.py` | Registered user creation |
| `logout.py` | Clearing authentication cookies |
| `security.py` | bcrypt, JWT issuing/validation, login rate limiting, client IP |
| `dependencies.py` | Access-token extraction and authorization dependencies |
| `service.py` | Shared response, cookie and error helpers |

All routes in this document use the `/authenticate` prefix. The previous
`/api/auth/*` paths and the `/register`/`/signup` aliases no longer exist.

## `POST /authenticate/sessions` — login

Request:

```json
{
  "email": "student@offbyone.demo",
  "password": "Demo1234"
}
```

Success `200`:

```json
{
  "success": true,
  "message": "Login successful.",
  "accessToken": "<jwt>",
  "user": {
    "id": "uuid",
    "email": "student@offbyone.demo",
    "fullName": "Demo Student",
    "role": "student",
    "accountType": "registered"
  }
}
```

The response sets:

- `accessToken` HttpOnly cookie, `Max-Age = API_ACCESS_TOKEN_TTL_SECONDS`;
- `refreshToken` HttpOnly cookie, `Max-Age = API_REFRESH_TOKEN_TTL_SECONDS`.

The implementation lower-cases and trims the email, looks the user up through
`DatabaseService.get_user_by_email`, and verifies the password with bcrypt cost
12. Legacy seeded hashes beginning with `offbyone_demo_hash::` are accepted once
and replaced by a bcrypt hash after a successful login; plaintext storage is not
supported.

### Rate limiting

`LoginRateLimiter` keeps a thread-safe in-process map keyed by
`client_ip:email`:

- `API_LOGIN_MAX_FAILURES` (default 5) failures lock the key for
  `API_LOGIN_LOCK_SECONDS` (default 300);
- the third and fourth failure apply a short lock of `min(30, lock_seconds)`;
- a successful login clears the record;
- locked requests return `429` with `details.retryAfter`.

The limiter is per process, not shared across replicas. `get_client_ip` trusts
`X-Forwarded-For` / `X-Real-IP` only when `API_TRUST_PROXY_HEADERS=true`; it
validates the value as an IP address.

### Timing mitigation

`verify_password_with_timing_mitigation` runs a bcrypt check against a fixed
dummy hash when the email does not exist. Unknown-user and wrong-password
responses therefore perform comparable work.

## `POST /authenticate/users` — register

Request:

```json
{
  "fullName": "Nguyen Van B",
  "email": "b@offbyone.demo",
  "password": "MyPassword123",
  "confirmPassword": "MyPassword123"
}
```

`confirmPassword` is optional. Validation requires a non-empty full name, an
email matching `^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$`, and a
password of 8–72 UTF-8 bytes. When `confirmPassword` is supplied it must match.

Success `201` returns the same `accessToken`/`user` shape as login and sets both
auth cookies. The database operation is
`DatabaseService.create_user_with_progress`, which creates the `users` row and
the initial `user_progress` row.

Errors:

- `400` invalid fields or an email that already exists;
- `503` database unavailable or JWT configuration missing.

A unique-constraint race (`DuplicateRecordError`, PostgreSQL `23505`) is also
mapped to `400`.

## `PATCH /authenticate/sessions/current` — refresh

The refresh token is read from the `refreshToken` cookie, the `refresh_token`
cookie, or a JSON body:

```json
{ "refreshToken": "<jwt>" }
```

The token must be a valid JWT with `type="refresh"` and a `sub`. The backend
loads the user again, issues a new access token, returns the current `user`, and
sets a new `accessToken` cookie. The refresh token itself is not rotated or
revoked.

Success `200`:

```json
{
  "success": true,
  "message": "Token refreshed successfully.",
  "accessToken": "<jwt>",
  "user": { "...": "..." }
}
```

Errors: `401` when the token is missing, invalid, expired or the user no longer
exists; `503` when JWT configuration or the database is unavailable.

## `DELETE /authenticate/sessions/current` — logout

Returns `200` with the standard success envelope and deletes the
`accessToken`, `access_token`, `refreshToken` and `refresh_token` cookies.
Logout is idempotent and does not require a session.

Because tokens are stateless JWTs and the backend keeps no revocation list, an
already-issued token remains cryptographically valid until it expires even after
logout.

## `GET /authenticate/users/me` — current profile

Requires an access token. Returns:

```json
{
  "success": true,
  "message": "Profile retrieved.",
  "user": {
    "id": "uuid",
    "email": "student@offbyone.demo",
    "fullName": "Demo Student",
    "role": "student",
    "accountType": "registered"
  }
}
```

The identity in the token is used to reload the user from the database. Errors:
`401` missing/invalid token or missing user id claim; `404` the user no longer
exists; `503` database unavailable.

## `POST /authenticate/guests` — guest account

Creates a `users` row with `account_type="guest"`, a generated email
`guest_<8 hex>@offbyone.local`, `role="student"` and `password_hash=NULL`. It
also creates the initial `user_progress` row and returns an access token and the
same `user` payload.

Only the `accessToken` cookie is set; guests receive no refresh token. Errors:
`500` when guest creation returns no row; `503` when the database or JWT
configuration is unavailable.

## Authorization model

Authentication answers *who the caller is*; authorization answers *what the
caller may do*. The backend implements both separately.

### Token validation

`get_current_user` is used by protected endpoints:

1. It takes the bearer token from `Authorization`, otherwise the `accessToken`
   or `access_token` cookie.
2. `verify_token(token, expected_type="access")` requires `exp`, `iat` and `sub`,
   checks the signature and algorithm, and rejects tokens whose `type` is not
   `access`.
3. The resulting user dictionary contains `id` (`sub`), `email`, `role`
   (default `student`) and `accountType` (default `registered`).

### Permission checks

| Dependency | Applied to | Rule |
| --- | --- | --- |
| `get_current_user` | `POST /exercise/submissions`, `GET /authenticate/users/me`, progress routes | Valid access token required |
| `require_role("admin", "tutor")` | `POST /lecture/documents` | Caller role must be `admin` or `tutor` |
| `require_self_or_admin(user_id, current_user)` | `GET`/`PATCH /lecture/users/{user_id}/progress` | Caller id must equal `user_id`, unless role is `admin` |

`UnauthorizedException` (`401`) and `ForbiddenException` (`403`) are converted
to the standard error envelope by the application exception handlers.

### Public routes

The roadmap, task detail, quiz attempt and tutor guidance routes do not require
a token. They read course data only. The tutor route accepts a task id in the
path but does not persist a conversation.

## Cookie and JWT configuration

| Setting | Default | Effect |
| --- | --- | --- |
| `API_JWT_KEY` | empty | HMAC signing key; authentication is unavailable when empty |
| `API_JWT_ALGORITHM` | `HS256` | One of `HS256`, `HS384`, `HS512` |
| `API_ACCESS_TOKEN_TTL_SECONDS` | `900` | Access-token and access-cookie lifetime |
| `API_REFRESH_TOKEN_TTL_SECONDS` | `604800` | Refresh-token and refresh-cookie lifetime |
| `API_COOKIE_SECURE` | `False` | `Secure` cookie flag |
| `API_COOKIE_SAMESITE` | `lax` | `lax`, `strict` or `none` |
| `API_COOKIE_DOMAIN` | unset | Optional cookie domain |
| `API_TRUST_PROXY_HEADERS` | `False` | Trust `X-Forwarded-For` / `X-Real-IP` |
| `API_LOGIN_MAX_FAILURES` | `5` | Failures before the full lockout |
| `API_LOGIN_LOCK_SECONDS` | `300` | Full lockout duration |

Access-token claims: `sub`, `email`, `role`, `accountType`, `type="access"`,
`jti`, `iat`, `exp`.

Refresh-token claims: `sub`, `type="refresh"`, `jti`, `iat`, `exp`.

`SameSite=None` forces `Secure` in `set_auth_cookies`, as required by browsers.

## Known limitations

- The rate limiter is process-local; multi-replica deployments need a shared
  store.
- Refresh tokens are neither rotated nor revoked, and there is no server-side
  token denylist.
- The API does not implement a CSRF token. It relies on the configured cookie
  `SameSite` policy and on clients using the bearer header when appropriate.
- Role and account type are read from the token; profile changes do not
  invalidate existing access tokens before expiry.
