# Receiving: technical notes

## Modules

| Module | Responsibility |
|---|---|
| `worker/index.ts` | The `email()` export, which hands each recipient's copy to `receive`, and mounts the messages API under `/api`. |
| `worker/inbound/receive.ts` | Recipient resolution, the save, forwarding and the ADR-0008 throw/accept decision. Classifies forward failures. |
| `worker/inbound/parse.ts` | Parses the raw email once with `postal-mime`: header mailboxes, subject, dates, threading headers, plain text (derived from the HTML when there is none), snippet, Attachments. Unparseable mail is kept as the raw email only. |
| `worker/inbound/authentication-results.ts` | SPF, DKIM and DMARC from the first `Authentication-Results` header, trusted only from `mx.cloudflare.net`. |
| `worker/inbound/store.ts` | Writes the R2 objects, then the Message row. Reports `stored` or `duplicate`, and removes a duplicate's files. Owns the R2 key layout. |
| `worker/inbound/bucket.ts` | Deletes everything under an R2 prefix, 1000 keys per call. |
| `worker/db/messages.ts` | Insert with conflict detection, list with filters, search and cursor, detail, attachments, forwards, bulk state changes, unread counts, Message count per Domain. |
| `worker/api/messages.ts` | The `/api/messages` and `/api/inbox-navigation` routes; presents rows and serves HTML, inline parts and downloads. |
| `worker/messages/sanitize-html.ts` | HTMLRewriter sanitiser for HTML bodies and their CSS. |
| `worker/setup/removal.ts` | Domain removal also deletes the Domain's R2 prefix, before and after deleting its rows. |
| `src/screens/MailLayout.tsx` | Navigation per Domain and Address with unread counts; `useInboxNavigation().refresh()` after state changes. |
| `src/screens/Inbox.tsx` | List, URL-driven filters and search, pagination, bulk selection and actions, empty and "nothing matches" states. |
| `src/screens/MessageView.tsx`, `HtmlBody.tsx` | Headers, DMARC warning, forward notices, read/Archive actions, sandboxed HTML frame with "Load images", Attachments. |

## Inbound sequence

```mermaid
sequenceDiagram
  participant CF as Cloudflare Email Routing
  participant W as email() / receive
  participant DB as Postgres
  participant R2
  CF->>W: message (one envelope recipient)
  W->>W: read message.raw once
  W->>DB: Domain by name, Address by local part
  alt not a Domain, or Unmatched on a rejecting Domain
    W-->>CF: setReject (permanent)
  else
    W->>W: parse (postal-mime)
    W->>R2: put raw.eml, body.html, attachments/*
    W->>DB: insert message ON CONFLICT DO NOTHING, then attachments
    alt duplicate
      W->>R2: delete the files just written (errors only logged)
    else stored, or save failed, for an Address
      W->>DB: Forwarding destination emails
      loop each destination
        W->>CF: forward(destination)
      end
      W->>DB: message_forwards (only when stored)
    end
    W-->>CF: return, or throw when nothing was saved or forwarded
  end
```

The handler never calls `setReject` for an error. Missing `DATABASE_URL`, an unreachable database during lookup, or a failed save with nothing forwarded all throw, which Cloudflare turns into a temporary failure. When the save succeeds but the destinations cannot be read, the Message is kept and nothing is forwarded or recorded (see Known limitations).

## Storage

R2 keys, all under the Domain so removal can delete by prefix:

```
domains/<domainId>/messages/<messageId>/raw.eml
domains/<domainId>/messages/<messageId>/body.html
domains/<domainId>/messages/<messageId>/attachments/<attachmentId>
```

The raw HTML is stored as received and sanitised each time it is served, so sanitiser fixes apply to old mail. Files left behind by a failed insert stay until their Domain is removed.

```mermaid
erDiagram
  DOMAINS ||--o{ MESSAGES : "holds (cascade delete)"
  ADDRESSES |o--o{ MESSAGES : "receives (set null on delete)"
  MESSAGES ||--o{ MESSAGE_ATTACHMENTS : has
  MESSAGES ||--o{ MESSAGE_FORWARDS : "forward outcomes"
```

`messages` keeps:
- the recipient as received (lower-cased) and its local part, and the `unmatched` flag;
- the `Message-ID`, `In-Reply-To` and `References` headers, for Conversations later;
- sender name and address, To, Cc and Reply-To as JSON lists of `{ address, name }`;
- the subject, the sent date (from the header) and the received time;
- the plain-text body, a snippet of at most 160 characters, and the `has_html` and `has_attachments` flags (`has_attachments` counts only non-inline parts);
- the raw size, the R2 keys, the `read` and `archived` flags;
- `spf`, `dkim` and `dmarc`, which are null when unavailable;
- a generated `search` tsvector.

