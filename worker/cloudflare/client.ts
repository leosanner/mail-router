const API = "https://api.cloudflare.com/client/v4";

/** A Cloudflare API call failed. `message` is the provider's own wording. */
export class CloudflareError extends Error {
  constructor(message: string) {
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
    throw new CloudflareError(body?.errors?.[0]?.message ?? `Cloudflare request failed (${res.status})`);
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
