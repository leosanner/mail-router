/**
 * In-memory Cloudflare the Worker's outbound requests hit during tests.
 * Zones, DNS, Email Routing and (later) destination addresses. State is per
 * test: call `resetFakeCloudflare` first.
 */

export type FakeZone = { id: string; name: string };

export type RoutingStatus = "ready" | "unconfigured" | "misconfigured" | "misconfigured/locked" | "unlocked";

export type FakeDnsRecord = {
  id: string;
  type: string;
  name: string;
  content: string;
  priority?: number;
  ttl: number;
  locked: boolean;
  proxied?: boolean;
  /** Set when Email Routing created the record, so disable can remove it. */
  managedByEmailRouting: boolean;
};

export type FakeCatchAll = {
  enabled: boolean;
  name: string;
  matchers: { type: string }[];
  actions: { type: string; value: string[] }[];
};

type Zone = FakeZone & {
  records: FakeDnsRecord[];
  routing: { enabled: boolean; status: RoutingStatus };
  catchAll: FakeCatchAll | null;
};

type Failure = { method: string; path: string; code: number; message: string };

type Destination = { email: string; verified: boolean };

const state: { zones: Zone[]; destinations: Destination[]; failure: Failure | null } = {
  zones: [],
  destinations: [],
  failure: null,
};

function freshZone(zone: FakeZone): Zone {
  return { id: zone.id, name: zone.name, records: [], routing: { enabled: false, status: "unconfigured" }, catchAll: null };
}

export function resetFakeCloudflare() {
  state.zones = [];
  state.destinations = [];
  state.failure = null;
}

/** A destination address that already exists on the Cloudflare account. */
export function seedDestination(email: string, verified: boolean) {
  state.destinations.push({ email: email.toLowerCase(), verified });
}

export function destinationSnapshot() {
  return state.destinations.map((destination) => ({ ...destination }));
}

export function setDestinationVerified(email: string) {
  const destination = state.destinations.find((candidate) => candidate.email === email.toLowerCase());
  if (!destination) throw new Error(`Test seeded no destination ${email}`);
  destination.verified = true;
}

export function seedZones(zones: FakeZone[]) {
  state.zones = zones.map(freshZone);
}

/** DNS that already exists on a zone before Domain setup runs. */
export function seedDns(
  zoneId: string,
  records: { type: string; name: string; content: string; priority?: number }[],
) {
  const zone = zoneOrThrow(zoneId);
  for (const record of records) {
    zone.records.push({
      id: recordId(),
      type: record.type,
      name: record.name,
      content: record.content,
      ...(record.priority === undefined ? {} : { priority: record.priority }),
      ttl: 1,
      locked: false,
      managedByEmailRouting: false,
    });
  }
}

/** The next matching request fails once, the way a provider error mid-setup does. */
export function failNextCloudflare(failure: Failure) {
  state.failure = failure;
}

export function zoneSnapshot(zoneId: string) {
  const zone = state.zones.find((candidate) => candidate.id === zoneId);
  if (!zone) return null;
  return {
    routing: { ...zone.routing },
    records: zone.records.map((record) => ({ ...record })),
    catchAll: zone.catchAll ? structuredClone(zone.catchAll) : null,
  };
}

/** Simulates a change made in the Cloudflare dashboard after setup. */
export function setZoneRouting(zoneId: string, routing: { enabled: boolean; status: RoutingStatus }) {
  const zone = zoneOrThrow(zoneId);
  zone.routing = { ...routing };
}

export function setZoneCatchAll(zoneId: string, catchAll: FakeCatchAll | null) {
  zoneOrThrow(zoneId).catchAll = catchAll ? structuredClone(catchAll) : null;
}

export function unlockRoutingRecords(zoneId: string) {
  const zone = zoneOrThrow(zoneId);
  zone.routing.status = "unlocked";
  for (const record of zone.records) {
    if (record.managedByEmailRouting) record.locked = false;
  }
}

function zoneOrThrow(zoneId: string): Zone {
  const zone = state.zones.find((candidate) => candidate.id === zoneId);
  if (!zone) throw new Error(`Test seeded no Cloudflare zone ${zoneId}`);
  return zone;
}

type CfError = { code: number; message: string };

function cf<T>(result: T, resultInfo?: Record<string, number>): Response {
  return Response.json({
    success: true,
    errors: [],
    messages: [],
    result,
    ...(resultInfo ? { result_info: resultInfo } : {}),
  });
}

function cfFailure(status: number, error: CfError): Response {
  return Response.json({ success: false, errors: [error], messages: [], result: null }, { status });
}

