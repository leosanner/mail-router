import { env, exports } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb } from "../worker/db/client";
import { resetFakeCloudflare, seedZones } from "./support/fake-cloudflare";
import { resetFakeResend, setResendDomain } from "./support/fake-resend";
import { signToken, stubNeonAuthJwks } from "./support/neon-auth";
async function call(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${await signToken()}`);
  return exports.default.fetch(`http://example.com/api${path}`, { ...init, headers });
}

async function addDomain() {
  seedZones([{ id: "zone-example-com", name: "example.com" }]);
  const res = await call("/domains", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ zoneId: "zone-example-com", sending: false }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string };
}

beforeEach(async () => {
  stubNeonAuthJwks();
  resetFakeCloudflare();
  resetFakeResend();
  const databaseUrl = (env as unknown as { DATABASE_URL: string }).DATABASE_URL;
  const db = createDb(databaseUrl);
  await db.execute(sql`delete from addresses`);
  await db.execute(sql`delete from domains`);
});

afterEach(() => vi.restoreAllMocks());

describe("Addresses", () => {
  it("creates an Address, lower-casing the local part, and lists it", async () => {
    const domain = await addDomain();

    const created = await call(`/domains/${domain.id}/addresses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ localPart: "Hello", displayName: "Hello there" }),
    });

    expect(created.status).toBe(201);
    const address = (await created.json()) as { id: string; localPart: string; displayName: string; canSend: boolean };
    expect(address).toMatchObject({ localPart: "hello", displayName: "Hello there", canSend: false, signature: "" });

    const listed = await call(`/domains/${domain.id}/addresses`);
    expect(await listed.json()).toEqual({ addresses: [address] });
  });

  it.each(["", "bad part", ".hello", "hel..lo", "hello@", "a".repeat(65)])(
    "rejects an invalid local part %j",
    async (localPart) => {
      const domain = await addDomain();

      const res = await call(`/domains/${domain.id}/addresses`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ localPart }),
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_local_part" });
      expect(await (await call(`/domains/${domain.id}/addresses`)).json()).toEqual({ addresses: [] });
    },
  );

  it("refuses a duplicate local part on the same Domain, ignoring case", async () => {
    const domain = await addDomain();
    const first = await call(`/domains/${domain.id}/addresses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ localPart: "hello" }),
    });
    expect(first.status).toBe(201);

    const duplicate = await call(`/domains/${domain.id}/addresses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ localPart: "HELLO" }),
    });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toEqual({ error: "address_exists" });

    seedZones([
      { id: "zone-example-com", name: "example.com" },
      { id: "zone-example-org", name: "example.org" },
    ]);
    const other = await call("/domains", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ zoneId: "zone-example-org", sending: false }),
    });
    const otherDomain = (await other.json()) as { id: string };
    const again = await call(`/domains/${otherDomain.id}/addresses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ localPart: "hello" }),
    });
    expect(again.status).toBe(201);
  });

  it("edits the display name and Signature, and refuses to change the local part", async () => {
    const domain = await addDomain();
    const created = (await (
      await call(`/domains/${domain.id}/addresses`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ localPart: "hello", displayName: "Hello" }),
      })
    ).json()) as { id: string };

    const refused = await call(`/addresses/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ localPart: "other", displayName: "Changed" }),
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: "invalid_request" });

    const patched = await call(`/addresses/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName: "Hello there", signature: "Best,\n\n**Hello**" }),
    });
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({
      localPart: "hello",
      displayName: "Hello there",
      signature: "Best,\n\n**Hello**",
    });
  });

  it("deletes an Address", async () => {
    const domain = await addDomain();
    const created = (await (
      await call(`/domains/${domain.id}/addresses`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ localPart: "hello" }),
      })
    ).json()) as { id: string };

    const deleted = await call(`/addresses/${created.id}`, { method: "DELETE" });
    expect(deleted.status).toBe(204);
    expect(await (await call(`/domains/${domain.id}/addresses`)).json()).toEqual({ addresses: [] });

    const again = await call(`/addresses/${created.id}`, { method: "DELETE" });
    expect(again.status).toBe(404);
  });

  it("says an Address can send only once the Domain's Sending is active", async () => {
    seedZones([{ id: "zone-example-com", name: "example.com" }]);
    const domain = (await (
      await call("/domains", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ zoneId: "zone-example-com", sending: true }),
      })
    ).json()) as { id: string };
    expect((await call(`/domains/${domain.id}/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: [] }),
    })).status).toBe(200);

    const created = await call(`/domains/${domain.id}/addresses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ localPart: "hello" }),
    });
    expect(await created.json()).toMatchObject({ canSend: false });

    setResendDomain("example.com", { status: "verified" });
    const listed = (await (await call(`/domains/${domain.id}/addresses`)).json()) as {
      addresses: { canSend: boolean }[];
    };
    expect(listed.addresses).toEqual([expect.objectContaining({ localPart: "hello", canSend: true })]);
  });

  it("keeps Reject Unmatched messages off until the Owner turns it on", async () => {
    const domain = await addDomain();
    expect(await (await call(`/domains/${domain.id}`)).json()).toMatchObject({ rejectUnmatched: false });

    const patched = await call(`/domains/${domain.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rejectUnmatched: true }),
    });
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({ rejectUnmatched: true });
    expect(await (await call(`/domains/${domain.id}`)).json()).toMatchObject({ rejectUnmatched: true });
  });
});
