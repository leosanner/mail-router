import type { RemovalChange } from "../../shared/api-types";
import { CloudflareError, deleteDnsRecord, disableCatchAll, disableEmailRouting } from "../cloudflare/client";
import { deleteDomain, type DomainRow } from "../db/domains";
import type { Db } from "../db/client";
import type { Bindings } from "../env";
import { deleteResendDomain } from "../resend/client";
import { SettingsMissing, resendSettings } from "../resend/config";
import { deletePrefix } from "../inbound/bucket";
import { domainPrefix } from "../inbound/store";
import { emailWorkerName } from "./receiving";

/** What removal will undo. Leave means Mail Router did not create it, so it stays. */
export function planRemoval(domain: DomainRow): RemovalChange[] {
  const routing = domain.emailRoutingEnabledByMailRouter;
  return [
    { kind: "email_routing", action: routing ? "disable" : "leave" },
    { kind: "catch_all", action: !routing && domain.catchAllSetByMailRouter ? "disable" : "leave" },
    { kind: "resend", action: domain.resendDomainCreatedByMailRouter ? "delete" : "leave" },
    { kind: "dmarc", action: domain.dmarcRecordId ? "delete" : "leave" },
  ];
}

/**
 * Undoes what Mail Router created, then deletes the Domain with its Messages and every file they
 * have in R2. A provider error leaves the Domain in place. Files go before the rows (so a failed
 * removal can be run again) and once more after them, for mail stored while removal ran.
 */
export async function applyRemoval(db: Db, env: Bindings, token: string, domain: DomainRow): Promise<void> {
  if (domain.emailRoutingEnabledByMailRouter) {
    await disableEmailRouting(token, domain.cloudflareZoneId);
  } else if (domain.catchAllSetByMailRouter) {
    await disableCatchAll(token, domain.cloudflareZoneId, emailWorkerName(env));
  }
  if (domain.dmarcRecordId) {
    try {
      await deleteDnsRecord(token, domain.cloudflareZoneId, domain.dmarcRecordId);
    } catch (error) {
      if (!(error instanceof CloudflareError) || error.status !== 404) throw error;
    }
  }
  if (domain.resendDomainCreatedByMailRouter && domain.resendDomainId) {
    const resend = resendSettings(env);
    if ("missing" in resend) throw new SettingsMissing(resend.missing);
    await deleteResendDomain(resend.apiKey, domain.resendDomainId);
  }
  await deletePrefix(env.MAIL_BUCKET, domainPrefix(domain.id));
  await deleteDomain(db, domain.id);
  await deletePrefix(env.MAIL_BUCKET, domainPrefix(domain.id));
}
