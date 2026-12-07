import { asc, eq, type InferSelectModel } from "drizzle-orm";
import type { Db } from "./client";
import { addressDestinations, forwardingDestinations } from "./schema";

export type ForwardingDestinationRow = InferSelectModel<typeof forwardingDestinations>;

export async function listForwardingDestinations(db: Db): Promise<ForwardingDestinationRow[]> {
  return db.select().from(forwardingDestinations).orderBy(asc(forwardingDestinations.email));
}

export async function findForwardingDestinationByEmail(db: Db, email: string): Promise<ForwardingDestinationRow | null> {
  const [row] = await db.select().from(forwardingDestinations).where(eq(forwardingDestinations.email, email));
  return row ?? null;
}

export async function findForwardingDestination(db: Db, id: string): Promise<ForwardingDestinationRow | null> {
  const [row] = await db.select().from(forwardingDestinations).where(eq(forwardingDestinations.id, id));
  return row ?? null;
}

export async function insertForwardingDestination(db: Db, email: string): Promise<ForwardingDestinationRow> {
  const [row] = await db
    .insert(forwardingDestinations)
    .values({ id: crypto.randomUUID(), email })
    .returning();
  if (!row) throw new Error("Forwarding destination insert returned no row");
  return row;
}

export async function listAddressDestinationIds(db: Db, addressId: string): Promise<string[]> {
  const rows = await db
    .select({ destinationId: addressDestinations.destinationId })
    .from(addressDestinations)
    .where(eq(addressDestinations.addressId, addressId));
  return rows.map((row) => row.destinationId);
}

export async function replaceAddressDestinations(db: Db, addressId: string, destinationIds: string[]): Promise<void> {
  await db.delete(addressDestinations).where(eq(addressDestinations.addressId, addressId));
  if (destinationIds.length === 0) return;
  await db.insert(addressDestinations).values(destinationIds.map((destinationId) => ({ addressId, destinationId })));
}

export async function deleteForwardingDestination(db: Db, id: string): Promise<boolean> {
  const rows = await db.delete(forwardingDestinations).where(eq(forwardingDestinations.id, id)).returning({ id: forwardingDestinations.id });
  return rows.length > 0;
}

/** The emails of the Forwarding destinations an Address copies inbound mail to. */
export async function listAddressDestinationEmails(db: Db, addressId: string): Promise<string[]> {
  const rows = await db
    .select({ email: forwardingDestinations.email })
    .from(addressDestinations)
    .innerJoin(forwardingDestinations, eq(forwardingDestinations.id, addressDestinations.destinationId))
    .where(eq(addressDestinations.addressId, addressId))
    .orderBy(asc(forwardingDestinations.email));
  return rows.map((row) => row.email);
}
