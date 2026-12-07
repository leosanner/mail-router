# Domains: technical details

## Modules

| Module | Responsibility |
|---|---|
| `worker/cloudflare/client.ts` | Thin typed wrapper over the Cloudflare v4 API: zones, DNS records, Email Routing settings and DNS, the catch-all rule, account destination addresses. Throws `CloudflareError` with Cloudflare's own message. No domain logic. |
| `worker/cloudflare/config.ts` | Reads `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, or returns the names of the missing ones. |
| `worker/resend/client.ts` | Thin wrapper over the Resend API: list, get, create, verify and delete domains. A `403`/`422` on a call is `ResendRejected` (for example the domain limit); anything else is `ResendError`. |
| `worker/resend/config.ts` | Reads `RESEND_API_KEY` and `RESEND_REGION` (validated against the four Resend regions, default `us-east-1`). |
| `worker/setup/dns.ts` | Plans and applies the Receiving DNS steps: foreign root MX, SPF merge, DMARC. |
| `worker/setup/receiving.ts` | Plans Email Routing and the catch-all, computes the Receiving status, resolves the Worker script name (`EMAIL_WORKER_NAME`, default `mail-router`). |
| `worker/setup/sending.ts` | Plans and writes the records Resend returns, and maps Resend's status to the Sending status. |
| `worker/setup/removal.ts` | Removal preview and removal: undoes only what the Domain row says Mail Router created. |
| `worker/addresses/local-part.ts` | Normalises and validates a local part. |
| `worker/db/domains.ts`, `addresses.ts`, `forwarding-destinations.ts` | Persistence. |
| `worker/index.ts` | The `/api` routes (see [api.md](./api.md)) and the `email()` export, which hands inbound mail to [Receiving](../receiving/technical.md). |
| `shared/api-types.ts` | Request, response and plan types shared by the Worker and the app. |
| `src/screens/Domains.tsx`, `DomainPage.tsx`, `Addresses.tsx`, `Removal.tsx`, `Destinations.tsx` | Zone picker and Domain list; Domain page with statuses, plan, confirmations, Check again, Retry Sending, Unmatched setting; Address editor; removal; Forwarding destinations. All strings go through `src/i18n`. |

## Domain setup: plan and apply

The plan is **read-only**: building it reads Cloudflare and Resend but creates nothing at either provider and writes nothing to the database. `GET /setup-plan` and the first step of `POST /setup` build the same plan.

```mermaid
sequenceDiagram
  participant App
  participant Worker
  participant Cloudflare
  participant Resend
  participant DB as Postgres
  App->>Worker: POST /api/domains/:id/setup {confirm}
  Worker->>Cloudflare: GET email/routing, catch-all rule, dns_records
  opt Sending requested
    Worker->>Resend: list domains, find one with the Domain's name
    opt found
      Worker->>Resend: GET /domains/:id (its DNS records)
    end
  end
  Worker->>Worker: build plan, compare with confirm
  alt a change needing confirmation is not confirmed
    Worker-->>App: 409 confirmation_required + those changes
  else all confirmed
    opt Sending requested
      Worker->>Resend: create domain (region, return path send) unless reused
      alt Resend refuses
        Worker->>DB: store the reason (Domain stays receive-only)
      else created or reused
        Worker->>DB: record Resend domain id, created by Mail Router or not
        Worker->>Cloudflare: re-plan Resend's records against fresh DNS
        alt a record change still needs confirmation
          Worker-->>App: 409 confirmation_required + those changes
        else confirmed
          Worker->>Cloudflare: write Resend's records exactly as returned
        end
      end
    end
    Worker->>Cloudflare: delete foreign root MX, merge SPF, create DMARC if none
    Worker->>DB: record DMARC record id
    Worker->>Cloudflare: POST email/routing/dns (unless already ready)
    Worker->>DB: record Email Routing enabled by Mail Router
    Worker->>Cloudflare: PUT catch-all (Worker action) unless already ours
    Worker->>DB: record catch-all set (and replaced, if it was someone else's)
    Worker->>Resend: POST /domains/:id/verify
    Worker->>Cloudflare: read Email Routing and catch-all again
    Worker-->>App: 200 Domain with live Sending and Receiving
  end
```

Each provider call that fails returns `502 provider_error` with the provider, the step and the provider's message. Every "record" step runs right after its provider step succeeds, so a re-run sees what was already done and plans it as "keep".

### Plan steps

| `id` | `kind` | Planned as | Needs confirmation |
|---|---|---|---|
| `dns:<recordId>` | `dns` | `delete` for a root MX not on `route{1,2,3}.mx.cloudflare.net`; `keep` for Cloudflare's own | Delete: yes |
| `dns:<recordId>` | `dns` | `change` for a root `v=spf1` TXT without `include:_spf.mx.cloudflare.net`; `keep` when it has it | Change: yes |
| `dmarc` | `dmarc` | `create` (`v=DMARC1; p=none`) when no `_dmarc` TXT exists, otherwise `keep` | Never |
| `email-routing` | `email_routing` | `keep` when enabled and `ready`, otherwise `create` (this also re-locks unlocked records) | Never |
| `catch-all` | `catch_all` | `keep` when enabled with a Worker action naming this Worker; `create` when there is no rule; `change` otherwise | `change`: yes, unless Mail Router set this catch-all earlier (drift repair) |
| `resend-domain` | `resend_domain` | `create` when Sending is requested and Resend has no domain with this name yet (its records are unknown until apply creates it) | no |
| `resend:<type>:<name>` | `resend` | `create` when no record of that type and name exists, `keep` when the value matches, `change` otherwise | `change` at `send` or `resend._domainkey`: yes |

The SPF merge inserts `include:_spf.mx.cloudflare.net` right after `v=spf1` and keeps every other mechanism. When there is no SPF record, Cloudflare's Email Routing DNS endpoint creates one on enable.

Resend records are written exactly as Resend returns them (MX, TXT or CNAME, with priority when given), unproxied, at return path `send`. When Sending is requested, the plan also carries `sending: { region, regionDiffers, error }`. For a reused Resend domain, the region is that domain's own, and its records come from fetching it by id. When no Resend domain exists yet, the plan shows the Instance region. The domain is created only during apply, after every confirmation has passed. Before it exists, any record already at `send` or `resend._domainkey` is planned as a confirmation-required change under the same `resend:<type>:<name>` id the real record will get, so the Owner confirms it up front. After creation, apply re-plans Resend's records against fresh DNS and returns `409` if a change still needs confirmation, writing no DNS. The Resend domain stays recorded, so a re-run reuses it.

`POST /domains/:id/sending` (Retry Sending) marks Sending as requested and runs the same plan and confirmation check. It then creates or reuses the Resend domain, writes its records and triggers verification. It does not repeat the Receiving steps.

## Statuses

Statuses are computed on every read and never stored as truth.

- **Receiving** reads `GET /zones/{id}/email/routing` (Email Routing settings: `enabled`, `status`) and the catch-all rule. Enabling and disabling go through `POST`/`DELETE /zones/{id}/email/routing/dns`. "Setup ran" means the Domain row records that Mail Router enabled Email Routing or set the catch-all.
- **Sending** reads the Resend domain by its stored id. With no id, it is Not set up and shows the last stored refusal reason. Each record's own Resend status is returned with it.
- `GET /domains` and `GET /domains/:id` read live statuses. `POST /domains/:id/check` ("Check again") also triggers Resend's verification first.

## Domain removal

```mermaid
flowchart TD
  A["GET removal-preview"] --> B[Owner types the domain name]
  B --> C{"Name matches exactly?"}
  C -- no --> X["409 confirmation_required, nothing changes"]
  C -- yes --> D{Email Routing enabled by Mail Router?}
  D -- yes --> E["Disable Email Routing (DELETE email/routing/dns)"]
  D -- no --> F{Catch-all set by Mail Router?}
  F -- yes --> G[Disable Mail Router's catch-all]
  F -- no --> H
  E --> H{DMARC created by Mail Router?}
  G --> H
  H -- yes --> I["Delete the DMARC record (already gone is fine)"]
  H -- no --> J
  I --> J{Resend domain created by Mail Router?}
  J -- yes --> K["Delete the Resend domain (already gone is fine)"]
  J -- no --> L
  K --> L[Delete the Domain; its Addresses cascade]
```

Any provider failure stops removal with `502 provider_error` (step `remove_domain`) and keeps the Domain, so removal can be retried. When Email Routing is disabled, the catch-all is not disabled separately. Cloudflare is expected to remove its own MX, SPF and DKIM records at that point (still to be confirmed, see [Provider checks](#provider-checks-14)). The preview lists one entry per kind (`email_routing`, `catch_all`, `resend`, `dmarc`) as `disable`, `delete` or `leave`, plus `catchAllReplaced`, the Addresses that will be deleted, and `messageCount`, the Messages (Unmatched included) that will be deleted with their R2 files.

Removal does **not** undo DNS edits made during setup: the Resend records written at `send` and `resend._domainkey`, the SPF merge, and the deleted foreign MX records stay as they are.

## Data model

```mermaid
erDiagram
  domains ||--o{ addresses : "has (cascade)"
  addresses ||--o{ address_destinations : "forwards to"
  forwarding_destinations ||--o{ address_destinations : "used by (cascade)"
```

| Table | Columns that matter |
|---|---|
| `domains` | `name` (unique, lower-cased), `cloudflare_zone_id` (unique), `resend_domain_id`, `sending_requested`, `last_sending_error`, `reject_unmatched` (default false). What Mail Router created: `email_routing_enabled_by_mail_router`, `catch_all_set_by_mail_router`, `catch_all_replaced`, `resend_domain_created_by_mail_router`, `dmarc_record_id`. |
| `addresses` | `domain_id`, `local_part` (unique per Domain, lower-cased), `display_name`, `signature` (Markdown). |
| `forwarding_destinations` | `email` (unique, lower-cased). The Cloudflare destination address is matched by email; no Cloudflare id is stored. |
| `address_destinations` | Join of Addresses and Forwarding destinations. |

Migrations: `drizzle/0001_domains.sql` to `drizzle/0004_forwarding-destinations.sql`.

## Forwarding destinations

Adding one lists the account's destination addresses (`/accounts/{id}/email/routing/addresses`, all pages). It creates the address only when no destination with that email exists, so an existing one is reused without a second verification email. A destination is Verified when Cloudflare's `verified` timestamp is set. Assigning destinations to an Address replaces the whole set. Every id must exist and be Verified, checked live. Deleting a destination removes only Mail Router's row and its joins.

## Inbound mail

The Worker's `email()` handler stores and forwards inbound mail; see [Receiving](../receiving/technical.md). Per [ADR-0007](../../adr/0007-catch-all-to-worker.md), the catch-all is the only Email Routing rule Mail Router uses. Forwarding happens in the Worker, not through Cloudflare rules.

## Tests

`test/domains.test.ts`, `test/addresses.test.ts`, `test/forwarding-destinations.test.ts` and `test/removal.test.ts` go through the Worker's `/api` with a real database ([ADR-0006](../../adr/0006-tests-use-docker-postgres-behind-neon-http-proxy.md)). The inbound tests are described in [Receiving](../receiving/technical.md#tests). Outbound requests hit two stateful in-memory fakes plugged into the test fetch stub:

- `test/support/fake-cloudflare.ts`: zones (paged), DNS records, Email Routing (refuses to enable with foreign root MX, error 2008; creates and locks its MX, SPF and DKIM records on enable; removes them on disable), the catch-all rule, destination addresses, one-shot failures and "dashboard" drift.
- `test/support/fake-resend.ts`: domains with region, records (including a CNAME), status, verify and delete; a one-shot create failure such as the domain limit.

## Known gaps (open)

These are known and not fixed on this branch yet:

- **`EMAIL_WORKER_NAME` is not in the deploy guide.** The catch-all's Worker action names the script from `EMAIL_WORKER_NAME`, default `mail-router` (the name in `wrangler.jsonc`). An Instance whose Worker has another name must set it, otherwise the catch-all points at the wrong script and Receiving shows Needs attention.
- **DNS listing reads one page.** Setup reads the zone's DNS records with `per_page=100` and does not follow further pages. On a zone with more than 100 records, an existing MX, SPF, DMARC or Resend-name record may be missed.
- **Provider behaviour not yet checked against the real APIs** (#14). The fakes assume both behaviours below; see the next section.

## Provider checks (#14)

To be filled in by the manual run on a throwaway zone against the real Cloudflare and Resend APIs. If a result differs from what the fakes assume, the fakes and code change with it.

| Check | Fakes assume | Result | Checked on |
|---|---|---|---|
| Creating a destination address through the API sends Cloudflare's verification email | Yes; it stays Pending until confirmed | _pending_ | _pending_ |
| Disabling Email Routing (`DELETE /zones/{id}/email/routing/dns`) removes its MX, SPF and DKIM records | Yes | _pending_ | _pending_ |
| End-to-end: add a Domain, set it up, Receiving Active, Sending Pending or Active, add an Address, remove the Domain | — | _pending_ | _pending_ |

## Known limitations

- Removal does not revert setup's DNS edits (Resend records, SPF merge, deleted foreign MX), and cannot restore a catch-all Mail Router replaced.
- One Resend region per Instance. No custom return path other than `send`.
- No background status refresh; statuses are read when a Domain is opened or checked.
- Resending Cloudflare's destination verification email is done in Cloudflare, not in Mail Router.
