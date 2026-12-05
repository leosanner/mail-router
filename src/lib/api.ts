import { getAccessToken } from "./auth";

/** An /api error, carrying the HTTP status, the Worker's stable error code, and any named settings. */
export class ApiError extends Error {
  readonly settings: string[];

  constructor(
    readonly status: number,
    readonly code: string,
    settings: string[] = [],
  ) {
    super(`API request failed: ${status} ${code}`);
    this.name = "ApiError";
    this.settings = settings;
  }
}

/** Calls the Worker's /api with the session's JWT as a bearer token. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (init.body) headers.set("content-type", "application/json");

  const res = await fetch(`/api${path}`, { ...init, headers });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; settings?: unknown };
    const settings = Array.isArray(body.settings)
      ? body.settings.filter((setting): setting is string => typeof setting === "string")
      : [];
    throw new ApiError(res.status, body.error ?? "unknown_error", settings);
  }
  return (await res.json()) as T;
}
