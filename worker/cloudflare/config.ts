import type { Bindings } from "../env";

export type CloudflareSettings = { token: string; accountId: string };

/** The Cloudflare settings Domain routes need, or the names of the ones still missing. */
export function cloudflareSettings(env: Bindings): CloudflareSettings | { missing: string[] } {
  const token = env.CLOUDFLARE_API_TOKEN?.trim() ?? "";
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? "";
  const missing = [
    token ? null : "CLOUDFLARE_API_TOKEN",
    accountId ? null : "CLOUDFLARE_ACCOUNT_ID",
  ].filter((name): name is string => name !== null);
  if (missing.length > 0) return { missing };
  return { token, accountId };
}
