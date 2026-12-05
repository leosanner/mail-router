import type { SendingView, SetupChange } from "../../shared/api-types";
import { createDnsRecord, updateDnsRecord, type DnsRecord } from "../cloudflare/client";
import type { ResendDomain, ResendRecord } from "../resend/client";

const PENDING = new Set(["not_started", "pending", "partially_verified", "temporary_failure"]);
const FAILED = new Set(["failed", "partially_failed"]);

export function sendingView(domain: ResendDomain | null, storedError: string | null): SendingView {
  if (!domain) return { status: "not_set_up", error: storedError, records: [] };
  const records = domain.records.map((record) => ({ name: record.name, type: record.type, status: record.status }));
  if (domain.status === "verified") return { status: "active", error: null, records };
  if (FAILED.has(domain.status)) return { status: "failed", error: domain.reason ?? storedError, records };
  if (PENDING.has(domain.status)) return { status: "pending", error: null, records };
  return { status: "pending", error: null, records };
}

function fqdn(zoneName: string, name: string): string {
  if (name === "@" || name === zoneName) return zoneName;
  return name.endsWith(`.${zoneName}`) ? name : `${name}.${zoneName}`;
}

function sensitive(name: string): boolean {
  return name === "send" || name === "resend._domainkey" || name.startsWith("send.") || name.startsWith("resend._domainkey");
}

/**
 * Sending before the Resend domain exists. Its records are only known once Resend creates it, so the
 * plan says it will be created, and asks now before anything already at `send` or `resend._domainkey`
 * is replaced, with the same ids the records get once they are known.
 */
export function planResendDomain(zoneName: string, dns: DnsRecord[]): SetupChange[] {
  const taken = dns.filter((record) => record.name === `send.${zoneName}` || record.name === `resend._domainkey.${zoneName}`);
  return [
    { id: "resend-domain", kind: "resend_domain", action: "create", requiresConfirmation: false },
    ...taken.map((record) => ({
      id: `resend:${record.type}:${record.name.slice(0, -(zoneName.length + 1))}`,
      kind: "resend" as const,
      action: "change" as const,
      requiresConfirmation: true,
      record: { type: record.type, name: record.name, content: record.content },
      dnsRecordId: record.id,
    })),
  ];
}

/** DNS steps for the records Resend returned, confirming conflicts at `send` and `resend._domainkey`. */
export function planResendRecords(zoneName: string, records: ResendRecord[], dns: DnsRecord[]): SetupChange[] {
  return records.map((record) => {
    const name = fqdn(zoneName, record.name);
    const existing = dns.find((candidate) => candidate.type === record.type && candidate.name === name);
    const described = { type: record.type, name, content: record.value };
    if (!existing) {
      return {
        id: `resend:${record.type}:${record.name}`,
        kind: "resend" as const,
        action: "create" as const,
        requiresConfirmation: false,
        record: described,
        priority: record.priority,
      };
    }
    if (existing.content === record.value) {
      return {
        id: `resend:${record.type}:${record.name}`,
        kind: "resend" as const,
        action: "keep" as const,
        requiresConfirmation: false,
        record: described,
      };
    }
    return {
      id: `resend:${record.type}:${record.name}`,
      kind: "resend" as const,
      action: "change" as const,
      requiresConfirmation: sensitive(record.name),
      record: { type: record.type, name, content: existing.content },
      desired: record.value,
      priority: record.priority,
      dnsRecordId: existing.id,
    };
  });
}

/** Writes the Resend records of a plan into DNS, exactly as Resend returned them. */
export async function applyResendRecords(token: string, zoneId: string, changes: SetupChange[]): Promise<void> {
  for (const change of changes) {
    if (change.kind !== "resend" || change.action === "keep" || !change.record) continue;
    if (change.action === "create") {
      await createDnsRecord(token, zoneId, {
        type: change.record.type,
        name: change.record.name,
        content: change.record.content,
        ...(change.priority === undefined ? {} : { priority: change.priority }),
      });
    }
    if (change.action === "change" && change.dnsRecordId && change.desired) {
      await updateDnsRecord(token, zoneId, change.dnsRecordId, change.desired);
    }
  }
}
