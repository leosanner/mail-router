import { env, exports } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb } from "../worker/db/client";
import {
  destinationSnapshot,
  resetFakeCloudflare,
  seedDestination,
  seedZones,
  setDestinationVerified,
} from "./support/fake-cloudflare";
import { signToken, stubNeonAuthJwks } from "./support/neon-auth";

async function call(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${await signToken()}`);
  return exports.default.fetch(`http://example.com/api${path}`, { ...init, headers });
}

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  const databaseUrl = (env as unknown as { DATABASE_URL: string }).DATABASE_URL;
  const db = createDb(databaseUrl);
  await db.execute(sql`delete from address_destinations`);
  await db.execute(sql`delete from forwarding_destinations`);
  await db.execute(sql`delete from addresses`);
  await db.execute(sql`delete from domains`);
});

afterEach(() => vi.restoreAllMocks());

describe("Forwarding destinations", () => {
  it("creates a destination in Cloudflare and lists it as Pending", async () => {
    const created = await call("/forwarding-destinations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "Owner@Gmail.com" }),
    });

    expect(created.status).toBe(201);
    const destination = await created.json();
    expect(destination).toMatchObject({ email: "owner@gmail.com", status: "pending" });
    expect(destinationSnapshot()).toEqual([{ email: "owner@gmail.com", verified: false }]);

    const listed = await call("/forwarding-destinations");
    expect(await listed.json()).toEqual({ destinations: [destination] });
  });

  it("reuses a Cloudflare destination with the same email, ignoring case", async () => {
    seedDestination("owner@gmail.com", true);

    const created = await call("/forwarding-destinations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "OWNER@gmail.com" }),
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ email: "owner@gmail.com", status: "verified" });
    expect(destinationSnapshot()).toEqual([{ email: "owner@gmail.com", verified: true }]);

    const again = await call("/forwarding-destinations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@gmail.com" }),
    });
    expect(again.status).toBe(201);
    expect(await (await call("/forwarding-destinations")).json()).toMatchObject({
      destinations: [expect.objectContaining({ email: "owner@gmail.com" })],
    });
  });

  it("assigns only a Verified destination to an Address", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    const domain = (await (await call("/domains", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ zoneId: "zone-example-com", sending: false }),
    })).json()) as { id: string };
    const address = (await (await call(`/domains/${domain.id}/addresses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ localPart: "hello" }),
    })).json()) as { id: string };
    const destination = (await (await call("/forwarding-destinations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@gmail.com" }),
    })).json()) as { id: string };

    const refused = await call(`/addresses/${address.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ destinationIds: [destination.id] }),
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "destination_not_verified" });
    expect(await (await call(`/domains/${domain.id}/addresses`)).json()).toMatchObject({
      addresses: [{ destinationIds: [] }],
    });

    setDestinationVerified("owner@gmail.com");
    const assigned = await call(`/addresses/${address.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ destinationIds: [destination.id] }),
    });
    expect(assigned.status).toBe(200);
    expect(await assigned.json()).toMatchObject({ destinationIds: [destination.id] });
  });

  it("removes a destination from Mail Router and every Address, and leaves it in Cloudflare", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    seedDestination("owner@gmail.com", true);
    const domain = (await (await call("/domains", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ zoneId: "zone-example-com", sending: false }),
    })).json()) as { id: string };
    const address = (await (await call(`/domains/${domain.id}/addresses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ localPart: "hello" }),
    })).json()) as { id: string };
    const destination = (await (await call("/forwarding-destinations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@gmail.com" }),
    })).json()) as { id: string };
    expect((await call(`/addresses/${address.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ destinationIds: [destination.id] }),
    })).status).toBe(200);

    const deleted = await call(`/forwarding-destinations/${destination.id}`, { method: "DELETE" });
    expect(deleted.status).toBe(204);
    expect(await (await call("/forwarding-destinations")).json()).toEqual({ destinations: [] });
    expect(await (await call(`/domains/${domain.id}/addresses`)).json()).toMatchObject({
      addresses: [{ destinationIds: [] }],
    });
    expect(destinationSnapshot()).toEqual([{ email: "owner@gmail.com", verified: true }]);
  });
});
