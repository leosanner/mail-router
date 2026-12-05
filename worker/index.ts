import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import type {
  Address,
  AddressListResponse,
  ForwardingDestination,
  ForwardingDestinationList,
  DomainDetail,
  DomainListResponse,
  RemovalPreview,
  DomainSummary,
  OwnerProfile,
  Preferences,
  ReceivingStatus,
  SendingView,
  SetupChange,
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
  createDestinationAddress,
  listDestinationAddresses,
  listDnsRecords,
  listZones,
  setCatchAll,
} from "./cloudflare/client";
import { cloudflareSettings } from "./cloudflare/config";
import { normalizeLocalPart } from "./addresses/local-part";
import { AddressExists, deleteAddress, findAddress, insertAddress, listAddresses, updateAddress } from "./db/addresses";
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
  recordRejectUnmatched,
  recordResendDomain,
  recordSendingError,
  recordSendingRequested,
  type DomainRow,
} from "./db/domains";
import {
  deleteForwardingDestination,
  findForwardingDestination,
  findForwardingDestinationByEmail,
  insertForwardingDestination,
  listAddressDestinationIds,
  listForwardingDestinations,
  replaceAddressDestinations,
} from "./db/forwarding-destinations";
import { getPreferences, saveLanguage } from "./db/preferences";
import {
  ResendError,
  ResendRejected,
  ensureResendDomain,
  findResendDomain,
  getResendDomain,
  verifyResendDomain,
} from "./resend/client";
import { SettingsMissing, resendSettings } from "./resend/config";
import { applyDnsChanges, planDns } from "./setup/dns";
import { emailWorkerName, planReceiving, receivingStatus } from "./setup/receiving";
import { applyRemoval, planRemoval } from "./setup/removal";
import { applyResendRecords, planResendDomain, planResendRecords, sendingView } from "./setup/sending";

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
const notSending: SendingView = { status: "not_set_up", error: null, records: [] };

function presentDomain(
  row: DomainRow,
  receiving: ReceivingStatus = "not_set_up",
  sending: SendingView = notSending,
): DomainSummary {
  return {
    id: row.id,
    name: row.name,
    zoneId: row.cloudflareZoneId,
    sendingRequested: row.sendingRequested,
    rejectUnmatched: row.rejectUnmatched,
    sending,
    receiving: { status: receiving },
  };
}

/** The setup plan for a Domain. Reads Cloudflare and Resend and changes nothing. */
async function setupChanges(token: string, env: Bindings, domain: DomainRow) {
  const [routing, catchAll, records] = await Promise.all([
    getEmailRouting(token, domain.cloudflareZoneId),
    getCatchAll(token, domain.cloudflareZoneId),
    listDnsRecords(token, domain.cloudflareZoneId),
  ]);
  const changes: SetupChange[] = [
    ...planDns(domain.name, records),
    ...planReceiving({
      routing,
      catchAll,
      workerName: emailWorkerName(env),
      catchAllOwned: domain.catchAllSetByMailRouter,
    }),
  ];
  if (!domain.sendingRequested) return { changes, sending: null };

  const resend = resendSettings(env);
  if ("missing" in resend) throw new SettingsMissing(resend.missing);
  const existing = await findResendDomain(resend.apiKey, domain.name);
  if (!existing) {
    return {
      changes: [...changes, ...planResendDomain(domain.name, records)],
      sending: { region: resend.region, regionDiffers: false, error: domain.lastSendingError },
    };
  }
  return {
    changes: [...changes, ...planResendRecords(domain.name, existing.records, records)],
    sending: { region: existing.region, regionDiffers: existing.region !== resend.region, error: null },
  };
}

/**
 * Creates or reuses the Resend domain, records it, then writes its DNS records. Runs only once the
 * plan's confirmations passed. A refusal from Resend leaves the Domain receive-only with the reason.
 * Returns the record changes that still need confirmation, which can only appear once Resend has
 * created the domain and its records are known; nothing is written to DNS then.
 */
async function applySending(token: string, env: Bindings, db: Db, domain: DomainRow, confirmed: Set<string>) {
  const resend = resendSettings(env);
  if ("missing" in resend) throw new SettingsMissing(resend.missing);
  let ensured;
  try {
    ensured = await ensureResendDomain(resend.apiKey, domain.name, resend.region);
  } catch (error) {
    if (error instanceof ResendRejected) {
      await recordSendingError(db, domain.id, error.message);
      return [];
    }
    throw error;
  }
  await recordResendDomain(db, domain.id, ensured.domain.id, ensured.created);
  const changes = planResendRecords(
    domain.name,
    ensured.domain.records,
    await listDnsRecords(token, domain.cloudflareZoneId),
  );
  const missing = changes.filter((change) => change.requiresConfirmation && !confirmed.has(change.id));
  if (missing.length > 0) return missing;
  await applyResendRecords(token, domain.cloudflareZoneId, changes);
  return [];
}

