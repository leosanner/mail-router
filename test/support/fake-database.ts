/**
 * Fault injection for the test database: SQL sent through the Neon HTTP proxy that matches a
 * pattern fails, the way a Neon outage or a lost connection would. Call `resetDatabaseFaults` first.
 */
const state: { patterns: RegExp[] } = { patterns: [] };

export function resetDatabaseFaults() {
  state.patterns = [];
}

/** Every query whose SQL matches fails until the faults are reset. */
export function failQueries(pattern: RegExp) {
  state.patterns.push(pattern);
}

/** A failure response for a matching query, or null to let it through. */
export function injectedFailure(body: string): Response | null {
  let sql = body;
  try {
    const parsed = JSON.parse(body) as { query?: string; queries?: { query: string }[] };
    sql = [parsed.query ?? "", ...(parsed.queries ?? []).map((query) => query.query)].join("\n");
  } catch {
    // Not JSON: match the body as it is.
  }
  if (!state.patterns.some((pattern) => pattern.test(sql))) return null;
  return Response.json({ message: "injected database failure", code: "08006" }, { status: 500 });
}