const ROUTING_MX = ["route1.mx.cloudflare.net", "route2.mx.cloudflare.net", "route3.mx.cloudflare.net"];
const ROUTING_DKIM = "v=DKIM1; k=rsa; p=cloudflare-email-routing";

function recordId() {
  return `rec-${crypto.randomUUID()}`;
}

/** What Cloudflare's Email Routing DNS endpoint creates, and locks, on enable. */
function enableRouting(zone: Zone): Response {
  const foreignMx = zone.records.some(
    (record) =>
      record.type === "MX" &&
      record.name === zone.name &&
      !record.content.endsWith(".mx.cloudflare.net"),
  );
  if (foreignMx) {
    return cfFailure(400, { code: 2008, message: "Non-Cloudflare MX records exist" });
  }

  if (!zone.records.some((record) => record.type === "TXT" && record.name === zone.name && record.content.includes("v=spf1"))) {
    zone.records.push({
      id: recordId(),
      type: "TXT",
      name: zone.name,
      content: "v=spf1 include:_spf.mx.cloudflare.net ~all",
      ttl: 1,
      locked: true,
      managedByEmailRouting: true,
    });
  }
  for (const [index, content] of ROUTING_MX.entries()) {
    if (!zone.records.some((record) => record.type === "MX" && record.name === zone.name && record.content === content)) {
      zone.records.push({
        id: recordId(),
        type: "MX",
        name: zone.name,
        content,
        priority: (index + 1) * 10,
        ttl: 1,
        locked: true,
        managedByEmailRouting: true,
      });
    }
  }
  const dkimName = `cf2024-1._domainkey.${zone.name}`;
  if (!zone.records.some((record) => record.type === "TXT" && record.name === dkimName)) {
    zone.records.push({
      id: recordId(),
      type: "TXT",
      name: dkimName,
      content: ROUTING_DKIM,
      ttl: 1,
      locked: true,
      managedByEmailRouting: true,
    });
  }

  for (const record of zone.records) {
    if (record.managedByEmailRouting) record.locked = true;
  }
  zone.routing = { enabled: true, status: "ready" };
  return cf({ id: `routing-${zone.id}`, name: zone.name, enabled: true, status: "ready" });
}

function disableRouting(zone: Zone): Response {
  zone.records = zone.records.filter((record) => !record.managedByEmailRouting);
  zone.routing = { enabled: false, status: "unconfigured" };
  return cf({ id: `routing-${zone.id}`, name: zone.name, enabled: false, status: "unconfigured" });
}

/** What `GET .../email/routing/dns` returns: the DNS records Email Routing needs, not its settings. */
function routingDnsRecords(zone: Zone) {
  return [
    ...ROUTING_MX.map((content, index) => ({
      type: "MX",
      name: zone.name,
      content,
      priority: (index + 1) * 10,
      ttl: 1,
    })),
    { type: "TXT", name: zone.name, content: "v=spf1 include:_spf.mx.cloudflare.net ~all", ttl: 1 },
    { type: "TXT", name: `cf2024-1._domainkey.${zone.name}`, content: ROUTING_DKIM, ttl: 1 },
  ];
}