function providerFailure(error: unknown): { provider: "cloudflare" | "resend"; message: string } | null {
  if (error instanceof CloudflareError) return { provider: "cloudflare", message: error.message };
  if (error instanceof ResendError) return { provider: "resend", message: error.message };
  return null;
}

async function liveSending(env: Bindings, row: DomainRow): Promise<SendingView> {
  if (!row.resendDomainId) return sendingView(null, row.lastSendingError);
  const resend = resendSettings(env);
  if ("missing" in resend) return sendingView(null, row.lastSendingError);
  const domain = await getResendDomain(resend.apiKey, row.resendDomainId);
  return sendingView(domain, row.lastSendingError);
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

function presentDetail(row: DomainRow, receiving: ReceivingStatus, sending: SendingView = notSending): DomainDetail {
  return {
    ...presentDomain(row, receiving, sending),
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
      domains: await Promise.all(
        rows.map(async (row) =>
          presentDomain(row, await liveReceiving(settings.token, c.env, row), await liveSending(c.env, row)),
        ),
      ),
    };
    return c.json(body);
  } catch (error) {
    const failure = providerFailure(error);
    if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "read_zone", message: failure.message }, 502);
    throw error;
  }
});

app.get("/domains/:id", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);

  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);

  try {
    return c.json(
      presentDetail(domain, await liveReceiving(settings.token, c.env, domain), await liveSending(c.env, domain)),
    );
  } catch (error) {
    const failure = providerFailure(error);
    if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "read_zone", message: failure.message }, 502);
    throw error;
  }
});

function presentAddress(
  row: { id: string; domainId: string; localPart: string; displayName: string; signature: string },
  canSend: boolean,
  destinationIds: string[],
): Address {
  return {
    id: row.id,
    domainId: row.domainId,
    localPart: row.localPart,
    displayName: row.displayName,
    signature: row.signature,
    canSend,
    destinationIds,
  };
}

app.patch("/domains/:id", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);
  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);
  const body: unknown = await c.req.json().catch(() => null);
  const rejectUnmatched = typeof body === "object" && body !== null ? (body as { rejectUnmatched?: unknown }).rejectUnmatched : undefined;
  if (typeof rejectUnmatched !== "boolean") return c.json({ error: "invalid_request" }, 400);
  await recordRejectUnmatched(c.get("db"), domain.id, rejectUnmatched);
  const fresh = (await findDomain(c.get("db"), domain.id)) ?? domain;
  return c.json(presentDetail(fresh, await liveReceiving(settings.token, c.env, fresh), await liveSending(c.env, fresh)));
});

app.get("/domains/:id/addresses", database, async (c) => {
  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);
  const sending = await liveSending(c.env, domain);
  const rows = await listAddresses(c.get("db"), domain.id);
  const body: AddressListResponse = {
    addresses: await Promise.all(
      rows.map(async (row) =>
        presentAddress(row, sending.status === "active", await listAddressDestinationIds(c.get("db"), row.id)),
      ),
    ),
  };
  return c.json(body);
});

app.post("/domains/:id/addresses", database, async (c) => {
  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);
  const body: unknown = await c.req.json().catch(() => null);
  const localPart = typeof body === "object" && body !== null ? (body as { localPart?: unknown }).localPart : undefined;
  const displayName = typeof body === "object" && body !== null ? (body as { displayName?: unknown }).displayName : undefined;
  if (typeof localPart !== "string") return c.json({ error: "invalid_request" }, 400);
  const normalized = normalizeLocalPart(localPart);
  if (!normalized) return c.json({ error: "invalid_local_part" }, 400);
  let row;
  try {
    row = await insertAddress(c.get("db"), {
      domainId: domain.id,
      localPart: normalized,
      displayName: typeof displayName === "string" ? displayName : "",
    });
  } catch (error) {
    if (error instanceof AddressExists) return c.json({ error: "address_exists" }, 409);
    throw error;
  }
  const sending = await liveSending(c.env, domain);
  return c.json(presentAddress(row, sending.status === "active", []), 201);
});

