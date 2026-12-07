---
feature: receiving
status: active
created: 2026-12-07
updated: 2026-12-07
spec: "#17"
milestone: "Receiving"
---

# Receiving

Mail sent to the Owner's **Domains** reaches Mail Router and is kept as the source of truth. Every Domain's catch-all sends inbound mail to the Worker ([ADR-0007](../../adr/0007-catch-all-to-worker.md)), and the Worker stores it as one **Message** per recipient **Address**, then copies it to that Address's **Forwarding destinations**. Mail to a local part that is not an Address becomes an **Unmatched message**, unless the Domain rejects them. The Owner reads everything in one inbox. They can filter it by Domain, Address, unread or **Archived**, search it, mark Messages read or unread, and archive them. HTML mail is shown sanitised, with remote images blocked. **Attachments** can be downloaded, **Authentication results** are recorded, and a Message whose DMARC did not pass carries a warning.

## How it works

What the Worker does with one envelope recipient's copy of an email (Cloudflare calls it once per recipient):

```mermaid
flowchart TD
  A[Email arrives for recipient] --> B{Recipient's domain is a Domain?}
  B -- no --> R1["Refuse permanently (setReject)"]
  B -- yes --> C{Local part is an Address?}
  C -- "no, Domain rejects Unmatched" --> R2["Refuse permanently (setReject)"]
  C -- "no, Domain keeps Unmatched" --> D[Save as Unmatched message]
  C -- yes --> E[Save as Message of the Address]
  D --> D2{Saved?}
  D2 -- "yes, or duplicate" --> OK[Accept]
  D2 -- failed --> T[Throw: temporary failure, sender retries]
  E --> F{Save result}
  F -- duplicate --> OK
  F -- stored --> G[Forward to each Forwarding destination, record each outcome] --> OK
  F -- failed --> H[Forward anyway]
  H --> I{At least one copy forwarded?}
  I -- yes --> OK
  I -- no --> T
```

Saving writes the raw email, the HTML body and every Attachment to R2 first, and the Postgres row last, so a row never points at missing files. A failed save never blocks forwarding ([ADR-0008](../../adr/0008-a-failed-save-never-blocks-forwarding.md)). The handler throws only when it could neither save nor forward.

In the app, the inbox lists Messages newest first, page by page. The navigation shows each Domain with its Addresses and an Unmatched entry, each with an unread count. Opening a Message marks it read.

## Example

An email from `alice@example.org` to `contact@example.com` and `sales@example.com`, where `contact` forwards to `me@example.net` and `sales` has no Forwarding destinations:

| Recipient call | Result | Forwarded | In the inbox |
|---|---|---|---|
| `contact@example.com` | Message stored for `contact` | `me@example.net` (recorded as `forwarded`) | under `contact` |
| `sales@example.com` | Message stored for `sales` | nothing | under `sales` |
| `contact@example.com` again (sender retry, same `Message-ID`) | duplicate, nothing stored | nothing | unchanged |
| `info@example.com` (not an Address) | Unmatched message | never | Unmatched view of `example.com` |
| `contact@example.org` (not a Domain) | refused permanently | nothing | — |

The inbox row for the first one, as `GET /api/messages` returns it:

```json
{
  "id": "6f1c2b9e-0d4a-4c55-8a7e-3b2f1e0c9d81",
  "domainId": "0b6c1f7e-8a43-4c1e-9f55-2d7a1c3e9b20",
  "addressId": "a1f3c2d4-6b7e-4f80-9a1b-2c3d4e5f6a7b",
  "recipient": "contact@example.com",
  "unmatched": false,
  "from": { "address": "alice@example.org", "name": "Alice Sender" },
  "subject": "Quarterly invoice",
  "snippet": "Hello, Please find the quarterly invoice details below. Thanks, Alice",
  "sentAt": "2026-12-07T10:00:00.000Z",
  "receivedAt": "2026-12-07T10:00:02.418Z",
  "hasAttachments": false,
  "read": false,
  "archived": false
}
```

## Rules and limits

- **Recipient resolution**: the envelope recipient's domain must exactly match a Domain's name. The local part is lower-cased and matched against that Domain's Addresses, so `Contact@example.com` reaches `contact`.
- **Deduplication**: a Message is unique per (Address, `Message-ID`). An Unmatched message is unique per (Domain, local part, `Message-ID`). A duplicate is accepted quietly and forwarded nowhere. Mail without a `Message-ID` is always stored. Once its Address is removed, a Message no longer takes part in deduplication.
- **Unmatched messages** are never forwarded, stay out of the inbox, and remain Unmatched even if their Address is created later.
- **Forwarding**: only a newly stored Message is forwarded. Each destination's outcome is kept on the Message by email: `forwarded`, `failed` (with Cloudflare's reason), or `skipped_unverified`. The Message view shows "Not forwarded to x@example.com" for the last two. A failed forward never makes the sender retry once the Message is stored.
- **Unverified destinations**: Mail Router does not ask Cloudflare which destinations are verified before each delivery, because that would add API calls and a dependency on the API token to every email. It calls `forward()` and reads the refusal instead. A refusal whose reason mentions verification is recorded as `skipped_unverified`, and any other one as `failed`.
- **Authentication results** come only from the first `Authentication-Results` header, and only when its authserv-id is `mx.cloudflare.net`. Otherwise SPF, DKIM and DMARC are all unavailable. The warning shows whenever DMARC is not `pass`, unavailable included. Mail is never refused or hidden because of them.
- **HTML** is sanitised when served:
  - scripts, event handlers, forms, frames, objects, SVG and similar elements are removed;
  - remote images and CSS `url()`s are dropped unless the Owner chooses "Load images" for that Message;
  - `cid:` images resolve to the Message's inline parts.
  The frame has no scripts and no same-origin access, and the app adds a Content Security Policy of its own.
- **Files** (inline parts and Attachment downloads) are served only to the signed-in Owner.
- **Archive** hides a Message from the inbox without deleting it and leaves its read state unchanged. Unread counts exclude Archived Messages.
- **Size and CPU**: mail up to Cloudflare's 25 MiB limit is stored complete. Parsing costs about 6 ms of CPU per MiB, so the Workers Free plan's 10 ms limit is exceeded by mail of more than about 1 MiB (see [Deploy your own](../../deploy-your-own.md#large-mail-needs-workers-paid)).
- **Removal**: removing an Address keeps its Messages, which keep the recipient address and stay in the inbox and Domain filters. Removing a Domain deletes its Messages, Unmatched messages and every file of theirs in R2.

## More

- [Technical details](./technical.md): modules, the inbound sequence, storage layout, data model, sanitising, tests
- [API](./api.md): endpoints, payloads and error codes
- [Changelog](./CHANGELOG.md)
- [Deploy your own](../../deploy-your-own.md): creating the R2 bucket, Workers Free vs Paid
- Related: [Domains](../domains/README.md), [ADR-0007](../../adr/0007-catch-all-to-worker.md), [ADR-0008](../../adr/0008-a-failed-save-never-blocks-forwarding.md); glossary terms **Message**, **Unmatched message**, **Archived**, **Authentication results**, **Attachment**, **Forwarding destination**, **Address**, **Domain**
