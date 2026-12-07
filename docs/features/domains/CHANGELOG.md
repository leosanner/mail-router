# Changelog: Domains

## 2026-12-07: Receiving

- Spec: #17 (milestone "Receiving")
- Tickets: #21, #26
- "Reject Unmatched messages" now takes effect: such mail is refused permanently instead of kept as an Unmatched message.
- Removing an Address keeps its Messages; the confirmation says so.
- Removing a Domain also deletes its Messages and their R2 files; the removal preview gains `messageCount` and the confirmation shows it.
- The `email()` handler no longer rejects all inbound mail; see [Receiving](../receiving/README.md).

## 2026-12-05: Domains

- Spec: #7 (milestone "Domains")
- Tickets: #15, #8, #9, #10, #11, #12, #13 (#14, the manual provider checks, still open)
- Feature created: the Owner adds a Domain from a Cloudflare zone and applies a Domain setup plan. Setup turns on Email Routing and points the catch-all at the Worker (Receiving), and optionally creates the Resend domain and writes its records (Sending).
- Changes to existing mail configuration need confirmation: deleting another provider's MX, merging into SPF, replacing a catch-all, changing records at `send` or `resend._domainkey`. DMARC `p=none` is added only when none exists.
- Live Sending and Receiving statuses, "Check again", and "Retry Sending" for receive-only Domains.
- Addresses with display name and Markdown Signature, the "reject Unmatched messages" setting (stored only), and a shared list of Forwarding destinations verified by Cloudflare.
- Domain removal with a preview and a typed confirmation, undoing only what Mail Router created.
- The Worker rejects all inbound mail with "This address is not accepting mail yet." until Spec 3.
- New tables: `domains`, `addresses`, `forwarding_destinations`, `address_destinations`.
- Known gaps: `EMAIL_WORKER_NAME` missing from the deploy guide, DNS listing limited to one page of 100 records, provider checks from #14 pending (see [technical notes](./technical.md#known-gaps-open)).
