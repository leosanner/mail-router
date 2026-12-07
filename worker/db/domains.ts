import { asc, eq, sql, type InferSelectModel } from "drizzle-orm";
import type { Db } from "./client";
import { domains } from "./schema";

export type DomainRow = InferSelectModel<typeof domains>;

/** Zone ids that are already Domains, so the zone list can mark them. */
export async function domainZoneIds(db: Db): Promise<Set<string>> {
  const rows = await db.select({ zoneId: domains.cloudflareZoneId }).from(domains);
  return new Set(rows.map((row) => row.zoneId));
}

export async function listDomains(db: Db): Promise<DomainRow[]> {
  return db.select().from(domains).orderBy(asc(domains.name));
}

export async function deleteDomain(db: Db, id: string): Promise<void> {
  await db.delete(domains).where(eq(domains.id, id));
}

export async function findDomain(db: Db, id: string): Promise<DomainRow | null> {
  const [row] = await db.select().from(domains).where(eq(domains.id, id));
  return row ?? null;
}

export async function findDomainByZoneId(db: Db, zoneId: string): Promise<DomainRow | null> {
  const [row] = await db.select().from(domains).where(eq(domains.cloudflareZoneId, zoneId));
  return row ?? null;
}

/** Records a Domain for a zone. Does not talk to Cloudflare or Resend. */
export async function insertDomain(
  db: Db,
  input: { name: string; zoneId: string; sendingRequested: boolean },
): Promise<DomainRow> {
  const [row] = await db
    .insert(domains)
    .values({
      id: crypto.randomUUID(),
      name: input.name,
      cloudflareZoneId: input.zoneId,
      sendingRequested: input.sendingRequested,
    })
    .returning();
  return row;
}

export async function recordEmailRoutingEnabled(db: Db, id: string): Promise<void> {
  await db
    .update(domains)
    .set({ emailRoutingEnabledByMailRouter: true, updatedAt: sql`now()` })
    .where(eq(domains.id, id));
}

export async function recordResendDomain(db: Db, id: string, resendDomainId: string, created: boolean): Promise<void> {
  await db
    .update(domains)
    .set({
      resendDomainId,
      ...(created ? { resendDomainCreatedByMailRouter: true } : {}),
      lastSendingError: null,
      updatedAt: sql`now()`,
    })
    .where(eq(domains.id, id));
}

export async function recordRejectUnmatched(db: Db, id: string, rejectUnmatched: boolean): Promise<void> {
  await db.update(domains).set({ rejectUnmatched, updatedAt: sql`now()` }).where(eq(domains.id, id));
}

export async function recordSendingRequested(db: Db, id: string): Promise<void> {
  await db.update(domains).set({ sendingRequested: true, updatedAt: sql`now()` }).where(eq(domains.id, id));
}

export async function recordSendingError(db: Db, id: string, message: string): Promise<void> {
  await db.update(domains).set({ lastSendingError: message, updatedAt: sql`now()` }).where(eq(domains.id, id));
}

export async function recordDmarcCreated(db: Db, id: string, recordId: string): Promise<void> {
  await db.update(domains).set({ dmarcRecordId: recordId, updatedAt: sql`now()` }).where(eq(domains.id, id));
}

export async function recordCatchAllReplaced(db: Db, id: string): Promise<void> {
  await db.update(domains).set({ catchAllReplaced: true, updatedAt: sql`now()` }).where(eq(domains.id, id));
}

export async function recordCatchAllSet(db: Db, id: string): Promise<void> {
  await db
    .update(domains)
    .set({ catchAllSetByMailRouter: true, updatedAt: sql`now()` })
    .where(eq(domains.id, id));
}

/** The Domain whose name is exactly this (lower-cased) domain, as the inbound handler resolves recipients. */
export async function findDomainByName(db: Db, name: string): Promise<DomainRow | null> {
  const [row] = await db.select().from(domains).where(eq(domains.name, name.toLowerCase()));
  return row ?? null;
}
