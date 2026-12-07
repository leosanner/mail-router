---
feature: domains
status: active
created: 2026-12-05
updated: 2026-12-07
spec: "#17"
milestone: "Receiving"
---

# Domains

Lets the Owner bring their own **Domains** into Mail Router without touching Cloudflare or Resend by hand. The Owner picks a Cloudflare zone, and **Domain setup** configures Cloudflare Email Routing for **Receiving** and, optionally, Resend for **Sending**. It shows a plan first and asks before changing anything that already exists. On each Domain the Owner manages **Addresses** (with a display name and a Markdown **Signature**) and the "reject **Unmatched messages**" setting. One shared list of **Forwarding destinations** serves every Address. Removing a Domain undoes only what Mail Router created.

What happens to inbound mail once a Domain is set up is described in [Receiving](../receiving/README.md). Sending mail and rendering Signatures come in Spec 4.

## How it works

```mermaid
flowchart TD
  A[Domains: pick a Cloudflare zone] --> B["Add Domain, Set up Sending on by default"]
  B --> C[Domain page: setup plan]
  C --> D{Any change needs confirmation?}
  D -- no --> F[Apply]
  D -- yes --> E[Owner ticks each confirmation] --> F
  F --> G{Resend accepted the domain?}
  G -- yes --> H["Receiving Active, Sending Pending until Resend verifies"]
  G -- "no, or Sending not requested" --> I["Receiving Active, Domain receive-only"]
  I -- Retry Sending --> G
  H --> J[Add Addresses, pick Forwarding destinations]
  I --> J
  J -. later .-> K[Remove Domain: preview, type the name]
```

Adding a Domain only records it. Nothing changes at a provider until the Owner applies the setup plan. The plan reads the zone's current DNS, Email Routing and catch-all rule, and the Resend domain if one exists. It lists every step as **create**, **keep**, **change** or **delete**. Steps that touch something the Owner already had need a confirmation. Setup can be applied again at any time: steps already in place are planned as "keep", so a re-run fixes drift and finishes a run that failed partway. Statuses are read live from Cloudflare and Resend whenever a Domain is opened or "Check again" is pressed.

## Example

The Owner adds `example.com`, a zone that already receives mail through Google Workspace, with Sending on. `GET /api/domains/{id}/setup-plan` returns (trimmed):

```json
{
  "changes": [
    { "id": "dns:rec-mx-1", "kind": "dns", "action": "delete", "requiresConfirmation": true,
      "record": { "type": "MX", "name": "example.com", "content": "smtp.google.com" } },
    { "id": "dns:rec-spf", "kind": "dns", "action": "change", "requiresConfirmation": true,
      "record": { "type": "TXT", "name": "example.com", "content": "v=spf1 include:_spf.google.com ~all" } },
    { "id": "dmarc", "kind": "dmarc", "action": "create", "requiresConfirmation": false },
    { "id": "email-routing", "kind": "email_routing", "action": "create", "requiresConfirmation": false },
    { "id": "catch-all", "kind": "catch_all", "action": "create", "requiresConfirmation": false }
  ],
  "sending": { "region": "us-east-1", "regionDiffers": false, "error": null }
}
```

Applying with `{ "confirm": [] }` answers `409 confirmation_required` with the two unconfirmed changes, and nothing changes. Applying with `{ "confirm": ["dns:rec-mx-1", "dns:rec-spf"] }` leaves the zone like this:

| Record | Before | After |
|---|---|---|
| `MX example.com` | `smtp.google.com` | gone; Cloudflare's `route1/2/3.mx.cloudflare.net` instead |
| `TXT example.com` (SPF) | `v=spf1 include:_spf.google.com ~all` | `v=spf1 include:_spf.mx.cloudflare.net include:_spf.google.com ~all` |
| `TXT _dmarc.example.com` | none | `v=DMARC1; p=none` (added by Mail Router) |
| Email Routing | off | on, records locked |
| Catch-all rule | none | Worker action, this Worker |
| `send.example.com`, `resend._domainkey.example.com`, ... | none | exactly the records Resend returned |

