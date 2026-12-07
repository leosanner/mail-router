# Receiving: API

Every endpoint is under `/api`, behind the [access gate](../access/README.md). Types are in `shared/api-types.ts`.

| Endpoint | Body / query | Response |
|---|---|---|
| `GET /messages` | `view=unmatched`, `domain`, `address`, `unread=1`, `archived=1`, `q`, `cursor`, `limit` (1–100, default 50) | `MessageListResponse` |
| `GET /messages/:id` | — | `MessageDetail`; marks the Message read |
| `PATCH /messages` | `{ ids: string[] (1–500), read?: boolean, archived?: boolean }` (at least one flag) | `{ updated: number }` |
| `GET /messages/:id/html` | `images=1` to keep remote resources | `{ html }`, sanitised; 404 when the Message has no HTML |
| `GET /messages/:id/attachments/:attachmentId` | — | the file, `Content-Disposition: attachment` |
| `GET /messages/:id/attachments/:attachmentId/inline` | — | the file, `Content-Disposition: inline` (for the HTML frame) |
| `GET /inbox-navigation` | — | `InboxNavigation` |
| `GET /domains/:id/removal-preview` | — | `RemovalPreview`, now with `messageCount` |

Default list: the inbox, meaning not Unmatched and not Archived. `archived=1` shows only Archived Messages. Every filter combines with the others, with search and with the cursor.

## Examples

`GET /api/messages?address=a1f3c2d4-…&q=invoice&limit=1`:

```json
{
  "messages": [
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
      "hasAttachments": true,
      "read": false,
      "archived": false
    }
  ],
  "nextCursor": "MjAyNi0xMi0wN1QxMDowMDowMi40MThafDZmMWMyYjll…"
}
```

`GET /api/messages/:id` adds the full headers, the body and the outcomes:

```json
{
  "to": [{ "address": "contact@example.com", "name": "Contact" }],
  "cc": [],
  "replyTo": [{ "address": "replies@example.org", "name": "Replies" }],
  "messageId": "<plain-1@example.org>",
  "inReplyTo": "<earlier-1@example.com>",
  "references": "<root-1@example.com> <earlier-1@example.com>",
  "text": "Hello,\n\nPlease find the quarterly invoice details below.\nThanks, Alice",
  "hasHtml": false,
  "authentication": { "spf": "pass", "dkim": "pass", "dmarc": "pass" },
  "attachments": [
    { "id": "c0ffee00-1111-4222-8333-444455556666", "filename": "report.pdf", "contentType": "application/pdf", "size": 39, "inline": false }
  ],
  "forwards": [
    { "destination": "me@example.net", "outcome": "forwarded", "reason": null },
    { "destination": "team@example.net", "outcome": "failed", "reason": "mailbox unavailable" }
  ]
}
```

(It also includes every `MessageSummary` field, with `read: true`.)

`GET /api/inbox-navigation`:

```json
{
  "domains": [
    {
      "id": "0b6c1f7e-8a43-4c1e-9f55-2d7a1c3e9b20",
      "name": "example.com",
      "unmatchedUnread": 2,
      "addresses": [
        { "id": "a1f3c2d4-6b7e-4f80-9a1b-2c3d4e5f6a7b", "localPart": "contact", "displayName": "", "unread": 1 }
      ]
    }
  ]
}
```

## Errors

| Code | Status | When |
|---|---|---|
| `invalid_request` | 400 | A cursor the API did not issue; a `PATCH /messages` body without ids, with more than 500 ids, non-string ids or non-boolean flags, or without any flag |
| `not_found` | 404 | Unknown Message; an HTML request for a Message without HTML; an Attachment that is not the Message's |
| `unauthorized` | 401 | No valid sign-in, files included |
