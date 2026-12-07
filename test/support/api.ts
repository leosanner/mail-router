import { env, exports } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { createDb } from "../../worker/db/client";
import { seedZones } from "./fake-cloudflare";
import { signToken } from "./neon-auth";

/** Calls the Worker's /api as the signed-in Owner. */
export async function call(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${await signToken()}`);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  return exports.default.fetch(`http://example.com/api${path}`, { ...init, headers });
}

export async function json<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await call(path, init);
  expect(res.status, `${init.method ?? "GET"} ${path}`).toBeLessThan(300);
  return (await res.json()) as T;
}

/** Adds Domains for zones of the same names, receive-only. Returns their ids by name. */
export async function addDomains(...names: string[]): Promise<Record<string, string>> {
  seedZones(names.map((name) => ({ id: `zone-${name}`, name })));
  const ids: Record<string, string> = {};
  for (const name of names) {
    const created = await json<{ id: string }>("/domains", {
      method: "POST",
      body: JSON.stringify({ zoneId: `zone-${name}`, sending: false }),
    });
    ids[name] = created.id;
  }
  return ids;
}

export async function addAddress(domainId: string, localPart: string): Promise<string> {
  const created = await json<{ id: string }>(`/domains/${domainId}/addresses`, {
    method: "POST",
    body: JSON.stringify({ localPart }),
  });
  return created.id;
}

/** Empties every table the tests write to. */
export async function resetDatabase() {
  const db = createDb((env as unknown as { DATABASE_URL: string }).DATABASE_URL);
  await db.execute(sql`delete from messages`);
  await db.execute(sql`delete from address_destinations`);
  await db.execute(sql`delete from forwarding_destinations`);
  await db.execute(sql`delete from addresses`);
  await db.execute(sql`delete from domains`);
}

/** Empties the R2 bucket. */
export async function resetBucket() {
  let listed = await env.MAIL_BUCKET.list();
  while (listed.objects.length > 0) {
    await env.MAIL_BUCKET.delete(listed.objects.map((object) => object.key));
    listed = await env.MAIL_BUCKET.list();
  }
}
