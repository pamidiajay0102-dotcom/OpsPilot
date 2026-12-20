# Backend code review

Scope: MongoDB integration, auth and permissions, API behaviour, input validation, error handling, security,
database operations, test coverage.

## How this was done

Code was read, then each suspicion was turned into an executed probe. Only issues that reproduced were fixed.
A fuzz probe sent 22 routes x 4 id shapes x 19 odd bodies (arrays, nulls, wrong types, `__proto__`, operator
objects) with an admin token and looked for failures that were not just "database not connected". It found none.

**Nothing in this project has ever run against a live MongoDB** (none is reachable in the build sandbox).
Endpoint tests stub Mongoose; query logic is run through `mingo` against records built from the real schema.

## Confirmed bugs (all fixed, each with a regression test in `tests/review.test.js`)

| # | Bug (reproduced before the fix) | Fix |
|---|---|---|
| 1 | `GET /api/tickets/%E0%A4%A` returned **500**; a client error | Express 4xx errors map to the same status with standard text (`Malformed URL` for URIError) |
| 2 | `JWT_EXPIRES_IN=abc` booted fine, then every login returned **500** | Validated at startup in `env.js` |
| 3 | `?page=99999999999999999999` accepted; precision silently lost beyond 2^53 | `page is too large` (400) when `skip` is not a safe integer. Effect on a real MongoDB was not observed |
| 4 | A token issued before an admin password reset kept working until expiry | New `User.passwordChangedAt` (additive), set by the pre-save hook on password change of an existing account; `authenticate` rejects older tokens |
| 5 | With `NODE_ENV` unset (defaults to development) every error body, even a 401, included a stack trace | Stack only when `NODE_ENV` is explicitly set to something other than `production` |

Each fix was reverted one at a time and the regression tests failed every time, then the fix was restored.
Item 5 is hardening of a default rather than a logic error. Item 4 adds one optional field to the User model.

## Checked and found fine

Refs saved as ObjectIds when a document is assigned; users loaded without `select:false` password still save;
required/enum/maxlength rules reject bad tickets; every user-supplied `RegExp` is escaped; no `eval`, `$where` or
unused imports; Express 5 leaves `?x[$ne]=1` inert; JWT algorithm pinned; role and active flag re-read per request;
runtime `npm audit`: 0 vulnerabilities.

## Known limitations (not fixed)

- No live-MongoDB run. Real index builds, aggregation behaviour and transactions are unverified.
- No login rate limiting or lockout; CORS defaults to `*`; no self-service password change.
- No transactions: a failure between ticket, message and activity writes can leave partial data.
- Regex search has no text index and scans; unique indexes build at startup and can fail on duplicate data.
- Token revocation is limited to deactivation and password change (same-second edge case on the latter).
- Agents may view and edit all tickets (by design). `/api/health` is public.
- Frontends must escape ticket, message and template text (stored as given).
- SLA hours are calendar hours. The API contract was designed here because the original was not available.
- `scripts/seed*.js` `main()` and `src/server.js` are not covered by tests.
- Dev-only audit findings remain in Jest's dependency chain.
