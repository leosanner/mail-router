import { createExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { createDb } from "../worker/db/client";
import { resetFakeCloudflare, seedZones } from "./support/fake-cloudflare";
import { signToken, stubNeonAuthJwks } from "./support/neon-auth";

async function call(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${await signToken({ sub: "user-123", email: "owner@example.com" })}`);
  return exports.default.fetch(`http://example.com/api${path}`, { ...init, headers });
}

function postDomain(body: unknown) {
  return call("/domains", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  const databaseUrl = (env as unknown as { DATABASE_URL: string }).DATABASE_URL;
  await createDb(databaseUrl).execute(sql`delete from domains`);
});
afterEach(() => vi.restoreAllMocks());

describe("Cloudflare zones", () => {
  it("cannot be listed without access", async () => {
    const res = await exports.default.fetch("http://example.com/api/zones");

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("lists the zones the token can see, none of them a Domain yet", async () => {
    seedZones([
      { id: "zone-example-com", name: "example.com" },
      { id: "zone-example-org", name: "example.org" },
    ]);

    const res = await call("/zones");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      zones: [
        { id: "zone-example-com", name: "example.com", added: false },
        { id: "zone-example-org", name: "example.org", added: false },
      ],
    });
  });

  it("follows Cloudflare's pages so no zone is left off the list", async () => {
    seedZones(
      Array.from({ length: 51 }, (_, index) => ({
        id: `zone-${index}`,
        name: `zone-${index}.example.com`,
      })),
    );

    const res = await call("/zones");

    expect(res.status).toBe(200);
    const body = (await res.json()) as { zones: { id: string }[] };
    expect(body.zones).toHaveLength(51);
    expect(body.zones.at(-1)?.id).toBe("zone-50");
  });

  it("marks a zone once the Owner adds it as a Domain", async () => {
    seedZones([{ id: "zone-example-com", name: "Example.COM" }]);

    const created = await postDomain({ zoneId: "zone-example-com", sending: true });

    expect(created.status).toBe(201);
    const domain = await created.json();
    expect(domain).toMatchObject({
      name: "example.com",
      zoneId: "zone-example-com",
      sendingRequested: true,
      rejectUnmatched: false,
      sending: { status: "not_set_up" },
      receiving: { status: "not_set_up" },
    });

    const zones = await call("/zones");
    expect(await zones.json()).toEqual({
      zones: [{ id: "zone-example-com", name: "Example.COM", added: true }],
    });
  });
});

describe("Domains", () => {
  it("lists Domains with Sending and Receiving not set up", async () => {
    seedZones([
      { id: "zone-example-com", name: "example.com" },
      { id: "zone-example-org", name: "example.org" },
    ]);
    await postDomain({ zoneId: "zone-example-org", sending: false });
    await postDomain({ zoneId: "zone-example-com", sending: true });

    const res = await call("/domains");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      domains: [
        {
          id: expect.any(String),
          name: "example.com",
          zoneId: "zone-example-com",
          sendingRequested: true,
          rejectUnmatched: false,
          sending: { status: "not_set_up" },
          receiving: { status: "not_set_up" },
        },
        {
          id: expect.any(String),
          name: "example.org",
          zoneId: "zone-example-org",
          sendingRequested: false,
          rejectUnmatched: false,
          sending: { status: "not_set_up" },
          receiving: { status: "not_set_up" },
        },
      ],
    });
  });

  it("refuses a zone the token cannot see, and does not record a Domain", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);

    const res = await postDomain({ zoneId: "zone-missing", sending: true });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "not_a_zone" });
    expect(await (await call("/domains")).json()).toEqual({ domains: [] });
  });

  it("refuses to add the same zone twice", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    await postDomain({ zoneId: "zone-example-com", sending: true });

    const res = await postDomain({ zoneId: "zone-example-com", sending: false });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "domain_exists" });
    const listed = (await (await call("/domains")).json()) as { domains: unknown[] };
    expect(listed.domains).toHaveLength(1);
  });

  it.each([
    ["the API token", { CLOUDFLARE_API_TOKEN: "" }, ["CLOUDFLARE_API_TOKEN"]],
    ["the account id", { CLOUDFLARE_ACCOUNT_ID: " " }, ["CLOUDFLARE_ACCOUNT_ID"]],
    ["both", { CLOUDFLARE_API_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "" }, ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]],
  ])("names %s when Cloudflare is not configured", async (_case, overrides, settings) => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    const request = new Request("http://example.com/api/zones", {
      headers: { authorization: `Bearer ${await signToken()}` },
    });

    const res = await worker.fetch(request, { ...env, ...overrides }, createExecutionContext());

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "instance_misconfigured", settings });
  });
});
