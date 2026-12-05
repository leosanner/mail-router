---
feature: access
status: active
created: 2026-12-05
updated: 2026-12-05
spec: "#1"
milestone: "Foundation"
---

# Access

Decides who may use an Instance. The **Owner** signs in with Google through Neon Auth, and every `/api` request is let through only when its token is valid and its verified email is on the Instance's **Allowlist**. Anyone else with a Google account can sign in, but gets an "access not granted" screen and no data ([ADR-0003](../../adr/0003-google-sign-in-with-allowlist.md)).

## How it works

```mermaid
flowchart TD
  A[Open the Instance] --> B{Neon Auth session?}
  B -- no --> C[Sign-in screen]
  C --> D[Sign in with Google] --> B
  B -- yes --> E["GET /api/me with the session JWT"]
  E --> F{Access gate}
  F -- "200" --> G[App shell]
  F -- "403 not_allowlisted" --> H[Access not granted screen]
  F -- "401 unauthorized" --> I[Stale session signed out] --> C
  F -- "503 instance_misconfigured" --> J[Instance misconfigured screen]
  H -- Sign out --> C
```

The app asks the server, not itself: the answer of `GET /api/me` decides which screen a signed-in person sees. The same gate guards every other `/api` route, so calling the API directly gets the same answers.

## Example

The Instance is configured with `ALLOWED_EMAILS=owner@example.com, second@example.com`:

| Request | Answer |
|---|---|
| `GET /api/health` (no token) | `200 {"status":"ok"}` |
| `GET /api/me` (no token) | `401 {"error":"unauthorized"}` |
| `GET /api/me`, expired or forged token | `401 {"error":"unauthorized"}` |
| `GET /api/me`, token for `stranger@example.com` | `403 {"error":"not_allowlisted"}` |
| `GET /api/me`, token for `Owner@Example.com` | `200` with the Owner below |

```json
{
  "id": "4f0c2a7e-1b7d-4a55-9d0e-6a1c2f3b9e10",
  "email": "owner@example.com",
  "preferences": { "language": "pt-BR" }
}
```

## Rules and limits

- Google is the only sign-in method offered.
- The Allowlist is the Worker variable `ALLOWED_EMAILS` (comma-separated), compared case-insensitively. Changing it needs no code change.
- The email must be **verified** in the token; an unverified email is treated as not on the Allowlist.
- Fail closed: if `NEON_AUTH_BASE_URL` is missing or the Allowlist is empty, every `/api` request except health gets `503 instance_misconfigured` and the Worker logs `Instance misconfigured`.
- The gate runs before routing: an unknown `/api` path answers `401` without a valid token and `404 {"error":"not_found"}` with one.
- Signing out happens in the account menu, and on the "access not granted" screen so another Google account can be tried.

## More

- [Technical details](./technical.md)
- [Changelog](./CHANGELOG.md)
- [Deploy your own](../../deploy-your-own.md): configuring Neon Auth, Google and the Allowlist
- Related: [ADR-0002](../../adr/0002-single-worker.md), [ADR-0003](../../adr/0003-google-sign-in-with-allowlist.md), [ADR-0005](../../adr/0005-self-hosted-single-owner-instances.md); glossary terms **Owner**, **Allowlist**, **Instance**
