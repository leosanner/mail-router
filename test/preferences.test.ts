import { createExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { signToken, stubNeonAuthJwks } from "./support/neon-auth";

/** A fresh Neon Auth user id per test, so tests share the database without sharing rows. */
const newOwnerId = () => `user-${crypto.randomUUID()}`;

async function call(ownerId: string, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${await signToken({ sub: ownerId, email: "owner@example.com" })}`);
  return exports.default.fetch(`http://example.com/api${path}`, { ...init, headers });
}

function setLanguage(ownerId: string, body: unknown) {
  return call(ownerId, "/me/preferences", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => stubNeonAuthJwks());
afterEach(() => vi.restoreAllMocks());

describe("Owner preferences", () => {
  it("are empty before the Owner chooses a language", async () => {
    const ownerId = newOwnerId();

    const res = await call(ownerId, "/me");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: ownerId,
      email: "owner@example.com",
      preferences: { language: null },
    });
  });

  it("remember the chosen language across requests", async () => {
    const ownerId = newOwnerId();

    const saved = await setLanguage(ownerId, { language: "pt-BR" });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ language: "pt-BR" });

    const me = await call(ownerId, "/me");
    expect(await me.json()).toMatchObject({ preferences: { language: "pt-BR" } });
  });

  it("let the Owner change their mind", async () => {
    const ownerId = newOwnerId();
    await setLanguage(ownerId, { language: "pt-BR" });

    await setLanguage(ownerId, { language: "en" });

    const me = await call(ownerId, "/me");
    expect(await me.json()).toMatchObject({ preferences: { language: "en" } });
  });

  it("are kept per Owner", async () => {
    const first = newOwnerId();
    const second = newOwnerId();
    await setLanguage(first, { language: "pt-BR" });

    const me = await call(second, "/me");
    expect(await me.json()).toMatchObject({ preferences: { language: null } });
  });

  it.each([
    ["an unsupported language", { language: "de" }],
    ["a missing language", {}],
    ["a body that is not an object", "pt-BR"],
  ])("reject %s", async (_case, body) => {
    const ownerId = newOwnerId();

    const res = await setLanguage(ownerId, body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_request" });
    const me = await call(ownerId, "/me");
    expect(await me.json()).toMatchObject({ preferences: { language: null } });
  });

  it("cannot be changed without access", async () => {
    const res = await exports.default.fetch("http://example.com/api/me/preferences", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ language: "pt-BR" }),
    });

    expect(res.status).toBe(401);
  });

  it("report a misconfigured Instance when there is no database URL", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const request = new Request("http://example.com/api/me", {
      headers: { authorization: `Bearer ${await signToken()}` },
    });

    const res = await worker.fetch(request, { ...env, DATABASE_URL: "" }, createExecutionContext());

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "instance_misconfigured" });
  });
});
