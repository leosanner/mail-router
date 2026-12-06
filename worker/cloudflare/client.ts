const API = "https://api.cloudflare.com/client/v4";

/** A Cloudflare API call failed. `message` is the provider's own wording. */
export class CloudflareError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "CloudflareError";
  }
}

type CfEnvelope<T> = {
  success: boolean;
  errors?: { message?: string }[];
  result: T;
  result_info?: { total_pages?: number };
};

async function cf<T>(token: string, path: string, init: RequestInit = {}): Promise<CfEnvelope<T>> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  const res = await fetch(`${API}${path}`, { ...init, headers });
  const body = (await res.json().catch(() => null)) as CfEnvelope<T> | null;
  if (!body?.success) {
    throw new CloudflareError(body?.errors?.[0]?.message ?? `Cloudflare request failed (${res.status})`, res.status);
  }
  return body;
}

export type CloudflareZone = { id: string; name: string };

/** Every zone the token can see in the account, following Cloudflare's pages. */
export async function listZones(token: string, accountId: string): Promise<CloudflareZone[]> {
  const zones: CloudflareZone[] = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages) {
    const query = new URLSearchParams({ "account.id": accountId, per_page: "50", page: String(page) });
    const body = await cf<{ id: string; name: string }[]>(token, `/zones?${query}`);
    for (const zone of body.result) zones.push({ id: zone.id, name: zone.name });
    totalPages = body.result_info?.total_pages ?? 1;
    page += 1;
  }
  return zones;
}

export type EmailRoutingSettings = {
  enabled: boolean;
  status: "ready" | "unconfigured" | "misconfigured" | "misconfigured/locked" | "unlocked";
};

/** The zone's Email Routing settings. `/email/routing/dns` only lists the records it needs. */
export async function getEmailRouting(token: string, zoneId: string): Promise<EmailRoutingSettings> {
  const body = await cf<EmailRoutingSettings>(token, `/zones/${zoneId}/email/routing`);
  return { enabled: body.result.enabled, status: body.result.status };
}

export type CatchAllRule = {
  enabled: boolean;
  actions: { type: string; value: string[] }[];
};

/** The zone's catch-all rule, or null when Email Routing has none yet. */
export async function getCatchAll(token: string, zoneId: string): Promise<CatchAllRule | null> {
  try {
    const body = await cf<CatchAllRule>(token, `/zones/${zoneId}/email/routing/rules/catch_all`);
    return { enabled: body.result.enabled, actions: body.result.actions };
  } catch (error) {
    if (error instanceof CloudflareError && error.status === 404) return null;
    throw error;
  }
}

export async function enableEmailRouting(token: string, zoneId: string): Promise<void> {
  await cf(token, `/zones/${zoneId}/email/routing/dns`, { method: "POST" });
}

export async function disableEmailRouting(token: string, zoneId: string): Promise<void> {
  await cf(token, `/zones/${zoneId}/email/routing/dns`, { method: "DELETE" });
}

export type DnsRecord = {
  id: string;
  type: string;
  name: string;
  content: string;
  priority?: number;
};

type DnsResult = DnsRecord & { ttl?: number };

function asDnsRecord(record: DnsResult): DnsRecord {
  return {
    id: record.id,
    type: record.type,
    name: record.name,
    content: record.content,
    ...(record.priority === undefined ? {} : { priority: record.priority }),
  };
}

export async function listDnsRecords(token: string, zoneId: string): Promise<DnsRecord[]> {
  const body = await cf<DnsResult[]>(token, `/zones/${zoneId}/dns_records?per_page=100`);
  return body.result.map(asDnsRecord);
}

export async function createDnsRecord(
  token: string,
  zoneId: string,
  record: { type: string; name: string; content: string; priority?: number },
): Promise<DnsRecord> {
  const body = await cf<DnsResult>(token, `/zones/${zoneId}/dns_records`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...record, ttl: 1, proxied: false }),
  });
  return asDnsRecord(body.result);
}

export async function updateDnsRecord(token: string, zoneId: string, recordId: string, content: string): Promise<void> {
  await cf(token, `/zones/${zoneId}/dns_records/${recordId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content }),
  });
}

export async function deleteDnsRecord(token: string, zoneId: string, recordId: string): Promise<void> {
  await cf(token, `/zones/${zoneId}/dns_records/${recordId}`, { method: "DELETE" });
}

export type DestinationAddress = { email: string; verified: boolean };

/** Destination addresses on the account. `verified` is false until the Owner confirms Cloudflare's email. */
export async function listDestinationAddresses(token: string, accountId: string): Promise<DestinationAddress[]> {
  const destinations: DestinationAddress[] = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages) {
    const query = new URLSearchParams({ per_page: "50", page: String(page) });
    const body = await cf<{ email: string; verified: string | null }[]>(
      token,
      `/accounts/${accountId}/email/routing/addresses?${query}`,
    );
    for (const destination of body.result) {
      destinations.push({ email: destination.email.toLowerCase(), verified: destination.verified !== null });
    }
    totalPages = body.result_info?.total_pages ?? 1;
    page += 1;
  }
  return destinations;
}

export async function createDestinationAddress(token: string, accountId: string, email: string): Promise<void> {
  await cf(token, `/accounts/${accountId}/email/routing/addresses`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
}

/** Points the zone's catch-all rule at this Worker. Creates the rule when Email Routing has none. */
export async function disableCatchAll(token: string, zoneId: string, workerName: string): Promise<void> {
  await cf(token, `/zones/${zoneId}/email/routing/rules/catch_all`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Mail Router",
      enabled: false,
      matchers: [{ type: "all" }],
      actions: [{ type: "worker", value: [workerName] }],
    }),
  });
}

export async function setCatchAll(token: string, zoneId: string, workerName: string): Promise<void> {
  await cf(token, `/zones/${zoneId}/email/routing/rules/catch_all`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Mail Router",
      enabled: true,
      matchers: [{ type: "all" }],
      actions: [{ type: "worker", value: [workerName] }],
    }),
  });
}
