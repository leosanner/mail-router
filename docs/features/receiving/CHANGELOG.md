# Changelog: Receiving

## 2026-12-07: Receiving

- Spec: #17 (milestone "Receiving")
- Tickets: #18, #19, #20, #21, #22, #23, #24, #25, #26
- Feature created: the Worker's `email()` handler accepts mail for every Domain. It stores one Message per recipient Address (raw email, HTML body and Attachments in R2; parsed fields in Postgres) and forwards new Messages to the Address's Forwarding destinations, following ADR-0008.
- Retries are deduplicated by `Message-ID`. Mail for a zone that is not a Domain, and Unmatched messages on Domains that reject them, are refused permanently.
- Unmatched messages are kept in their own view per Domain and never forwarded.
- SPF, DKIM and DMARC are recorded from Cloudflare's own `Authentication-Results` header. The Message view warns when DMARC did not pass.
- An inbox for all Domains and Addresses, newest first and paginated. It has filters (Domain, Address, unread, Archived), full-text search, and bulk read, unread, Archive and unarchive. The navigation shows unread counts.
- The Message view shows headers and forward notices. HTML is shown sanitised in a sandboxed frame, with "Load images". Attachments download only while signed in.
- Removing an Address keeps its Messages. Removing a Domain deletes its Messages and their R2 files, and its preview says how many.
- New R2 binding `MAIL_BUCKET` (bucket `mail-router-mail`), and new tables `messages`, `message_attachments` and `message_forwards` (`drizzle/0005_messages.sql`).
