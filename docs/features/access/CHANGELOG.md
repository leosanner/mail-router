# Changelog: Access

## 2026-12-05: Foundation

- Spec: #1 (milestone "Foundation")
- Tickets: #2, #3
- Feature created: the Owner signs in with Google through Neon Auth; every `/api` route except health requires a valid token whose verified email is on the Allowlist.
- Accounts not on the Allowlist see an "access not granted" screen with sign-out.
- A misconfigured Instance (no Neon Auth URL, empty Allowlist) denies every request and logs it.
- `GET /api/me` returns the Owner's identity.
