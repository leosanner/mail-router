import { getAccessToken } from "./auth";

/** An /api error, carrying the HTTP status, the Worker's stable error code, and any named settings. */
export class ApiError extends Error {
  readonly settings: string[];
  /** Provider wording, when the Worker sent one. */
  readonly detail: string | null;

  constructor(
    readonly status: number,
    readonly code: string,
    settings: string[] = [],
    detail: string | null = null,
  ) {
    super(`API request failed: ${status} ${code}`);
    this.name = "ApiError";
    this.settings = settings;
    this.detail = detail;
  }
}

/** Fetches a file from the Worker's /api as the signed-in Owner (files are never public). */
export async function apiBlob(path: string): Promise<Blob> {
  const token = await getAccessToken();
  const headers = new Headers();
  if (token) headers.set("authorization", `Bearer ${token}`);
  const res = await fetch(`/api${path}`, { headers });
  if (!res.ok) throw new ApiError(res.status, "file_unavailable");
  return res.blob();
}

/** Calls the Worker's /api with the session's JWT as a bearer token. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  if (init.body) headers.set("content-type", "application/json");

  const res = await fetch(`/api${path}`, { ...init, headers });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; settings?: unknown; message?: unknown };
    const settings = Array.isArray(body.settings)
      ? body.settings.filter((setting): setting is string => typeof setting === "string")
      : [];
    const detail = typeof body.message === "string" ? body.message : null;
    throw new ApiError(res.status, body.error ?? "unknown_error", settings, detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