app.patch("/addresses/:id", database, async (c) => {
  const address = await findAddress(c.get("db"), c.req.param("id"));
  if (!address) return c.json({ error: "not_found" }, 404);
  const body: unknown = await c.req.json().catch(() => null);
  if (typeof body !== "object" || body === null) return c.json({ error: "invalid_request" }, 400);
  if ("localPart" in body) return c.json({ error: "invalid_request" }, 400);
  if ("destinationIds" in body) {
    const requested = (body as { destinationIds?: unknown }).destinationIds;
    if (!Array.isArray(requested) || requested.some((id) => typeof id !== "string")) {
      return c.json({ error: "invalid_request" }, 400);
    }
    const settings = cloudflareSettings(c.env);
    if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);
    const chosen = [];
    for (const id of requested) {
      const destination = await findForwardingDestination(c.get("db"), id);
      if (!destination) return c.json({ error: "not_found" }, 404);
      chosen.push(destination);
    }
    const live = await listDestinationAddresses(settings.token, settings.accountId);
    const verified = new Set(live.filter((destination) => destination.verified).map((destination) => destination.email));
    if (chosen.some((destination) => !verified.has(destination.email))) {
      return c.json({ error: "destination_not_verified" }, 409);
    }
    await replaceAddressDestinations(c.get("db"), address.id, requested);
  }
  const displayName = "displayName" in body ? (body as { displayName?: unknown }).displayName : address.displayName;
  const signature = "signature" in body ? (body as { signature?: unknown }).signature : address.signature;
  if (typeof displayName !== "string" || typeof signature !== "string") return c.json({ error: "invalid_request" }, 400);
  const updated = await updateAddress(c.get("db"), address.id, { displayName, signature });
  if (!updated) return c.json({ error: "not_found" }, 404);
  const domain = await findDomain(c.get("db"), updated.domainId);
  const sending = domain ? await liveSending(c.env, domain) : notSending;
  return c.json(presentAddress(updated, sending.status === "active", await listAddressDestinationIds(c.get("db"), updated.id)));
});

app.delete("/addresses/:id", database, async (c) => {
  const deleted = await deleteAddress(c.get("db"), c.req.param("id"));
  if (!deleted) return c.json({ error: "not_found" }, 404);
  return c.body(null, 204);
});

app.get("/domains/:id/removal-preview", database, async (c) => {
  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);
  const body: RemovalPreview = {
    changes: planRemoval(domain),
    catchAllReplaced: domain.catchAllReplaced,
    addresses: (await listAddresses(c.get("db"), domain.id)).map((address) => ({ localPart: address.localPart })),
  };
  return c.json(body);
});

app.delete("/domains/:id", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);
  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);
  const body: unknown = await c.req.json().catch(() => null);
  const confirm = typeof body === "object" && body !== null ? (body as { confirm?: unknown }).confirm : undefined;
  if (confirm !== domain.name) return c.json({ error: "confirmation_required" }, 409);
  try {
    await applyRemoval(c.get("db"), c.env, settings.token, domain);
  } catch (error) {
    if (error instanceof SettingsMissing) return c.json({ error: "instance_misconfigured", settings: error.settings }, 503);
    const failure = providerFailure(error);
    if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "remove_domain", message: failure.message }, 502);
    throw error;
  }
  return c.body(null, 204);
});

app.get("/domains/:id/setup-plan", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);

  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);

  try {
    const planned = await setupChanges(settings.token, c.env, domain);
    const body: SetupPlan = {
      changes: planned.changes,
      ...(planned.sending ? { sending: planned.sending } : {}),
    };
    return c.json(body);
  } catch (error) {
    if (error instanceof SettingsMissing) return c.json({ error: "instance_misconfigured", settings: error.settings }, 503);
    const failure = providerFailure(error);
    if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "read_zone", message: failure.message }, 502);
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
    changes = (await setupChanges(settings.token, c.env, domain)).changes;
  } catch (error) {
    if (error instanceof SettingsMissing) return c.json({ error: "instance_misconfigured", settings: error.settings }, 503);
    const failure = providerFailure(error);
    if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "read_zone", message: failure.message }, 502);
    throw error;
  }

  const confirmed = new Set(confirm);
  const missing = changes.filter((change) => change.requiresConfirmation && !confirmed.has(change.id));
  if (missing.length > 0) return c.json({ error: "confirmation_required", changes: missing }, 409);

  const db = c.get("db");
  if (domain.sendingRequested) {
    try {
      const unconfirmed = await applySending(settings.token, c.env, db, domain, confirmed);
      if (unconfirmed.length > 0) return c.json({ error: "confirmation_required", changes: unconfirmed }, 409);
    } catch (error) {
      if (error instanceof SettingsMissing) return c.json({ error: "instance_misconfigured", settings: error.settings }, 503);
      const failure = providerFailure(error);
      if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "set_up_sending", message: failure.message }, 502);
      throw error;
    }
  }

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
    const resend = resendSettings(c.env);
    if (updated.resendDomainId && updated.sendingRequested && !("missing" in resend)) {
      await verifyResendDomain(resend.apiKey, updated.resendDomainId);
    }
    const fresh = (await findDomain(db, domain.id)) ?? updated;
    return c.json(presentDetail(fresh, status, await liveSending(c.env, fresh)));
  } catch (error) {
    const failure = providerFailure(error);
    if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "read_zone", message: failure.message }, 502);
    throw error;
  }
});

