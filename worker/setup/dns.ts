import type { SetupChange } from "../../shared/api-types";
import { createDnsRecord, deleteDnsRecord, updateDnsRecord, type DnsRecord } from "../cloudflare/client";

const CLOUDFLARE_MX = new Set(["route1.mx.cloudflare.net", "route2.mx.cloudflare.net", "route3.mx.cloudflare.net"]);
const CLOUDFLARE_SPF_INCLUDE = "include:_spf.mx.cloudflare.net";

function isRoot(name: string, zoneName: string): boolean {
  return name === zoneName || name === "@" || name === `${zoneName}.`;
}

/** Inserts Cloudflare's SPF include after `v=spf1`, leaving every other mechanism in place. */
export function mergeSpf(current: string): string {
  const parts = current.trim().split(/\s+/);
  if (parts.some((part) => part.toLowerCase() === CLOUDFLARE_SPF_INCLUDE)) return current;
  if (parts[0]?.toLowerCase() !== "v=spf1") return `v=spf1 ${CLOUDFLARE_SPF_INCLUDE} ${current}`;
  const [version, ...rest] = parts;
  return [version, CLOUDFLARE_SPF_INCLUDE, ...rest].join(" ");
}

/**
 * DNS changes for Receiving: foreign root MX must go, an existing SPF record is
 * edited rather than replaced, and DMARC `p=none` is added only when absent.
 */
export function planDns(zoneName: string, records: DnsRecord[]): SetupChange[] {
  const changes: SetupChange[] = [];

  for (const mx of records.filter((record) => record.type === "MX" && isRoot(record.name, zoneName))) {
    const alreadyCloudflare = CLOUDFLARE_MX.has(mx.content);
    changes.push({
      id: `dns:${mx.id}`,
      kind: "dns",
      action: alreadyCloudflare ? "keep" : "delete",
      requiresConfirmation: !alreadyCloudflare,
      record: { type: "MX", name: zoneName, content: mx.content },
    });
  }

  const spf = records.find(
    (record) => record.type === "TXT" && isRoot(record.name, zoneName) && record.content.toLowerCase().includes("v=spf1"),
  );
  if (spf) {
    const alreadyIncludes = spf.content.toLowerCase().includes(CLOUDFLARE_SPF_INCLUDE);
    changes.push({
      id: `dns:${spf.id}`,
      kind: "dns",
      action: alreadyIncludes ? "keep" : "change",
      requiresConfirmation: !alreadyIncludes,
      record: { type: "TXT", name: zoneName, content: spf.content },
    });
  }

  const dmarcName = `_dmarc.${zoneName}`;
  const dmarc = records.find((record) => record.type === "TXT" && (record.name === dmarcName || record.name === "_dmarc"));
  changes.push(
    dmarc
      ? {
          id: "dmarc",
          kind: "dmarc",
          action: "keep",
          requiresConfirmation: false,
          record: { type: "TXT", name: dmarcName, content: dmarc.content },
        }
      : { id: "dmarc", kind: "dmarc", action: "create", requiresConfirmation: false },
  );

  return changes;
}

/** Applies the DNS steps of a plan. Returns the id of a DMARC record this call created. */
export async function applyDnsChanges(
  token: string,
  zoneId: string,
  zoneName: string,
  changes: SetupChange[],
): Promise<string | null> {
  let createdDmarc: string | null = null;
  for (const change of changes) {
    if (change.kind === "dns" && change.action === "delete") {
      await deleteDnsRecord(token, zoneId, change.id.slice("dns:".length));
    }
    if (change.kind === "dns" && change.action === "change" && change.record) {
      await updateDnsRecord(token, zoneId, change.id.slice("dns:".length), mergeSpf(change.record.content));
    }
    if (change.kind === "dmarc" && change.action === "create") {
      const created = await createDnsRecord(token, zoneId, {
        type: "TXT",
        name: `_dmarc.${zoneName}`,
        content: "v=DMARC1; p=none",
      });
      createdDmarc = created.id;
    }
  }
  return createdDmarc;
}
