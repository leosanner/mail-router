import { and, asc, eq, sql, type InferSelectModel } from "drizzle-orm";
import type { Db } from "./client";
import { addresses } from "./schema";

export class AddressExists extends Error {}

function uniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && error.code === "23505") return true;
  return "cause" in error && uniqueViolation(error.cause);
}

export type AddressRow = InferSelectModel<typeof addresses>;

export async function listAddresses(db: Db, domainId: string): Promise<AddressRow[]> {
  return db.select().from(addresses).where(eq(addresses.domainId, domainId)).orderBy(asc(addresses.localPart));
}

export async function insertAddress(
  db: Db,
  input: { domainId: string; localPart: string; displayName: string },
): Promise<AddressRow> {
  try {
    const [row] = await db
      .insert(addresses)
      .values({
        id: crypto.randomUUID(),
        domainId: input.domainId,
        localPart: input.localPart,
        displayName: input.displayName,
      })
      .returning();
    if (!row) throw new Error("Address insert returned no row");
    return row;
  } catch (error) {
    if (uniqueViolation(error)) throw new AddressExists();
    throw error;
  }
}

export async function findAddress(db: Db, id: string): Promise<AddressRow | null> {
  const [row] = await db.select().from(addresses).where(eq(addresses.id, id));
  return row ?? null;
}

export async function updateAddress(
  db: Db,
  id: string,
  input: { displayName: string; signature: string },
): Promise<AddressRow | null> {
  const [row] = await db
    .update(addresses)
    .set({ displayName: input.displayName, signature: input.signature, updatedAt: sql`now()` })
    .where(eq(addresses.id, id))
    .returning();
  return row ?? null;
}

export async function deleteAddress(db: Db, id: string): Promise<boolean> {
  const rows = await db.delete(addresses).where(eq(addresses.id, id)).returning({ id: addresses.id });
  return rows.length > 0;
}

export async function findAddressByLocalPart(db: Db, domainId: string, localPart: string): Promise<AddressRow | null> {
  const [row] = await db
    .select()
    .from(addresses)
    .where(and(eq(addresses.domainId, domainId), eq(addresses.localPart, localPart)));
  return row ?? null;
}

/** Every Address of every Domain, by local part. */
export async function listAllAddresses(db: Db): Promise<AddressRow[]> {
  return db.select().from(addresses).orderBy(asc(addresses.localPart));
}
