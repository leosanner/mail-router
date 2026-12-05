import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import type { DomainListResponse, DomainSummary, OwnerProfile, Preferences, ZoneListResponse } from "../shared/api-types";
import { isLanguage } from "../shared/language";
import { accessGate, type GateEnv } from "./access-gate";
import { CloudflareError, listZones } from "./cloudflare/client";
import { cloudflareSettings } from "./cloudflare/config";
import { createDb, type Db } from "./db/client";
import { domainZoneIds, findDomainByZoneId, insertDomain, listDomains, type DomainRow } from "./db/domains";
import { getPreferences, saveLanguage } from "./db/preferences";

type AppEnv = GateEnv & { Variables: GateEnv["Variables"] & { db: Db } };

/** Opens the database for routes that need it; no DATABASE_URL is a misconfigured Instance. */
const database = createMiddleware<AppEnv>(async (c, next) => {
  const databaseUrl = c.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error("Instance misconfigured: DATABASE_URL is not set.");
    return c.json({ error: "instance_misconfigured" }, 503);
  }
  c.set("db", createDb(databaseUrl));
  await next();
});

export const app = new Hono<AppEnv>().basePath("/api");

app.get("/health", (c) => c.json({ status: "ok" }));

app.use("*", accessGate);

app.get("/zones", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);

  try {
    const zones = await listZones(settings.token, settings.accountId);
    const added = await domainZoneIds(c.get("db"));
    const body: ZoneListResponse = {
      zones: zones.map((zone) => ({ id: zone.id, name: zone.name, added: added.has(zone.id) })),
    };
    return c.json(body);
  } catch (error) {
    if (error instanceof CloudflareError) {
      return c.json({ error: "provider_error", provider: "cloudflare", step: "list_zones", message: error.message }, 502);
    }
    throw error;
  }
});

/** What the API shows for a Domain before setup computes live statuses. */
function presentDomain(row: DomainRow): DomainSummary {
  return {
    id: row.id,
    name: row.name,
    zoneId: row.cloudflareZoneId,
    sendingRequested: row.sendingRequested,
    rejectUnmatched: row.rejectUnmatched,
    sending: { status: "not_set_up" },
    receiving: { status: "not_set_up" },
  };
}

app.post("/domains", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);

  const body: unknown = await c.req.json().catch(() => null);
  const zoneId = typeof body === "object" && body !== null ? (body as { zoneId?: unknown }).zoneId : undefined;
  const sending = typeof body === "object" && body !== null ? (body as { sending?: unknown }).sending : undefined;
  if (typeof zoneId !== "string" || zoneId.trim() === "" || typeof sending !== "boolean") {
    return c.json({ error: "invalid_request" }, 400);
  }

  let zones;
  try {
    zones = await listZones(settings.token, settings.accountId);
  } catch (error) {
    if (error instanceof CloudflareError) {
      return c.json({ error: "provider_error", provider: "cloudflare", step: "list_zones", message: error.message }, 502);
    }
    throw error;
  }

  const zone = zones.find((candidate) => candidate.id === zoneId);
  if (!zone) return c.json({ error: "not_a_zone" }, 400);
  if (await findDomainByZoneId(c.get("db"), zone.id)) return c.json({ error: "domain_exists" }, 409);

  const created = await insertDomain(c.get("db"), {
    name: zone.name.trim().toLowerCase(),
    zoneId: zone.id,
    sendingRequested: sending,
  });
  return c.json(presentDomain(created), 201);
});

app.get("/domains", database, async (c) => {
  const rows = await listDomains(c.get("db"));
  const body: DomainListResponse = { domains: rows.map(presentDomain) };
  return c.json(body);
});

app.get("/me", database, async (c) => {
  const owner = c.get("owner");
  const profile: OwnerProfile = { ...owner, preferences: await getPreferences(c.get("db"), owner.id) };
  return c.json(profile);
});

app.patch("/me/preferences", database, async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  const language = typeof body === "object" && body !== null ? (body as { language?: unknown }).language : undefined;
  if (!isLanguage(language)) return c.json({ error: "invalid_request" }, 400);

  const saved: Preferences = await saveLanguage(c.get("db"), c.get("owner").id, language);
  return c.json(saved);
});

app.notFound((c) => c.json({ error: "not_found" }, 404));

export default app satisfies ExportedHandler<Env>;
