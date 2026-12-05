# Mail Router

Send and receive email on your own domains from one place, self-hosted on your own Cloudflare, Neon and Resend accounts.

- **Send** from addresses like `contact@example.com` through [Resend](https://resend.com).
- **Receive** through [Cloudflare Email Routing](https://developers.cloudflare.com/email-routing/) into your own inbox, with optional forwarding.
- **Set up domains automatically**: DNS records, verification and routing are configured for you.
- **Write** in Markdown or HTML, keep Drafts, and follow Conversations.
- **Agents** (planned): let AI agents read and send mail through MCP, with Drafts for your review.

> Status: early development. See [ROADMAP.md](./ROADMAP.md).

## Stack

React + Vite, a single Cloudflare Worker (Hono API + email handler), Neon Postgres with Drizzle, Neon Auth (Google sign-in).

## Docs

- [ROADMAP.md](./ROADMAP.md): what is being built, in which order
- [GLOSSARY.md](./GLOSSARY.md): the project's vocabulary
- [docs/adr/](./docs/adr/): architecture decisions
- [AGENTS.md](./AGENTS.md): how AI agents (and humans) work in this repo
- [docs/deploy-your-own.md](./docs/deploy-your-own.md): create your own Instance

## Deploy your own

Mail Router has no hosted service: each Owner runs their own Instance. [docs/deploy-your-own.md](./docs/deploy-your-own.md) walks through creating one on Cloudflare and Neon, lists every variable and secret, and ends with a verification checklist.

## Development

```sh
npm ci
cp .dev.vars.example .dev.vars   # fill with your Neon dev branch and Allowlist
cp .env.example .env
npm run dev                      # app + /api at http://localhost:5173

npm run db:test:up               # Postgres + local Neon HTTP proxy in Docker
npm test                         # tests in the Workers runtime
npm run typecheck
```

See [Local development](./docs/deploy-your-own.md#local-development) for details.

## License

[MIT](./LICENSE)
