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
};
