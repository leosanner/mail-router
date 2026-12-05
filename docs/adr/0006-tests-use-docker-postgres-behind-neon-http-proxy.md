# Tests use Docker Postgres behind a local Neon HTTP proxy

The app talks to Neon through `@neondatabase/serverless`, which sends SQL over HTTP to Neon's proxy rather than speaking the Postgres wire protocol. Tests, locally (`docker compose`) and in CI (GitHub Actions service containers), run `postgres:<major>-alpine`, matching the Neon project's major version, behind a local Neon HTTP proxy container, so they exercise the production driver and queries unchanged and need no secrets.

## Considered Options

- **PGlite (in-process Postgres)**: rejected because the Neon HTTP driver cannot reach it, so tests would swap in a different driver and never run the production code path.
- **A Neon test branch**: rejected for tests because CI must run without secrets (the repository is public and accepts fork PRs). The Neon `dev` branch is used only for `npm run dev`.

## Consequences

The local Neon HTTP proxy is a community image, not maintained by Neon. If it stops working, the fallback is a Neon branch for local tests and a secrets-gated CI job.