/** Handles `https://api.cloudflare.com/client/v4/...` for the seeded state. */
export async function handleCloudflare(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/client\/v4/, "");

  if (!request.headers.get("authorization")?.startsWith("Bearer ")) {
    return cfFailure(403, { code: 10000, message: "Authentication error" });
  }

  if (state.failure && request.method === state.failure.method && path.includes(state.failure.path)) {
    const failure = state.failure;
    state.failure = null;
    return cfFailure(400, { code: failure.code, message: failure.message });
  }

  if (request.method === "GET" && path === "/zones") {
    const accountId = url.searchParams.get("account.id");
    if (!accountId) return cfFailure(400, { code: 9109, message: "Required parameter missing: account.id" });
    const page = Number(url.searchParams.get("page") ?? "1");
    const perPage = Number(url.searchParams.get("per_page") ?? "50");
    const start = (page - 1) * perPage;
    const slice = state.zones.slice(start, start + perPage);
    return cf(
      slice.map((zone) => ({ id: zone.id, name: zone.name, status: "active" })),
      {
        page,
        per_page: perPage,
        count: slice.length,
        total_count: state.zones.length,
        total_pages: Math.max(1, Math.ceil(state.zones.length / perPage)),
      },
    );
  }

  const destinations = path.match(/^\/accounts\/([^/]+)\/email\/routing\/addresses$/);
  if (destinations) {
    if (request.method === "GET") {
      return cf(state.destinations.map((destination) => ({
        email: destination.email,
        verified: destination.verified ? "2020-01-01T00:00:00Z" : null,
      })));
    }
    if (request.method === "POST") {
      const body = (await request.json()) as { email?: string };
      const email = (body.email ?? "").toLowerCase();
      const existing = state.destinations.find((destination) => destination.email === email);
      if (existing) return cfFailure(409, { code: 2002, message: "Destination already exists" });
      state.destinations.push({ email, verified: false });
      return cf({ email, verified: null });
    }
  }

  const settings = path.match(/^\/zones\/([^/]+)\/email\/routing$/);
  if (settings && request.method === "GET") {
    const zone = state.zones.find((candidate) => candidate.id === settings[1]);
    if (!zone) return cfFailure(404, { code: 7003, message: "Zone not found" });
    return cf({
      id: `routing-${zone.id}`,
      tag: `routing-${zone.id}`,
      name: zone.name,
      enabled: zone.routing.enabled,
      status: zone.routing.status,
      skip_wizard: true,
    });
  }

  const routing = path.match(/^\/zones\/([^/]+)\/email\/routing\/dns$/);
  if (routing) {
    const zone = state.zones.find((candidate) => candidate.id === routing[1]);
    if (!zone) return cfFailure(404, { code: 7003, message: "Zone not found" });
    if (request.method === "GET") return cf(routingDnsRecords(zone));
    if (request.method === "POST") return enableRouting(zone);
    if (request.method === "DELETE") return disableRouting(zone);
  }

  const dnsOne = path.match(/^\/zones\/([^/]+)\/dns_records\/([^/]+)$/);
  if (dnsOne) {
    const zone = state.zones.find((candidate) => candidate.id === dnsOne[1]);
    if (!zone) return cfFailure(404, { code: 7003, message: "Zone not found" });
    const record = zone.records.find((candidate) => candidate.id === dnsOne[2]);
    if (!record) return cfFailure(404, { code: 81044, message: "DNS record not found" });
    if (request.method === "DELETE") {
      zone.records = zone.records.filter((candidate) => candidate.id !== record.id);
      return cf({ id: record.id });
    }
    if (request.method === "PATCH") return patchDns(record, request);
  }

  const dnsList = path.match(/^\/zones\/([^/]+)\/dns_records$/);
  if (dnsList) {
    const zone = state.zones.find((candidate) => candidate.id === dnsList[1]);
    if (!zone) return cfFailure(404, { code: 7003, message: "Zone not found" });
    if (request.method === "GET") return cf(zone.records.map(publicDns), { page: 1, per_page: 100, total_pages: 1, count: zone.records.length, total_count: zone.records.length });
    if (request.method === "POST") return createDns(zone, request);
  }

  const catchAll = path.match(/^\/zones\/([^/]+)\/email\/routing\/rules\/catch_all$/);
  if (catchAll) {
    const zone = state.zones.find((candidate) => candidate.id === catchAll[1]);
    if (!zone) return cfFailure(404, { code: 7003, message: "Zone not found" });
    if (request.method === "GET") {
      if (!zone.catchAll) return cfFailure(404, { code: 1004, message: "Catch-all rule not found" });
      return cf(zone.catchAll);
    }
    if (request.method === "PUT") return putCatchAll(zone, request);
  }

  return cfFailure(404, { code: 7003, message: `No fake Cloudflare route for ${request.method} ${path}` });
}

function publicDns(record: FakeDnsRecord) {
  return {
    id: record.id,
    type: record.type,
    name: record.name,
    content: record.content,
    ttl: record.ttl,
    ...(record.priority === undefined ? {} : { priority: record.priority }),
  };
}

async function createDns(zone: Zone, request: Request): Promise<Response> {
  const body = (await request.json()) as {
    type: string;
    name: string;
    content: string;
    ttl?: number;
    priority?: number;
    proxied?: boolean;
  };
  const record: FakeDnsRecord = {
    id: recordId(),
    type: body.type,
    name: body.name,
    content: body.content,
    ttl: body.ttl ?? 1,
    locked: false,
    managedByEmailRouting: false,
    ...(body.priority === undefined ? {} : { priority: body.priority }),
    ...(body.proxied === undefined ? {} : { proxied: body.proxied }),
  };
  zone.records.push(record);
  return cf(publicDns(record));
}

async function patchDns(record: FakeDnsRecord, request: Request): Promise<Response> {
  const body = (await request.json()) as { content?: string };
  if (typeof body.content === "string") record.content = body.content;
  return cf(publicDns(record));
}

async function putCatchAll(zone: Zone, request: Request): Promise<Response> {
  const body = (await request.json()) as FakeCatchAll;
  zone.catchAll = {
    enabled: body.enabled,
    name: body.name,
    matchers: body.matchers,
    actions: body.actions,
  };
  return cf(zone.catchAll);
}
