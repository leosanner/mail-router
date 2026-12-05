import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import type {
  DomainDetail,
  DomainListResponse,
  DomainSummary,
  OwnerProfile,
  Preferences,
  ReceivingStatus,
  SetupPlan,
  ZoneListResponse,
} from "../shared/api-types";
import { isLanguage } from "../shared/language";
import { accessGate, type GateEnv } from "./access-gate";
import type { Bindings } from "./env";
import {
  CloudflareError,
  enableEmailRouting,
  getCatchAll,
  getEmailRouting,
  listDnsRecords,
  listZones,
  setCatchAll,
} from "./cloudflare/client";
import { cloudflareSettings } from "./cloudflare/config";
import { createDb, type Db } from "./db/client";
import {
  domainZoneIds,
  findDomain,
  findDomainByZoneId,
  insertDomain,
  listDomains,
  recordCatchAllReplaced,
  recordCatchAllSet,
  recordDmarcCreated,
  recordEmailRoutingEnabled,
  type DomainRow,
} from "./db/domains";
import { getPreferences, saveLanguage } from "./db/preferences";
import { applyDnsChanges, planDns } from "./setup/dns";
import { emailWorkerName, planReceiving, receivingStatus } from "./setup/receiving";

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

/** What the API shows for a Domain. Receiving is live once the caller has checked Cloudflare. */
function presentDomain(row: DomainRow, receiving: ReceivingStatus = "not_set_up"): DomainSummary {
  return {
    id: row.id,
    name: row.name,
    zoneId: row.cloudflareZoneId,
    sendingRequested: row.sendingRequested,
    rejectUnmatched: row.rejectUnmatched,
    sending: { status: "not_set_up" },
    receiving: { status: receiving },
  };
}

async function setupChanges(token: string, env: Bindings, domain: DomainRow) {
  const [routing, catchAll, records] = await Promise.all([
    getEmailRouting(token, domain.cloudflareZoneId),
    getCatchAll(token, domain.cloudflareZoneId),
    listDnsRecords(token, domain.cloudflareZoneId),
  ]);
  return [
    ...planDns(domain.name, records),
    ...planReceiving({
      routing,
      catchAll,
      workerName: emailWorkerName(env),
      catchAllOwned: domain.catchAllSetByMailRouter,
    }),
  ];
}

async function liveReceiving(token: string, env: Bindings, row: DomainRow): Promise<ReceivingStatus> {
  const routing = await getEmailRouting(token, row.cloudflareZoneId);
  const catchAll = await getCatchAll(token, row.cloudflareZoneId);
  return receivingStatus({
    setupRan: row.emailRoutingEnabledByMailRouter || row.catchAllSetByMailRouter,
    routing,
    catchAll,
    workerName: emailWorkerName(env),
  });
}

function presentDetail(row: DomainRow, receiving: ReceivingStatus): DomainDetail {
  return {
    ...presentDomain(row, receiving),
    created: {
      emailRouting: row.emailRoutingEnabledByMailRouter,
      catchAll: row.catchAllSetByMailRouter,
      catchAllReplaced: row.catchAllReplaced,
      dmarcRecordId: row.dmarcRecordId,
    },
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
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);

  const rows = await listDomains(c.get("db"));
  try {
    const body: DomainListResponse = {
      domains: await Promise.all(rows.map(async (row) => presentDomain(row, await liveReceiving(settings.token, c.env, row)))),
    };
    return c.json(body);
  } catch (error) {
    if (error instanceof CloudflareError) {
      return c.json({ error: "provider_error", provider: "cloudflare", step: "read_zone", message: error.message }, 502);
    }
    throw error;
  }
});

app.get("/domains/:id", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);

  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);

  try {
    return c.json(presentDetail(domain, await liveReceiving(settings.token, c.env, domain)));
  } catch (error) {
    if (error instanceof CloudflareError) {
      return c.json({ error: "provider_error", provider: "cloudflare", step: "read_zone", message: error.message }, 502);
    }
    throw error;
  }
});

