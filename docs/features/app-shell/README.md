---
feature: app-shell
status: active
created: 2026-12-05
updated: 2026-12-07
spec: "#17"
milestone: "Receiving"
---

# App shell

The frame every screen of Mail Router lives in, in English or Portuguese (pt-BR). Signed in and allowed, the Owner sees a header with navigation (Inbox, Domains, Forwarding) and an account menu with a language toggle and sign-out. The home page is the [inbox](../receiving/README.md). The sign-in and "access not granted" screens are translated too and carry the same toggle.

## How it works

```mermaid
flowchart TD
  A[Screen opens] --> B{Owner signed in and allowed, with a stored language?}
  B -- yes --> C[Use the stored language]
  B -- no --> D{Language chosen earlier on this device?}
  D -- yes --> E[Use the remembered language]
  D -- no --> F{Browser's first language is pt or pt-*?}
  F -- yes --> G[Português - pt-BR]
  F -- no --> H[English]
```

Choosing a language in the toggle applies it at once, remembers it on this device, and, once the Owner is let in, saves it to their preferences so every other device follows. A language chosen on the sign-in screen becomes the Owner's preference after sign-in if they have none yet.

## Example

| Stored preference | Remembered on device | Browser languages | Shown in |
|---|---|---|---|
| `pt-BR` | `en` | `en-US` | pt-BR |
| none | `pt-BR` | `en-US` | pt-BR |
| none | none | `pt`, `en` | pt-BR |
| none | none | `en-US`, `pt-BR` | English (only the first language counts) |
| none | none | `fr-FR` | English |

Saving the choice:

```http
PATCH /api/me/preferences
Content-Type: application/json

{ "language": "pt-BR" }
```

```json
{ "language": "pt-BR" }
```

## Rules and limits

- Two languages: `en` (default) and `pt-BR`. Every UI string comes from their catalogues, which must have the same keys.
- `PATCH /api/me/preferences` accepts only a supported `language`; anything else is `400 {"error":"invalid_request"}`. Both preference endpoints sit behind the [access gate](../access/README.md).
- If saving fails, the language still applies on this device and the toggle says so.

## More

- [Technical details](./technical.md)
- [Changelog](./CHANGELOG.md)
- Related: [Access](../access/README.md), [ADR-0006](../../adr/0006-tests-use-docker-postgres-behind-neon-http-proxy.md); glossary term **Owner**
