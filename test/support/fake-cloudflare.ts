/**
 * In-memory Cloudflare the Worker's outbound requests hit during tests.
 * Starts with zones only; later Domain setup tickets add DNS, Email Routing
 * and destination addresses. State is per test: call `resetFakeCloudflare`.
 */

export type FakeZone = { id: string; name: string };

type State = {
  zones: FakeZone[];
};

const state: State = { zones: [] };

export function resetFakeCloudflare() {
  state.zones = [];
}

export function seedZones(zones: FakeZone[]) {
  state.zones = zones.map((zone) => ({ ...zone }));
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

/** Handles `https://api.cloudflare.com/client/v4/...` the way the real API would for the seeded state. */
export function handleCloudflare(request: Request): Response {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/client\/v4/, "");

  if (!request.headers.get("authorization")?.startsWith("Bearer ")) {
    return cfFailure(403, { code: 10000, message: "Authentication error" });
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

  return cfFailure(404, { code: 7003, message: `No fake Cloudflare route for ${request.method} ${path}` });
}