The Domain then shows **Receiving: Active** and **Sending: Pending** until Resend verifies its records.

## Statuses

| Sending | When |
|---|---|
| Not set up | No Resend domain (Sending not requested, or Resend refused; the reason is shown) |
| Pending | Resend says `not_started`, `pending`, `partially_verified` or `temporary_failure` |
| Active | Resend says `verified` |
| Failed | Resend says `failed` or `partially_failed`; Resend's reason is shown |

| Receiving | When |
|---|---|
| Not set up | Setup has not turned on Email Routing or set the catch-all yet |
| Active | Email Routing is enabled and `ready`, and the catch-all is enabled with a Worker action naming this Worker |
| Needs attention | Anything else after setup ran: routing turned off, records unlocked, catch-all changed or disabled |

While Sending is not Active, the Domain page lists each Resend record with its status, and every Address on the Domain is marked "can't send yet".

## Rules and limits

- A Domain is always the root of a Cloudflare zone the Instance's token can see ([ADR-0001](../../adr/0001-resend-sends-cloudflare-receives.md)). A zone can be a Domain only once. It can be added again after removal.
- What needs confirmation:
  - deleting root MX records that point to another mail provider, which then stops receiving the Domain's mail;
  - editing an existing root SPF record (Cloudflare's include is merged in, everything else kept);
  - replacing a catch-all rule that Mail Router did not set (repairing Mail Router's own catch-all needs no confirmation);
  - changing a different record already at `send` or `resend._domainkey`.
- Never touched: an existing `_dmarc` record. When there is none, setup adds `v=DMARC1; p=none`.
- Sending is optional per Domain. Resend's region is `RESEND_REGION` (default `us-east-1`) and cannot change later. A domain already in Resend with the same name is reused, and the plan says when its region differs.
- If Resend refuses (for example the plan's domain limit), Receiving setup still completes and the Domain stays receive-only with the reason stored. "Retry Sending" tries again.
- Addresses: the local part is lower-cased, must be a valid dot-atom of up to 64 characters, is unique per Domain and never changes. The display name and Signature can be edited. Addresses can be created on receive-only Domains.
- Forwarding destinations: adding one creates (or reuses) a Cloudflare destination address on the account. Only Verified destinations can be picked for an Address. Removing one from Mail Router takes it off every Address but leaves it in Cloudflare.
- "Reject Unmatched messages" is off by default. When on, mail to a local part that is not an Address is refused permanently instead of kept ([Receiving](../receiving/README.md)).
- Removing an Address keeps the Messages it received; the confirmation says so.
- Removal asks the Owner to type the domain name. It turns Email Routing off only if Mail Router turned it on (otherwise only Mail Router's catch-all is disabled). It deletes the Resend domain and the DMARC record only if Mail Router created them. It deletes the Domain, its Addresses, and its Messages (Unmatched messages included) with every file of theirs in R2; the preview says how many Messages. A catch-all Mail Router replaced cannot be put back.
- Every endpoint sits behind the [access gate](../access/README.md). Missing provider settings answer `instance_misconfigured` and name the setting, which the UI explains in English and pt-BR.

## More

- [Technical details](./technical.md): modules, setup and removal sequences, data model, known gaps, provider checks
- [API](./api.md): endpoints, payloads and error codes
- [Changelog](./CHANGELOG.md)
- [Deploy your own](../../deploy-your-own.md): provider settings and Cloudflare token permissions
- Related: [ADR-0001](../../adr/0001-resend-sends-cloudflare-receives.md), [ADR-0005](../../adr/0005-self-hosted-single-owner-instances.md), [ADR-0007](../../adr/0007-catch-all-to-worker.md); glossary terms **Domain**, **Sending**, **Receiving**, **Domain setup**, **Address**, **Signature**, **Forwarding destination**, **Unmatched message**
