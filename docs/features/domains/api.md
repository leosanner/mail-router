# Domains: API

All routes are under `/api` and behind the [access gate](../access/README.md). Types live in `shared/api-types.ts`.

## Endpoints

| Method and path | Body | Success |
|---|---|---|
| `GET /zones` | — | `{ zones: [{ id, name, added }] }`: every zone the token sees in `CLOUDFLARE_ACCOUNT_ID`, `added` when already a Domain |
| `POST /domains` | `{ zoneId, sending }` | `201` Domain summary. Records the Domain only; no provider changes |
| `GET /domains` | — | `{ domains: [DomainSummary] }` with live statuses |
| `GET /domains/:id` | — | `DomainDetail` with live statuses and what Mail Router created |
| `PATCH /domains/:id` | `{ rejectUnmatched }` | `DomainDetail` |
| `GET /domains/:id/setup-plan` | — | `SetupPlan` (read-only) |
| `POST /domains/:id/setup` | `{ confirm: [changeId] }` | `DomainDetail` after applying |
| `POST /domains/:id/sending` | `{ confirm?: [changeId] }` | `DomainDetail` after retrying Sending |
| `POST /domains/:id/check` | — | `DomainDetail`, after triggering Resend's verification |
| `GET /domains/:id/removal-preview` | — | `RemovalPreview` |
| `DELETE /domains/:id` | `{ confirm: "<domain name>" }` | `204` |
| `GET /domains/:id/addresses` | — | `{ addresses: [Address] }` |
| `POST /domains/:id/addresses` | `{ localPart, displayName? }` | `201 Address` |
| `PATCH /addresses/:id` | `{ displayName?, signature?, destinationIds? }` | `Address` |
| `DELETE /addresses/:id` | — | `204` |
| `GET /forwarding-destinations` | — | `{ destinations: [{ id, email, status }] }`, status `pending` or `verified` from Cloudflare |
| `POST /forwarding-destinations` | `{ email }` | `201` destination (created or reused in Cloudflare) |
| `DELETE /forwarding-destinations/:id` | — | `204`; stays in Cloudflare |

## Shapes

```json
{
  "id": "0b6c1f7e-8a43-4c1e-9f55-2d7a1c3e9b20",
  "name": "example.com",
  "zoneId": "023e105f4ecef8ad9ca31a8372d0c353",
  "sendingRequested": true,
  "rejectUnmatched": false,
  "sending": {
    "status": "pending",
    "error": null,
    "records": [
      { "name": "send", "type": "MX", "status": "pending" },
      { "name": "send", "type": "TXT", "status": "pending" },
      { "name": "resend._domainkey", "type": "TXT", "status": "verified" }
    ]
  },
  "receiving": { "status": "active" },
  "created": {
    "emailRouting": true,
    "catchAll": true,
    "catchAllReplaced": false,
    "dmarcRecordId": "rec-5f1d"
  }
}
```

The `created` block is only in `DomainDetail`.

An Address:

```json
{
  "id": "a1f3c2d4-6b7e-4f80-9a1b-2c3d4e5f6a7b",
  "domainId": "0b6c1f7e-8a43-4c1e-9f55-2d7a1c3e9b20",
  "localPart": "contact",
  "displayName": "Example Support",
  "signature": "**Example** · example.com",
  "canSend": false,
  "destinationIds": []
}
```

A removal preview, for a Domain where Email Routing was already on and the Resend domain was reused:

```json
{
  "changes": [
    { "kind": "email_routing", "action": "leave" },
    { "kind": "catch_all", "action": "disable" },
    { "kind": "resend", "action": "leave" },
    { "kind": "dmarc", "action": "delete" }
  ],
  "catchAllReplaced": true,
  "addresses": [{ "localPart": "contact" }],
  "messageCount": 42
}
```

## Errors

Bodies are `{ "error": "<code>", ... }`.

| Code | Status | When |
|---|---|---|
| `instance_misconfigured` | 503 | A provider setting is missing or invalid; `settings` names them (for example `["CLOUDFLARE_ACCOUNT_ID"]`). Resend settings are required only when Sending is requested |
| `invalid_request` | 400 | Malformed body, an invalid destination email, or an attempt to change `localPart` |
| `not_found` | 404 | Unknown Domain, Address or destination (including an unknown id in `destinationIds`) |
| `not_a_zone` | 400 | `zoneId` is not a zone the token can see |
| `domain_exists` | 409 | The zone is already a Domain |
| `confirmation_required` | 409 | Setup: `changes` lists the unconfirmed ones. Removal: the typed name does not match |
| `invalid_local_part` | 400 | Not a valid dot-atom local part of 1–64 characters |
| `address_exists` | 409 | That local part already exists on the Domain (case-insensitive) |
| `destination_not_verified` | 409 | An Address was given a destination Cloudflare has not verified |
| `provider_error` | 502 | A Cloudflare or Resend call failed: `{ provider, step, message }`, the message being the provider's own |

`provider_error` steps include `list_zones`, `read_zone`, `update_dns`, `enable_email_routing`, `set_catch_all`, `set_up_sending`, `write_resend_records`, `remove_domain`, `read_destinations` and `create_destination`.
