import { env, exports } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb } from "../worker/db/client";
import {
  failNextCloudflare,
  resetFakeCloudflare,
  seedDns,
  seedZones,
  setZoneCatchAll,
  setZoneRouting,
  zoneSnapshot,
} from "./support/fake-cloudflare";
import { resendSnapshot, resetFakeResend, seedResendDomain } from "./support/fake-resend";
import { signToken, stubNeonAuthJwks } from "./support/neon-auth";

async function call(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${await signToken()}`);
  return exports.default.fetch(`http://example.com/api${path}`, { ...init, headers });
}

async function setupDomain(sending: boolean) {
  seedZones([{ id: "zone-example-com", name: "example.com" }]);
  const created = (await (await call("/domains", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ zoneId: "zone-example-com", sending }),
  })).json()) as { id: string };
  expect((await call(`/domains/${created.id}/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ confirm: [] }),
  })).status).toBe(200);
  return created;
}

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  const databaseUrl = (env as unknown as { DATABASE_URL: string }).DATABASE_URL;
  const db = createDb(databaseUrl);
  await db.execute(sql`delete from address_destinations`);
  await db.execute(sql`delete from forwarding_destinations`);
  await db.execute(sql`delete from addresses`);
  await db.execute(sql`delete from domains`);
});

afterEach(() => vi.restoreAllMocks());

describe("Domain removal", () => {
  it("previews and undoes everything Mail Router created, then the zone can be added again", async () => {
    const domain = await setupDomain(true);
    await call(`/domains/${domain.id}/addresses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ localPart: "hello" }),
    });

    const preview = await call(`/domains/${domain.id}/removal-preview`);
    expect(await preview.json()).toMatchObject({
      changes: expect.arrayContaining([
        { kind: "email_routing", action: "disable" },
        { kind: "resend", action: "delete" },
        { kind: "dmarc", action: "delete" },
      ]),
      addresses: [{ localPart: "hello" }],
    });

    const refused = await call(`/domains/${domain.id}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: "example.org" }),
    });
    expect(refused.status).toBe(409);
    expect(zoneSnapshot("zone-example-com")?.routing.enabled).toBe(true);
    expect(resendSnapshot()).toHaveLength(1);

    const removed = await call(`/domains/${domain.id}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: "example.com" }),
    });
    expect(removed.status).toBe(204);
    expect(zoneSnapshot("zone-example-com")?.routing.enabled).toBe(false);
    expect(zoneSnapshot("zone-example-com")?.records.some((record) => record.name.startsWith("_dmarc"))).toBe(false);
    expect(resendSnapshot()).toEqual([]);
    expect((await call(`/domains/${domain.id}`)).status).toBe(404);

    const again = await call("/domains", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ zoneId: "zone-example-com", sending: false }),
    });
    expect(again.status).toBe(201);
  });

  it("leaves Email Routing, a reused Resend domain and an existing DMARC record alone", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    setZoneRouting("zone-example-com", { enabled: true, status: "ready" });
    setZoneCatchAll("zone-example-com", {
      enabled: true,
      name: "Forward to Gmail",
      matchers: [{ type: "all" }],
      actions: [{ type: "forward", value: ["owner@gmail.com"] }],
    });
    seedDns("zone-example-com", [{ type: "TXT", name: "_dmarc.example.com", content: "v=DMARC1; p=reject" }]);
    seedResendDomain({ name: "example.com", region: "eu-west-1" });
    const created = (await (await call("/domains", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ zoneId: "zone-example-com", sending: true }),
    })).json()) as { id: string };
    expect((await call(`/domains/${created.id}/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: ["catch-all"] }),
    })).status).toBe(200);

    const preview = await call(`/domains/${created.id}/removal-preview`);
    expect(await preview.json()).toMatchObject({
      catchAllReplaced: true,
      changes: expect.arrayContaining([
        { kind: "email_routing", action: "leave" },
        { kind: "catch_all", action: "disable" },
        { kind: "resend", action: "leave" },
        { kind: "dmarc", action: "leave" },
      ]),
    });

    const removed = await call(`/domains/${created.id}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: "example.com" }),
    });
    expect(removed.status).toBe(204);
    expect(zoneSnapshot("zone-example-com")?.routing.enabled).toBe(true);
    expect(zoneSnapshot("zone-example-com")?.catchAll?.enabled).toBe(false);
    expect(zoneSnapshot("zone-example-com")?.records).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "_dmarc.example.com", content: "v=DMARC1; p=reject" })]),
    );
    expect(resendSnapshot()).toHaveLength(1);
  });

  it("keeps the Domain when a provider fails, and finishes when removal is run again", async () => {
    const domain = await setupDomain(true);
    failNextCloudflare({ method: "DELETE", path: "/email/routing/dns", code: 9000, message: "routing off failed" });

    const failed = await call(`/domains/${domain.id}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: "example.com" }),
    });
    expect(failed.status).toBe(502);
    expect(await failed.json()).toMatchObject({ error: "provider_error", step: "remove_domain" });
    expect((await call(`/domains/${domain.id}`)).status).toBe(200);
    expect(zoneSnapshot("zone-example-com")?.routing.enabled).toBe(true);

    const removed = await call(`/domains/${domain.id}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: "example.com" }),
    });
    expect(removed.status).toBe(204);
    expect((await call(`/domains/${domain.id}`)).status).toBe(404);
  });
});
