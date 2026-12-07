import type { Header } from "postal-mime";
import type { AuthenticationResults } from "./parse";

/** The authserv-id Cloudflare Email Routing stamps on the header it prepends. */
export const CLOUDFLARE_AUTHSERV_ID = "mx.cloudflare.net";

const UNAVAILABLE: AuthenticationResults = { spf: null, dkim: null, dmarc: null };

function withoutComments(value: string): string {
  let current = value;
  for (let previous = ""; previous !== current; ) {
    previous = current;
    current = current.replace(/\([^()]*\)/g, " ");
  }
  return current;
}

/**
 * Reads SPF, DKIM and DMARC from the first `Authentication-Results` header, the one Cloudflare
 * prepends. Any later header came with the email and could be forged, and so could a first one
 * from another authserv-id: then every verdict is unavailable (null).
 */
export function authenticationResults(headers: Header[]): AuthenticationResults {
  const first = headers.find((header) => header.key.toLowerCase() === "authentication-results");
  if (!first) return UNAVAILABLE;
  const [authserv = "", ...results] = withoutComments(first.value).split(";");
  if (authserv.trim().split(/\s+/)[0]?.toLowerCase() !== CLOUDFLARE_AUTHSERV_ID) return UNAVAILABLE;

  const verdicts: AuthenticationResults = { ...UNAVAILABLE };
  for (const result of results) {
    const match = result.trim().match(/^(spf|dkim|dmarc)\s*=\s*([a-z]+)/i);
    if (!match) continue;
    const method = match[1]!.toLowerCase() as keyof AuthenticationResults;
    verdicts[method] ??= match[2]!.toLowerCase();
  }
  return verdicts;
}
