# AGENTS.md

Mail Router lets one Owner send and receive email on their own domains: Resend sends, Cloudflare Email Routing receives, Neon Postgres stores, and a single Cloudflare Worker serves the React app, the API and the inbound mail handler. Agents (via MCP) come later. It is open source and self-hosted: one Instance per Owner.

`AGENTS.md` is the source of truth for agent instructions. `CLAUDE.md` only imports it.

## Before working

- Read [GLOSSARY.md](./GLOSSARY.md) and use its terms exactly (Domain, Address, Message, Conversation, Draft, Owner, Instance, ...).
- Read the ADRs in [docs/adr/](./docs/adr/) that touch the area you are changing. Surface contradictions instead of silently overriding them.
- Check [ROADMAP.md](./ROADMAP.md) to see which spec the work belongs to.
- Follow every rule in [.agents/rules/](./.agents/rules/).

## Workflow

Align → Spec → Tickets → Implement → Document → PR. Full description: [docs/dev/workflow.md](./docs/dev/workflow.md).

- Issue tracker: GitHub Issues, one milestone per spec. See [docs/agents/issue-tracker.md](./docs/agents/issue-tracker.md).
- Domain docs: single context, `GLOSSARY.md` at the root and ADRs in `docs/adr/`. See [docs/agents/domain.md](./docs/agents/domain.md).

### Workflow origin

The skills in `.agents/skills/`, the rules in `.agents/rules/`, `docs/agents/` and `docs/dev/workflow.md` were copied from the `dev-agentic-workflow` repository (commit `0af0f02`, 2026-12-05). Third-party skill origins are listed in [.agents/skills/SOURCES.md](./.agents/skills/SOURCES.md). Feature documentation lives in `docs/features/<feature>/`, a convention decided upstream.

## Structure

- `src/`: React + Vite app (the UI).
- `worker/`: the Cloudflare Worker (Hono API under `/api`, `email()` handler).
- `drizzle/`: database migrations.
- `.agents/skills/`: one folder per skill. `.claude/skills` is a symlink to it; do not write inside the symlink.
- `docs/adr/`, `docs/features/`, `docs/dev/`, `docs/agents/`: decisions, feature docs, workflow, skill configuration.

## Conventions

- Code, docs, commits and issues are in English. The UI ships in English and Portuguese (pt-BR); all UI strings go through i18n.
- Nothing Instance-specific is committed: no real domains, email addresses, account IDs or secrets. Use `example.com` in docs, tests and examples.
- Secrets live only in Cloudflare (`wrangler secret put`) and in an untracked `.dev.vars` locally. GitHub holds none.
