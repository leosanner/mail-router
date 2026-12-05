/**
 * The Instance's configuration, set in Cloudflare (vars and secrets) or in
 * `.dev.vars` locally. Every value is optional here because nothing guarantees
 * an Instance was configured: the Worker must fail closed when one is missing.
 */
export type Bindings = {
  /** Neon Auth URL; its JWKS at `<url>/.well-known/jwks.json` verifies tokens. */
  NEON_AUTH_BASE_URL?: string;
  /** The Allowlist: comma-separated email addresses. */
  ALLOWED_EMAILS?: string;
  /** Neon Postgres connection string (secret). */
  DATABASE_URL?: string;
  /** Cloudflare API token (secret): zones, DNS and Email Routing for this account. */
  CLOUDFLARE_API_TOKEN?: string;
  /** Cloudflare account id the token's zones belong to. */
  CLOUDFLARE_ACCOUNT_ID?: string;
  /**
   * Script name of this Worker, used as the Email Routing catch-all action.
   * Defaults to the name in wrangler.jsonc (`mail-router`) when unset.
   */
  EMAIL_WORKER_NAME?: string;
};
