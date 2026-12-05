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

A "Deploy your own" guide arrives with the Foundation spec.

## License

[MIT](./LICENSE)
