/**
 * In-memory Resend the Worker's outbound requests hit during tests.
 * Call `resetFakeResend` before each test.
 */

export type FakeResendRecord = {
  record: string;
  name: string;
  type: string;
  value: string;
  status: string;
  ttl: string;
  priority?: number;
};

export type FakeResendDomain = {
  id: string;
  name: string;
  region: string;
  status: string;
  records: FakeResendRecord[];
  reason: string | null;
  verifyCalls: number;
  returnPath: string | null;
  capabilities: { sending?: string; receiving?: string } | null;
};

const state: { domains: FakeResendDomain[]; createError: string | null } = { domains: [], createError: null };

export function resetFakeResend() {
  state.domains = [];
  state.createError = null;
}

/** The next domain create fails once, for example with Resend's domain limit. */
export function failNextResendCreate(message: string) {
  state.createError = message;
}

export function seedResendDomain(input: { name: string; region: string; status?: string; reason?: string }) {
  state.domains.push({
    id: crypto.randomUUID(),
    name: input.name,
    region: input.region,
    status: input.status ?? "not_started",
    records: standardRecords(input.region),
    reason: input.reason ?? null,
    verifyCalls: 0,
    returnPath: null,
    capabilities: null,
  });
}

export function setResendDomain(name: string, patch: { status?: string; reason?: string | null }) {
  const domain = state.domains.find((candidate) => candidate.name === name);
  if (!domain) throw new Error(`Test seeded no Resend domain ${name}`);
  if (patch.status) {
    domain.status = patch.status;
    for (const record of domain.records) record.status = patch.status === "verified" ? "verified" : patch.status;
  }
  if (patch.reason !== undefined) domain.reason = patch.reason;
}

export function resendSnapshot() {
  return state.domains.map((domain) => ({
    id: domain.id,
    name: domain.name,
    region: domain.region,
    status: domain.status,
    verifyCalls: domain.verifyCalls,
    returnPath: domain.returnPath,
    capabilities: domain.capabilities,
    records: domain.records.map((record) => ({ ...record })),
  }));
}

function standardRecords(region: string): FakeResendRecord[] {
  return [
    {
      record: "DKIM",
      name: "resend._domainkey",
      type: "TXT",
      value: "p=resend-dkim",
      status: "not_started",
      ttl: "Auto",
    },
    {
      record: "SPF",
      name: "send",
      type: "MX",
      value: `feedback-smtp.${region}.amazonses.com`,
      status: "not_started",
      ttl: "Auto",
      priority: 10,
    },
    {
      record: "SPF",
      name: "send",
      type: "TXT",
      value: "v=spf1 include:amazonses.com ~all",
      status: "not_started",
      ttl: "Auto",
    },
    {
      record: "Tracking",
      name: "links",
      type: "CNAME",
      value: "links1.resend-dns.com",
      status: "not_started",
      ttl: "Auto",
    },
  ];
}

function domainJson(domain: FakeResendDomain) {
  return {
    id: domain.id,
    name: domain.name,
    region: domain.region,
    status: domain.status,
    reason: domain.reason,
    capabilities: { sending: "enabled", receiving: "disabled" },
    records: domain.records,
  };
}

/** Handles `https://api.resend.com/...`. */
export async function handleResend(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!request.headers.get("authorization")?.startsWith("Bearer ")) {
    return Response.json({ message: "Missing API key" }, { status: 401 });
  }

  if (request.method === "GET" && path === "/domains") {
    // Like Resend's list endpoint: no `records`; only GET /domains/{id} has them.
    return Response.json({
      object: "list",
      has_more: false,
      data: state.domains.map(({ id, name, region, status }) => ({ id, name, region, status })),
    });
  }

  if (request.method === "POST" && path === "/domains") {
    if (state.createError) {
      const message = state.createError;
      state.createError = null;
      return Response.json({ statusCode: 403, message, name: "validation_error" }, { status: 403 });
    }
    const body = (await request.json()) as {
      name: string;
      region?: string;
      custom_return_path?: string;
      capabilities?: { sending?: string; receiving?: string };
    };
    const existing = state.domains.find((domain) => domain.name === body.name);
    if (existing) return Response.json({ message: "Domain already exists" }, { status: 409 });
    const region = body.region ?? "us-east-1";
    const created: FakeResendDomain = {
      id: crypto.randomUUID(),
      name: body.name,
      region,
      status: "not_started",
      records: standardRecords(region),
      reason: null,
      verifyCalls: 0,
      returnPath: body.custom_return_path ?? null,
      capabilities: body.capabilities ?? null,
    };
    state.domains.push(created);
    return Response.json(domainJson(created));
  }

  const one = path.match(/^\/domains\/([^/]+)$/);
  if (one && request.method === "GET") {
    const domain = state.domains.find((candidate) => candidate.id === one[1]);
    if (!domain) return Response.json({ message: "Domain not found" }, { status: 404 });
    return Response.json(domainJson(domain));
  }

  const verify = path.match(/^\/domains\/([^/]+)\/verify$/);
  if (verify && request.method === "POST") {
    const domain = state.domains.find((candidate) => candidate.id === verify[1]);
    if (!domain) return Response.json({ message: "Domain not found" }, { status: 404 });
    domain.verifyCalls += 1;
    if (domain.status === "not_started") domain.status = "pending";
    return Response.json({ id: domain.id });
  }

  const remove = path.match(/^\/domains\/([^/]+)$/);
  if (remove && request.method === "DELETE") {
    state.domains = state.domains.filter((domain) => domain.id !== remove[1]);
    return Response.json({ deleted: true });
  }

  return Response.json({ message: `No fake Resend route for ${request.method} ${path}` }, { status: 404 });
}