app.get("/domains/:id/setup-plan", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);

  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);

  try {
    const body: SetupPlan = { changes: await setupChanges(settings.token, c.env, domain) };
    return c.json(body);
  } catch (error) {
    if (error instanceof CloudflareError) {
      return c.json({ error: "provider_error", provider: "cloudflare", step: "read_zone", message: error.message }, 502);
    }
    throw error;
  }
});

app.post("/domains/:id/setup", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);

  const body: unknown = await c.req.json().catch(() => null);
  const confirm = typeof body === "object" && body !== null ? (body as { confirm?: unknown }).confirm : undefined;
  if (!Array.isArray(confirm) || confirm.some((id) => typeof id !== "string")) {
    return c.json({ error: "invalid_request" }, 400);
  }

  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);

  const workerName = emailWorkerName(c.env);
  let changes;
  try {
    changes = await setupChanges(settings.token, c.env, domain);
  } catch (error) {
    if (error instanceof CloudflareError) {
      return c.json({ error: "provider_error", provider: "cloudflare", step: "read_zone", message: error.message }, 502);
    }
    throw error;
  }

  const confirmed = new Set(confirm);
  const missing = changes.filter((change) => change.requiresConfirmation && !confirmed.has(change.id));
  if (missing.length > 0) return c.json({ error: "confirmation_required", changes: missing }, 409);

  const db = c.get("db");
  try {
    const dmarcId = await applyDnsChanges(settings.token, domain.cloudflareZoneId, domain.name, changes);
    if (dmarcId) await recordDmarcCreated(db, domain.id, dmarcId);
  } catch (error) {
    if (error instanceof CloudflareError) {
      return c.json({ error: "provider_error", provider: "cloudflare", step: "update_dns", message: error.message }, 502);
    }
    throw error;
  }

  try {
    if (changes.some((change) => change.id === "email-routing" && change.action !== "keep")) {
      await enableEmailRouting(settings.token, domain.cloudflareZoneId);
      await recordEmailRoutingEnabled(db, domain.id);
    }
  } catch (error) {
    if (error instanceof CloudflareError) {
      return c.json(
        { error: "provider_error", provider: "cloudflare", step: "enable_email_routing", message: error.message },
        502,
      );
    }
    throw error;
  }

  try {
    const catchAll = changes.find((change) => change.id === "catch-all");
    if (catchAll && catchAll.action !== "keep") {
      await setCatchAll(settings.token, domain.cloudflareZoneId, workerName);
      await recordCatchAllSet(db, domain.id);
      if (catchAll.action === "change") await recordCatchAllReplaced(db, domain.id);
    }
  } catch (error) {
    if (error instanceof CloudflareError) {
      return c.json({ error: "provider_error", provider: "cloudflare", step: "set_catch_all", message: error.message }, 502);
    }
    throw error;
  }

  const updated = await findDomain(db, domain.id);
  if (!updated) return c.json({ error: "not_found" }, 404);
  try {
    const liveRouting = await getEmailRouting(settings.token, updated.cloudflareZoneId);
    const liveCatchAll = await getCatchAll(settings.token, updated.cloudflareZoneId);
    const status = receivingStatus({
      setupRan: updated.emailRoutingEnabledByMailRouter || updated.catchAllSetByMailRouter,
      routing: liveRouting,
      catchAll: liveCatchAll,
      workerName,
    });
    return c.json(presentDetail(updated, status));
  } catch (error) {
    if (error instanceof CloudflareError) {
      return c.json({ error: "provider_error", provider: "cloudflare", step: "read_zone", message: error.message }, 502);
    }
    throw error;
  }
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

/**
 * Spec 3 replaces this: until then every inbound message is rejected, so a
 * Domain that already routes mail here does not swallow it silently.
 */
const handler = {
  fetch: app.fetch,
  email(message: ForwardableEmailMessage, _env: Env, _ctx: ExecutionContext) {
    message.setReject("This address is not accepting mail yet.");
  },
} satisfies ExportedHandler<Env>;

export default handler;
