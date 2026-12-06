const API = "https://api.resend.com";

/** A Resend API call failed. `message` is the provider's own wording. */
export class ResendError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ResendError";
  }
}

/** Resend refused to create a domain, for example because the account is at its limit. */
export class ResendRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResendRejected";
  }
}

export type ResendRecord = {
  name: string;
  type: string;
  value: string;
  status: string;
  priority?: number;
};

export type ResendDomain = {
  id: string;
  name: string;
  region: string;
  status: string;
  reason: string | null;
  records: ResendRecord[];
};

type DomainBody = {
  id: string;
  name: string;
  region: string;
  status: string;
  reason?: string | null;
  records?: {
    name: string;
    type: string;
    value: string;
    status: string;
    priority?: number;
  }[];
};

function asDomain(body: DomainBody): ResendDomain {
  return {
    id: body.id,
    name: body.name,
    region: body.region,
    status: body.status,
    reason: body.reason ?? null,
    records: (body.records ?? []).map((record) => ({
      name: record.name,
      type: record.type,
      value: record.value,
      status: record.status,
      ...(record.priority === undefined ? {} : { priority: record.priority }),
    })),
  };
}

async function resend<T>(apiKey: string, path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${apiKey}`);
  if (init.body) headers.set("content-type", "application/json");
  const res = await fetch(`${API}${path}`, { ...init, headers });
  const body = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!res.ok) {
    const message = body?.message ?? `Resend request failed (${res.status})`;
    if (res.status === 403 || res.status === 422) throw new ResendRejected(message);
    throw new ResendError(message, res.status);
  }
  return body as T;
}

/** Resend's list leaves out each domain's records; `findResendDomain` fetches them. */
export async function listResendDomains(apiKey: string): Promise<{ id: string; name: string }[]> {
  const body = await resend<{ data: DomainBody[] }>(apiKey, "/domains");
  return body.data.map((domain) => ({ id: domain.id, name: domain.name }));
}

export async function getResendDomain(apiKey: string, id: string): Promise<ResendDomain> {
  return asDomain(await resend<DomainBody>(apiKey, `/domains/${id}`));
}

export async function createResendDomain(apiKey: string, name: string, region: string): Promise<ResendDomain> {
  return asDomain(
    await resend<DomainBody>(apiKey, "/domains", {
      method: "POST",
      body: JSON.stringify({
        name,
        region,
        custom_return_path: "send",
        capabilities: { sending: "enabled", receiving: "disabled" },
      }),
    }),
  );
}

export async function deleteResendDomain(apiKey: string, id: string): Promise<void> {
  try {
    await resend(apiKey, `/domains/${id}`, { method: "DELETE" });
  } catch (error) {
    if (error instanceof ResendError && error.status === 404) return;
    throw error;
  }
}

export async function verifyResendDomain(apiKey: string, id: string): Promise<void> {
  await resend(apiKey, `/domains/${id}/verify`, { method: "POST" });
}

/** The domain with this name, with its records, or null when Resend does not have it. Changes nothing. */
export async function findResendDomain(apiKey: string, name: string): Promise<ResendDomain | null> {
  const listed = (await listResendDomains(apiKey)).find((domain) => domain.name === name);
  return listed ? getResendDomain(apiKey, listed.id) : null;
}

/** The domain with this name, created now when Resend does not have it yet. */
export async function ensureResendDomain(
  apiKey: string,
  name: string,
  region: string,
): Promise<{ domain: ResendDomain; created: boolean }> {
  const existing = await findResendDomain(apiKey, name);
  if (existing) return { domain: existing, created: false };
  return { domain: await createResendDomain(apiKey, name, region), created: true };
}
