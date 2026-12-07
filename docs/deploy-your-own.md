# Deploy your own

Mail Router is self-hosted: every Owner runs their own **Instance** on their own Cloudflare, Neon and (later) Resend accounts ([ADR-0005](./adr/0005-self-hosted-single-owner-instances.md)). This guide takes you from nothing to a running Instance at a custom domain, with Google sign-in and an Allowlist.

Throughout, `routing.example.com` stands for your Instance's domain and `owner@example.com` for your Google account. Replace them with your own values in your accounts, never in the repository.

## What you need

| Account | Used for | Needed from |
| --- | --- | --- |
| GitHub | Your fork of this repository | Now |
| Cloudflare | The Worker, its custom domain, and the DNS zone of that domain | Now |
| Neon | Postgres and Neon Auth (sign-in) | Now |
| Google Cloud | The OAuth client for "Sign in with Google" | Now |
| Resend | Sending mail from your Domains | When you set up Sending |
| Cloudflare zones for your mail Domains | Receiving mail through Email Routing | When you add a Domain |

You also need Node.js 24 or later and `npm` locally, to apply database migrations.

## 1. Fork the repository

Fork this repository to your GitHub account. Cloudflare will build and deploy from your fork.

## 2. Create the Neon project

1. In the [Neon console](https://console.neon.tech), create a project in **AWS São Paulo (`sa-east-1`)**. Neon Auth runs only on AWS regions.
   - Postgres version: **17**. The tests' Docker database (`docker-compose.yml`, CI) uses the same major version; if you pick another one, change both.
2. Open **Auth** in the project and enable **Neon Auth**. Copy the **Auth URL** (it looks like `https://ep-xxx.neonauth.sa-east-1.aws.neon.tech/neondb/auth`). This is your `NEON_AUTH_BASE_URL` and `VITE_NEON_AUTH_URL`.
3. Copy the connection string of the **production** branch (**Connect** → the pooled connection string). This is the production `DATABASE_URL`.
4. Create a branch named **`dev`** from production. Its connection string is for local development only.

## 3. Create the Google OAuth client

Neon's shared Google credentials are for development only; an Instance uses its own client.

1. In [Google Cloud console](https://console.cloud.google.com) → **APIs & Services**, configure the **OAuth consent screen** (External, app name "Mail Router", your email as support contact). While the app is in *Testing*, add `owner@example.com` and anyone else on your Allowlist as test users, or publish the app.
2. **Credentials** → **Create credentials** → **OAuth client ID** → **Web application**.
3. Under **Authorized redirect URIs**, add the Google callback URL that Neon Auth shows when you configure the Google provider (step 4). It is your Auth URL followed by `/callback/google`.
4. Save, and copy the **Client ID** and **Client secret**.

## 4. Configure Neon Auth

In your Neon project → **Auth**:

1. **Providers** → **Google**: switch from the shared development credentials to your own, and paste the Client ID and Client secret.
2. Leave the other sign-in methods disabled. Mail Router offers Google only.
3. **Trusted domains** (also called allowed origins): add
   - `https://routing.example.com` (your Instance), and
   - `http://localhost:5173` (local development).

Anyone with a Google account can create an identity in Neon Auth. That is expected: Mail Router itself decides access through the Allowlist ([ADR-0003](./adr/0003-google-sign-in-with-allowlist.md)).

## 5. Apply the database migrations

From your clone of the fork:

```sh
npm ci
DATABASE_URL='<production connection string>' npm run db:migrate
```

`npm run db:migrate` runs `drizzle-kit migrate` with the migrations in `drizzle/`. You can instead put `DATABASE_URL` in an untracked `.env` (see `.env.example`).

Whenever a pull request adds a migration, apply it to production **before** merging it; deploys do not run migrations.

## 6. Create the R2 bucket

Inbound mail is stored in an R2 bucket of your own: the raw email, the HTML body and every Attachment. `wrangler.jsonc` binds a bucket named **`mail-router-mail`** to the Worker as `MAIL_BUCKET`, and a deploy fails if that bucket does not exist, so create it first:

```sh
npx wrangler r2 bucket create mail-router-mail
```

Or in the Cloudflare dashboard → **R2** → **Create bucket**, named `mail-router-mail`, with the default location and storage class. Keep it private: Mail Router serves the files itself, only to the signed-in Owner. Enable R2 on the account first if the dashboard asks you to.

**Existing Instances**: create the bucket before you deploy the release that adds Receiving (Spec 3).

## 7. Create the Worker with Workers Builds

1. In the [Cloudflare dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Import a repository**, connect GitHub and pick your fork.
2. Settings:
   - **Project name**: `mail-router` (it must match `name` in `wrangler.jsonc`).
   - **Production branch**: `main`.
   - **Build command**: `npm run build`.
   - **Deploy command**: `npx wrangler deploy`.
3. **Build variables**: add `VITE_NEON_AUTH_URL` = your Auth URL. The app is built with it, so it must be set at build time.
4. Deploy. The first build creates the Worker. From now on every push to `main` (every merged pull request) deploys to production.

## 8. Configure the Worker

In the Worker → **Settings** → **Variables and Secrets**, add:

| Name | Type | Value |
| --- | --- | --- |
| `NEON_AUTH_BASE_URL` | Text | Your Auth URL |
| `ALLOWED_EMAILS` | Text | `owner@example.com` (comma-separated for more than one) |
| `DATABASE_URL` | Secret | The production connection string |

You can also set the secret from your machine with `npx wrangler secret put DATABASE_URL`.

Domain setup needs more settings (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `RESEND_API_KEY`, optional `RESEND_REGION`). They are in the configuration reference below. Add them before you add a Domain.

The committed `wrangler.jsonc` declares no variables and sets `keep_vars: true`, so deploys never overwrite or remove what you set here. If `NEON_AUTH_BASE_URL` is missing or `ALLOWED_EMAILS` is empty, the Instance refuses every request and logs `Instance misconfigured` instead of letting anyone in.

## 9. Add the custom domain

The domain's DNS zone must be on Cloudflare.

1. Worker → **Settings** → **Domains & Routes** → **Add** → **Custom domain**.
2. Enter `routing.example.com`. Cloudflare creates the DNS record and certificate.

The domain lives in your Cloudflare configuration, not in `wrangler.jsonc`. Make sure it matches the trusted domain you added to Neon Auth in step 4.

## 10. Verify the Instance

Open `https://routing.example.com` and check each item:

- [ ] The sign-in screen appears and offers only **Sign in with Google**.
- [ ] Signing in with `owner@example.com` lands in the app shell, showing your email in the account menu.
- [ ] Reloading the page keeps you signed in.
- [ ] **Sign out** in the account menu returns to the sign-in screen.
- [ ] Signing in with a Google account **not** on the Allowlist shows **Access not granted**, and its **Sign out** button works.
- [ ] Changing the language in the account menu to Português (Brasil) translates the app; signing in on another browser or device shows Portuguese too.
- [ ] `https://routing.example.com/api/me` opened directly (without signing in) answers `401`.

## Local development

1. Copy `.dev.vars.example` to `.dev.vars` and `.env.example` to `.env` (both untracked), and fill them with your Auth URL, your Allowlist and the connection string of the Neon **`dev`** branch.
2. Apply the migrations to the `dev` branch: `npm run db:migrate` (reads `DATABASE_URL` from `.env`).
3. `npm run dev` serves the app and `/api` together at `http://localhost:5173`. The R2 bucket is simulated locally, so there is nothing to create.

Tests never touch Neon. They run against Postgres in Docker behind a local Neon HTTP proxy ([ADR-0006](./adr/0006-tests-use-docker-postgres-behind-neon-http-proxy.md)):

```sh
npm run db:test:up   # docker compose up -d --wait
npm test
```

## Configuration reference

| Name | Kind | Where it is set | Purpose |
| --- | --- | --- | --- |
| `NEON_AUTH_BASE_URL` | Worker variable | Cloudflare (Worker → Variables and Secrets); `.dev.vars` locally | Neon Auth URL. The Worker verifies sign-in tokens against `<url>/.well-known/jwks.json`. |
| `ALLOWED_EMAILS` | Worker variable | Cloudflare; `.dev.vars` locally | The Allowlist: comma-separated emails allowed in, compared case-insensitively. |
| `DATABASE_URL` | Worker secret | Cloudflare (secret); `.dev.vars` locally (Neon `dev` branch) | Neon Postgres connection string. |
| `VITE_NEON_AUTH_URL` | Build variable | Cloudflare (Workers Builds → Build variables); `.env` locally | Neon Auth URL the browser app signs in against. Same value as `NEON_AUTH_BASE_URL`. |
| `MAIL_BUCKET` | R2 binding | `wrangler.jsonc` (bucket `mail-router-mail`, step 6) | Where inbound raw emails, HTML bodies and Attachments are stored. |
| `DATABASE_URL` (tooling) | Shell / `.env` | Your machine only | Database `npm run db:migrate` applies migrations to. |
| `CLOUDFLARE_API_TOKEN` | Worker secret | Cloudflare; `.dev.vars` locally | Token Mail Router uses to read zones and change DNS, Email Routing and destination addresses. |
| `CLOUDFLARE_ACCOUNT_ID` | Worker variable | Cloudflare; `.dev.vars` locally | The account that owns your mail zones. It is on the account overview in the Cloudflare dashboard. |
| `RESEND_API_KEY` | Worker secret | Cloudflare; `.dev.vars` locally | Resend key Mail Router uses to create Domains and check Sending. Create it with **full access**. |
| `RESEND_REGION` | Worker variable | Cloudflare; `.dev.vars` locally | Optional. Region for a new Resend domain: `us-east-1` (the default), `eu-west-1`, `sa-east-1` or `ap-northeast-1`. A Domain that already exists in Resend keeps its own region. |

### Cloudflare token permissions

Create the token in the Cloudflare dashboard → **My Profile** → **API Tokens**, restricted to your account. It needs:

- Zone Read
- DNS Write
- Zone Settings Write
- Email Routing Rules Write
- Email Routing Addresses Write

### Receiving mail

Once a Domain's setup has run, its catch-all sends every inbound email to this Worker. Mail for an Address is stored and copied to the Address's Forwarding destinations; mail for any other local part is kept as an Unmatched message, unless the Domain is set to reject them. Mail for a zone that is not a Domain is refused.

The Worker stores mail in the `mail-router-mail` R2 bucket (step 6). Removing a Domain deletes its Messages and their files from the bucket too.

### Large mail needs Workers Paid

Every inbound email is parsed in full (headers, bodies and every Attachment) before it is stored. Measured with the parser Mail Router uses, that costs about **6 ms of CPU per MiB** of email (about 10 ms for 1.4 MiB, 40 ms for 7 MiB, 135 ms for 23 MiB, the largest size Cloudflare accepts being 25 MiB), before storing and forwarding.

The **Workers Free** plan allows **10 ms of CPU** per invocation. On Free, plain-text mail and small HTML mail fit, but an email with Attachments of more than about 1 MiB will exceed the limit: the invocation is cut off, the sending server gets a temporary failure and retries, and the mail eventually bounces without reaching Mail Router or your Forwarding destinations. If you receive Attachments, or a lot of mail, use **Workers Paid**, whose CPU limit (30 s by default) covers the largest emails.