Constraints and indexes:
- unique `(address_id, message_id_header)`;
- a partial unique index on `(domain_id, recipient_local_part, message_id_header) WHERE unmatched`;
- `(received_at DESC, id DESC)` for the list, and GIN on `search`.

Postgres treats null `Message-ID`s as distinct, so mail without one never conflicts.

`message_forwards.destination` is text, not a foreign key, so history survives removing the Forwarding destination.

## Listing, search and counts

- Order is `received_at DESC, id DESC`. The cursor is base64url of `<receivedAt ISO>|<id>`, compared as a row value. `received_at` is set from the Worker's clock (millisecond precision), so cursors are exact.
- Search uses the `simple` configuration, with no stemming, because mail arrives in several languages. The tsvector weights sender name and address (A, with the address also split at `@` and `.`), subject (B) and plain text (C). The query takes up to 10 words of letters and digits, each as a prefix (`invo:*`), joined with AND.
- Unread counts are two grouped queries: unread, non-Archived, matched Messages per Address, and Unmatched messages per Domain.

## HTML sanitising

`sanitizeHtml` runs Cloudflare's HTMLRewriter over the stored body:

- **Removed with their content**: `script`, `iframe`, `frame`, `frameset`, `object`, `embed`, `applet`, `link`, `meta`, `base`, form controls, `svg`, `math`, `template`, `audio`, `video`, `source`, `track`, `noscript`, `noframes`, `noembed`, `xmp`, `plaintext` and `listing`.
- **Unwrapped**: `form` and `fieldset`, keeping their content.
- **Attributes**: every `on*` attribute, `srcdoc`, `formaction` and `ping` is removed. Links keep only `http(s)`, `mailto`, `tel` and `#` targets, and open in a new tab with `noopener noreferrer`. Other URL attributes are dropped.
- **Images**: `src`, `background` and `poster` keep `cid:` (rewritten to the inline-part path), raster `data:` images, and remote URLs only with `images=1`.
- **CSS**, in `style` attributes and `<style>` elements, is unescaped first so escapes cannot hide anything. Then comments, `@import`, `expression(`, `behavior` and `-moz-binding` are removed, `image-set()` is dropped, and every `url()` goes through the same rule as images.

The app then:
- fetches inline parts with the Owner's token and inlines them as data URLs, because the frame cannot send the token;
- wraps the body in a document with a CSP (`default-src 'none'`, images only from `data:` unless images are loaded) and `<base target="_blank">`;
- renders it in an `iframe` with `sandbox="allow-popups allow-popups-to-escape-sandbox"`, so no scripts run and there is no same-origin access.

File responses carry `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and `Cache-Control: private, no-store`.

## Domain removal

`applyRemoval` first undoes the provider changes. It then deletes the Domain's R2 prefix and the Domain row (which cascades to Addresses, Messages, attachments and forward records), then deletes the prefix again for mail stored while removal ran. A failure before the row delete leaves the Domain in place, so removal can be run again.

## Tests

The tests go through the two seams from the spec, with a real Docker Postgres ([ADR-0006](../../adr/0006-tests-use-docker-postgres-behind-neon-http-proxy.md)) and Miniflare's local R2 bucket:

- **`email()`**: `test/support/inbound.ts` builds a `ForwardableEmailMessage` from `.eml` fixtures (`test/fixtures/`) or `test/support/emails.ts`. It records `setReject`, every `forward()` call and whether the handler threw. Failures are injected three ways:
  - a failing or delete-less R2 bucket;
  - forward errors per destination;
  - SQL that fails on a pattern (`test/support/fake-database.ts`, through the test fetch stub).
- **`/api`**: called through `exports.default.fetch` with a signed token.

Test files: `inbound`, `forwarding`, `unmatched`, `authentication-results`, `html-and-attachments` (including a ~23 MiB email), `messages`, `message-state`, `inbox-filters` and `removal-messages`.

## Known limitations

- When a Message is saved but its Forwarding destinations cannot be read, nothing is forwarded and nothing is recorded on the Message.
- `skipped_unverified` depends on Cloudflare's refusal wording mentioning verification. A different wording is recorded as `failed`, still with Cloudflare's reason.
- After its Address is removed, a Message's `address_id` is null and it no longer takes part in deduplication.
- `srcset` is always dropped, and `image-set()` is dropped even with images loaded.
- The HTML frame has a fixed height (resizable); it cannot size itself to the content without same-origin access.
- Parsing holds the whole email in memory and costs about 6 ms of CPU per MiB (measured with `postal-mime` on Node's V8: 1.4 MiB ≈ 10 ms, 6.8 MiB ≈ 40 ms, 23.3 MiB ≈ 135 ms).
