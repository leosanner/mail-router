import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";
import { vi } from "vitest";
import { handleCloudflare } from "./fake-cloudflare";
import { handleResend } from "./fake-resend";
import { TEST_NEON_PROXY_SQL_URL } from "./database";
import { injectedFailure } from "./fake-database";
import { NEON_AUTH_BASE_URL } from "./neon-auth-config";

export const JWKS_URL = `${NEON_AUTH_BASE_URL}/.well-known/jwks.json`;

const KID = "test-key";

type KeyPair = { privateKey: CryptoKey; publicJwk: JWK };

async function newKeyPair(): Promise<KeyPair> {
  const { privateKey, publicKey } = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
  return { privateKey, publicJwk: { ...(await exportJWK(publicKey)), kid: KID, alg: "EdDSA" } };
}

const trusted = await newKeyPair();

/**
 * Serves the trusted public key from the Instance's JWKS URL, the way Neon Auth would,
 * and routes Cloudflare (and later Resend) to the in-memory fakes. Only the local
 * test database proxy is reachable besides; every other outbound request fails,
 * so tests never call real Neon Auth, Google, Cloudflare or Resend.
 */
export function stubNeonAuthJwks() {
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === JWKS_URL) return Response.json({ keys: [trusted.publicJwk] });
    if (url === TEST_NEON_PROXY_SQL_URL) {
      const body = typeof init?.body === "string" ? init.body : "";
      return injectedFailure(body) ?? realFetch(input, init);
    }
    if (url.startsWith("https://api.cloudflare.com/")) {
      const request = input instanceof Request ? input : new Request(url, init);
      return handleCloudflare(request);
    }
    if (url.startsWith("https://api.resend.com/")) {
      const request = input instanceof Request ? input : new Request(url, init);
      return handleResend(request);
    }
    throw new Error(`Unexpected outbound request in test: ${url}`);
  });
}

type TokenOptions = {
  /** null leaves the claim out. */
  email?: string | null;
  emailVerified?: boolean;
  sub?: string;
  expiresIn?: string | number;
  /** Sign with a key that is not in the Instance's JWKS (same kid). */
  untrustedKey?: boolean;
};

/** A Neon Auth-style JWT: the Better Auth session user as payload, `sub` = user id. */
export async function signToken(options: TokenOptions = {}): Promise<string> {
  const key = options.untrustedKey ? (await newKeyPair()).privateKey : trusted.privateKey;
  const email = options.email === undefined ? "owner@example.com" : options.email;
  return new SignJWT({
    ...(email === null ? {} : { email }),
    emailVerified: options.emailVerified ?? true,
    name: "Test Owner",
  })
    .setProtectedHeader({ alg: "EdDSA", kid: KID, typ: "JWT" })
    .setSubject(options.sub ?? "user-123")
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? "15m")
    .sign(key);
}
