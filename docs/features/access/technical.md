# Access: technical details

## Modules

| Module | Responsibility |
|---|---|
| `worker/access-gate.ts` | Hono middleware in front of every `/api` route except `/api/health`. Verifies the token, checks the Allowlist, attaches the Owner. |
| `worker/index.ts` | Routes: `GET /api/health`, `GET /api/me`, the JSON 404. |
| `worker/env.ts` | The Instance configuration the Worker reads (`NEON_AUTH_BASE_URL`, `ALLOWED_EMAILS`, `DATABASE_URL`), all optional so missing values fail closed. |
| `src/lib/auth.ts` | `@neon/auth` client with the React adapter; Google sign-in, sign-out, and the session JWT. |
| `src/lib/api.ts` | Calls `/api` with the JWT as a bearer token; turns error bodies into `ApiError(status, code)`. |
| `src/lib/owner.tsx` | Combines the Neon Auth session with `GET /api/me` into one Owner state the routes follow. |
| `shared/api-types.ts` | Response shapes and error codes shared by the Worker and the app. |

## Sign-in and a guarded request

```mermaid
sequenceDiagram
  participant App
  participant NeonAuth as Neon Auth
  participant Worker
  App->>NeonAuth: signIn.social(google)
  NeonAuth-->>App: session with a short-lived JWT
  App->>Worker: GET /api/me (Authorization: Bearer JWT)
  Worker->>NeonAuth: GET /.well-known/jwks.json (first request per isolate)
  NeonAuth-->>Worker: public keys
  Worker->>Worker: verify signature and expiry, check email on Allowlist
  Worker-->>App: 200 Owner, or 401 / 403 / 503
```

## The token

Neon Auth issues JWTs with Better Auth's `jwt` plugin, which signs the session user as the payload. The gate relies on three claims:

```json
{
  "sub": "4f0c2a7e-1b7d-4a55-9d0e-6a1c2f3b9e10",
  "email": "owner@example.com",
  "emailVerified": true,
  "exp": 1796480000
}
```

- `sub` becomes the Owner id (the Neon Auth user id, also the key of the Owner's preferences).
- `email` is lowercased and compared with the Allowlist; a token without it is a `401`.
- `emailVerified` must be `true`, otherwise `403 not_allowlisted`.

Keys come from `<NEON_AUTH_BASE_URL>/.well-known/jwks.json` through `jose`'s remote key set, kept per isolate and per URL, so verification costs no request once the keys are cached. The app reads the JWT from the Neon Auth session (`session.token`), which the client refreshes when it expires.

## Gate outcomes

| Condition (checked in order) | Status | Body |
|---|---|---|
| `NEON_AUTH_BASE_URL` missing or Allowlist empty | 503 | `{"error":"instance_misconfigured"}` (logged) |
| No bearer token, or verification fails (malformed, expired, wrong signature), or no `sub`/`email` | 401 | `{"error":"unauthorized"}` |
| `emailVerified` not `true`, or email not on the Allowlist | 403 | `{"error":"not_allowlisted"}` |
| Otherwise | — | request proceeds with the Owner `{ id, email }` |

On the app side, a `401` from `/api/me` while a session exists signs the stale session out; a `403` shows "access not granted"; a `503` shows "Instance misconfigured".

## Tests

`test/access-gate.test.ts` exercises the Worker over HTTP in the Workers runtime. `test/support/neon-auth.ts` signs tokens with a test Ed25519 key pair and stubs `fetch` to serve its public key from the JWKS URL; any other outbound request except the test database proxy fails, so tests never reach Neon Auth or Google. Misconfiguration cases call the Worker's `fetch` with an overridden environment.

## Known limitations

- The Allowlist is a variable, not a table; one Owner per Instance is the model ([ADR-0005](../../adr/0005-self-hosted-single-owner-instances.md)).
- Issuer and audience claims are not checked: the Instance-specific JWKS already pins the issuer.
- The browser round trip with real Google is verified manually, with the checklist in [Deploy your own](../../deploy-your-own.md#9-verify-the-instance).