app.post("/domains/:id/check", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);
  const domain = await findDomain(c.get("db"), c.req.param("id"));
  if (!domain) return c.json({ error: "not_found" }, 404);
  const resend = resendSettings(c.env);
  if (domain.resendDomainId && !("missing" in resend)) await verifyResendDomain(resend.apiKey, domain.resendDomainId);
  const fresh = (await findDomain(c.get("db"), domain.id)) ?? domain;
  return c.json(presentDetail(fresh, await liveReceiving(settings.token, c.env, fresh), await liveSending(c.env, fresh)));
});

app.post("/domains/:id/sending", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);
  const existing = await findDomain(c.get("db"), c.req.param("id"));
  if (!existing) return c.json({ error: "not_found" }, 404);
  const db = c.get("db");
  const domain: DomainRow = { ...existing, sendingRequested: true };
  const body: unknown = await c.req.json().catch(() => ({}));
  const confirm = new Set(Array.isArray((body as { confirm?: unknown }).confirm) ? (body as { confirm: string[] }).confirm : []);

  let planned;
  try {
    planned = await setupChanges(settings.token, c.env, domain);
  } catch (error) {
    if (error instanceof SettingsMissing) return c.json({ error: "instance_misconfigured", settings: error.settings }, 503);
    const failure = providerFailure(error);
    if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "read_zone", message: failure.message }, 502);
    throw error;
  }
  const missing = planned.changes.filter((change) => change.requiresConfirmation && !confirm.has(change.id));
  if (missing.length > 0) return c.json({ error: "confirmation_required", changes: missing }, 409);

  await recordSendingRequested(db, domain.id);
  try {
    const unconfirmed = await applySending(settings.token, c.env, db, domain, confirm);
    if (unconfirmed.length > 0) return c.json({ error: "confirmation_required", changes: unconfirmed }, 409);
    const fresh = (await findDomain(db, domain.id)) ?? domain;
    const resend = resendSettings(c.env);
    if (fresh.resendDomainId && !("missing" in resend)) await verifyResendDomain(resend.apiKey, fresh.resendDomainId);
    const after = (await findDomain(db, domain.id)) ?? fresh;
    return c.json(presentDetail(after, await liveReceiving(settings.token, c.env, after), await liveSending(c.env, after)));
  } catch (error) {
    if (error instanceof SettingsMissing) return c.json({ error: "instance_misconfigured", settings: error.settings }, 503);
    const failure = providerFailure(error);
    if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "write_resend_records", message: failure.message }, 502);
    throw error;
  }
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.get("/forwarding-destinations", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);
  try {
    const live = await listDestinationAddresses(settings.token, settings.accountId);
    const verified = new Set(live.filter((destination) => destination.verified).map((destination) => destination.email));
    const body: ForwardingDestinationList = {
      destinations: (await listForwardingDestinations(c.get("db"))).map((row) => ({
        id: row.id,
        email: row.email,
        status: verified.has(row.email) ? "verified" : "pending",
      })),
    };
    return c.json(body);
  } catch (error) {
    const failure = providerFailure(error);
    if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "read_destinations", message: failure.message }, 502);
    throw error;
  }
});

app.post("/forwarding-destinations", database, async (c) => {
  const settings = cloudflareSettings(c.env);
  if ("missing" in settings) return c.json({ error: "instance_misconfigured", settings: settings.missing }, 503);
  const body: unknown = await c.req.json().catch(() => null);
  const raw = typeof body === "object" && body !== null ? (body as { email?: unknown }).email : undefined;
  if (typeof raw !== "string") return c.json({ error: "invalid_request" }, 400);
  const email = raw.trim().toLowerCase();
  if (!EMAIL.test(email)) return c.json({ error: "invalid_request" }, 400);

  try {
    const live = await listDestinationAddresses(settings.token, settings.accountId);
    const existing = live.find((destination) => destination.email === email);
    if (!existing) await createDestinationAddress(settings.token, settings.accountId, email);
    const row = (await findForwardingDestinationByEmail(c.get("db"), email)) ?? (await insertForwardingDestination(c.get("db"), email));
    const destination: ForwardingDestination = {
      id: row.id,
      email: row.email,
      status: existing?.verified ? "verified" : "pending",
    };
    return c.json(destination, 201);
  } catch (error) {
    const failure = providerFailure(error);
    if (failure) return c.json({ error: "provider_error", provider: failure.provider, step: "create_destination", message: failure.message }, 502);
    throw error;
  }
});

app.delete("/forwarding-destinations/:id", database, async (c) => {
  const deleted = await deleteForwardingDestination(c.get("db"), c.req.param("id"));
  if (!deleted) return c.json({ error: "not_found" }, 404);
  return c.body(null, 204);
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
