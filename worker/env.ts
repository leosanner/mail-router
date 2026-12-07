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
  /** Resend API key (secret), full access, used when a Domain sets up Sending. */
  RESEND_API_KEY?: string;
  /** Resend region for Domains this Instance creates. Defaults to us-east-1. */
  RESEND_REGION?: string;
  /**
   * Script name of this Worker, used as the Email Routing catch-all action.
   * Defaults to the name in wrangler.jsonc (`mail-router`) when unset.
   */
  EMAIL_WORKER_NAME?: string;
  /** R2 bucket (wrangler.jsonc binding) holding raw emails, HTML bodies and Attachments. */
  MAIL_BUCKET: R2Bucket;
};
