import { createMiddleware } from "hono/factory";
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import type { Bindings } from "./env";

/** The signed-in, allowlisted person behind a request. */
export type Owner = { id: string; email: string };

export type GateEnv = { Bindings: Bindings; Variables: { owner: Owner } };

/** One remote key set per Neon Auth URL, kept (with its cached keys) for the life of the isolate. */
const keySets = new Map<string, JWTVerifyGetKey>();

function keySetFor(neonAuthBaseUrl: string): JWTVerifyGetKey {
  const url = new URL(`${neonAuthBaseUrl.replace(/\/+$/, "")}/.well-known/jwks.json`);
  let keySet = keySets.get(url.href);
  if (!keySet) {
    keySet = createRemoteJWKSet(url);
    keySets.set(url.href, keySet);
  }
  return keySet;
}

function parseAllowlist(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

async function verify(token: string, neonAuthBaseUrl: string): Promise<JWTPayload | null> {
  try {
    const { payload } = await jwtVerify(token, keySetFor(neonAuthBaseUrl));
    return payload;
  } catch {
    return null;
  }
}

/**
 * Guards every /api route behind it (ADR-0003). A request proceeds only with a
 * Neon Auth JWT, verified against the Instance's JWKS, whose verified email is
 * on the Allowlist. Neon Auth signs the Better Auth session user as the JWT
 * payload, so `sub` is the user id and `email`/`emailVerified` are claims.
 *
 * - Instance not configured (no Neon Auth URL or empty Allowlist) → 503, logged.
 * - No token, or a token that fails verification → 401 `unauthorized`.
 * - Valid token whose email is unverified or not allowlisted → 403 `not_allowlisted`.
 */
export const accessGate = createMiddleware<GateEnv>(async (c, next) => {
  const neonAuthBaseUrl = c.env.NEON_AUTH_BASE_URL?.trim();
  const allowlist = parseAllowlist(c.env.ALLOWED_EMAILS);
  if (!neonAuthBaseUrl || allowlist.size === 0) {
    console.error(
      "Instance misconfigured: NEON_AUTH_BASE_URL and ALLOWED_EMAILS must both be set; denying every /api request.",
    );
    return c.json({ error: "instance_misconfigured" }, 503);
  }

  const token = c.req.header("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const claims = token ? await verify(token, neonAuthBaseUrl) : null;
  if (!claims || typeof claims.sub !== "string" || typeof claims.email !== "string") {
    return c.json({ error: "unauthorized" }, 401);
  }

  const email = claims.email.trim().toLowerCase();
  if (claims.emailVerified !== true || !allowlist.has(email)) {
    return c.json({ error: "not_allowlisted" }, 403);
  }

  c.set("owner", { id: claims.sub, email });
  await next();
});
