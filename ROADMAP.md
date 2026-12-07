# Roadmap

Each spec goes through the full workflow ([docs/dev/workflow.md](./docs/dev/workflow.md)) and gets its own GitHub milestone. Only the next spec is published; each later spec starts with a short `grill-with-docs` round, because building the earlier ones will change it.

| # | Spec | Scope | Depends on | Status |
|---|---|---|---|---|
| 1 | **Foundation** | Project scaffold, Google sign-in through Neon Auth + Allowlist, i18n app shell (English, pt-BR), CI, first production deploy, "Deploy your own" guide | — | Done |
| 2 | **Domains** | Domain setup (Resend + Cloudflare automation, confirmation before replacing records, re-run), Sending / Receiving status, Domain removal with explanation, Addresses, signatures, Forwarding destinations | 1 | Done |
| 3 | **Receiving** | Inbound handler, Message storage, deduplication, failure handling (a failed save never blocks forwarding), Attachments (R2), Unmatched messages, authentication results, inbox (read/unread, archive, filter, search) | 2 | Align |
| 4 | **Sending** | Markdown / HTML editor with preview, Drafts, sending, Conversations and replies (incl. replying to Unmatched messages), Delivery status via Resend webhooks | 3 | Planned |
| 5 | **Agents** | Agent keys scoped to Addresses, Send policy (Draft by default), MCP endpoint | 4 | Planned |

## Later (not scheduled)

Sending Attachments, labels, trash with restore, spam filtering, rich-text editor, Draft notifications, more than one Owner per Instance, more sign-in methods.
