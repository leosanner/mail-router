import { createExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import worker from "../worker/index";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signToken, stubNeonAuthJwks } from "./support/neon-auth";

function getMe(headers: HeadersInit = {}) {
  return exports.default.fetch("http://example.com/api/me", { headers });
}

function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
}

beforeEach(() => stubNeonAuthJwks());
afterEach(() => vi.restoreAllMocks());

describe("access gate", () => {
  it("rejects a request without a token", async () => {
    const res = await getMe();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("lets an allowlisted Owner through with their identity", async () => {
    const res = await getMe(bearer(await signToken({ sub: "user-123", email: "owner@example.com" })));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: "user-123", email: "owner@example.com" });
  });

  it("rejects a signed-in account that is not on the Allowlist", async () => {
    const res = await getMe(bearer(await signToken({ email: "stranger@example.com" })));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "not_allowlisted" });
  });

  it("matches the Allowlist case-insensitively", async () => {
    const res = await getMe(bearer(await signToken({ email: "Second@Example.COM" })));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ email: "second@example.com" });
  });

  it("rejects an account whose email is not verified, even if allowlisted", async () => {
    const res = await getMe(bearer(await signToken({ email: "owner@example.com", emailVerified: false })));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "not_allowlisted" });
  });

  it.each([
    ["a malformed token", async () => "not-a-jwt"],
    ["an expired token", () => signToken({ expiresIn: Math.floor(Date.now() / 1000) - 60 })],
    ["a token signed by a key outside the Instance's JWKS", () => signToken({ untrustedKey: true })],
    ["a valid token that carries no email", () => signToken({ email: null })],
  ])("rejects %s", async (_case, makeToken) => {
    const res = await getMe(bearer(await makeToken()));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("returns a JSON 404 for unknown API routes once access is granted", async () => {
    const res = await exports.default.fetch("http://example.com/api/does-not-exist", {
      headers: bearer(await signToken()),
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});

describe("a misconfigured Instance", () => {
  function getMeWith(overrides: Partial<Record<"NEON_AUTH_BASE_URL" | "ALLOWED_EMAILS", string>>, token: string) {
    const request = new Request("http://example.com/api/me", { headers: bearer(token) });
    return worker.fetch(request, { ...env, ...overrides }, createExecutionContext());
  }

  it.each([
    ["the Allowlist is empty", { ALLOWED_EMAILS: " , " }],
    ["the Neon Auth URL is missing", { NEON_AUTH_BASE_URL: "" }],
  ])("denies every request when %s, and logs it", async (_case, overrides) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await getMeWith(overrides, await signToken({ email: "owner@example.com" }));

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "instance_misconfigured" });
    expect(log).toHaveBeenCalledWith(expect.stringContaining("misconfigured"));
  });
});
