# App shell: technical details

## Modules

| Module | Responsibility |
|---|---|
| `src/App.tsx` | Routes: `/sign-in`, `/access-not-granted`, `/` (shell); each Owner state redirects to its route. |
| `src/screens/` | `SignIn`, `AccessNotGranted`, `Shell` (header, navigation, account menu; the index route is the inbox from [Receiving](../receiving/technical.md)), `StatusScreen` (loading and errors). |
| `src/i18n/en.ts`, `src/i18n/pt-BR.ts` | The catalogues. English is the source; pt-BR is typed against its keys. |
| `src/i18n/I18nProvider.tsx` | Current language, `t(key)`, and choosing a language (device storage plus Owner preferences). |
| `src/i18n/LanguageToggle.tsx` | The toggle shown in the account menu and on signed-out screens. |
| `shared/language.ts` | Supported languages and `resolveLanguage`, shared by the app and the Worker's validation. |
| `worker/db/schema.ts`, `worker/db/preferences.ts` | The preferences table and its reads and upserts. |
| `worker/db/client.ts` | Drizzle over the Neon HTTP driver (`@neondatabase/serverless`). |

## Data model

```mermaid
erDiagram
  OWNER_PREFERENCES {
    text user_id PK "Neon Auth user id (the Owner id)"
    text language "en or pt-BR (check constraint)"
    timestamptz created_at
    timestamptz updated_at
  }
```

Migration `drizzle/0000_owner_preferences.sql` creates it; migrations are generated with `npm run db:generate` and applied with `npm run db:migrate` (drizzle-kit). An Owner without a row has no stored language (`"language": null`).

## Endpoints

| Route | Body | Answer |
|---|---|---|
| `GET /api/me` | — | `{ id, email, preferences: { language: "en" \| "pt-BR" \| null } }` |
| `PATCH /api/me/preferences` | `{ "language": "en" \| "pt-BR" }` | `200 { language }`; `400 invalid_request` |

Both need a database: without `DATABASE_URL` they answer `503 instance_misconfigured` and log it.

## Saving a choice

```mermaid
sequenceDiagram
  participant Owner
  participant App
  participant Worker
  participant Neon
  Owner->>App: picks Português in the toggle
  App->>App: apply now, store on device
  App->>Worker: PATCH /api/me/preferences {language: "pt-BR"}
  Worker->>Neon: upsert owner_preferences
  Worker-->>App: 200 {language: "pt-BR"}
```

On another device, `GET /api/me` returns the stored language, which wins over the device's remembered choice and is copied into it.

## Tests

- `test/language.test.ts`: `resolveLanguage` as a pure function.
- `test/catalogues.test.ts`: both catalogues have the same keys and no empty strings.
- `test/preferences.test.ts`: the endpoints over HTTP against Postgres 17 in Docker behind the local Neon HTTP proxy ([ADR-0006](../../adr/0006-tests-use-docker-postgres-behind-neon-http-proxy.md)). The only test-specific change to the driver is its fetch endpoint (`test/support/setup.ts`); the global setup applies migrations with drizzle-kit. Each test uses a fresh Owner id instead of resetting the database.

Locally: `npm run db:test:up`, then `npm test`. CI runs the same two containers as service containers.

## Known limitations

- No browser end-to-end tests; screens are checked manually with the guide's checklist.
- The navigation links to the inbox, Domains and Forwarding destinations; writing arrives in Spec 4.
