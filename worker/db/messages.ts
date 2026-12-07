import { and, count, desc, eq, inArray, isNotNull, sql, type InferSelectModel, type SQL } from "drizzle-orm";
import type { Db } from "./client";
import { messageAttachments, messageForwards, messages } from "./schema";

export type MessageRow = InferSelectModel<typeof messages>;
export type AttachmentRow = InferSelectModel<typeof messageAttachments>;
export type ForwardRow = InferSelectModel<typeof messageForwards>;

export type NewMessage = Omit<
  typeof messages.$inferInsert,
  "search" | "read" | "archived" | "hasAttachments" | "receivedAt"
>;
export type NewAttachment = Omit<typeof messageAttachments.$inferInsert, "messageId">;

/**
 * Saves a Message and its attachment rows. A Message whose Address (or, when Unmatched, whose
 * Domain and local part) already holds the same `Message-ID` is a duplicate: nothing is written.
 */
export async function insertMessage(
  db: Db,
  message: NewMessage,
  attachments: NewAttachment[],
): Promise<"stored" | "duplicate"> {
  const inserted = await db
    .insert(messages)
    .values({ ...message, hasAttachments: attachments.some((attachment) => !attachment.inline), receivedAt: new Date() })
    .onConflictDoNothing()
    .returning({ id: messages.id });
  if (inserted.length === 0) return "duplicate";
  if (attachments.length === 0) return "stored";
  try {
    await db.insert(messageAttachments).values(attachments.map((attachment) => ({ ...attachment, messageId: message.id })));
  } catch (error) {
    await db.delete(messages).where(eq(messages.id, message.id));
    throw error;
  }
  return "stored";
}

export type MessageFilters = {
  unmatched: boolean;
  domainId?: string;
  addressId?: string;
  unread?: boolean;
  archived: boolean;
  search?: string;
};

export type Cursor = { receivedAt: Date; id: string };

export function encodeCursor(row: Pick<MessageRow, "receivedAt" | "id">): string {
  return btoa(`${row.receivedAt.toISOString()}|${row.id}`).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export function decodeCursor(value: string): Cursor | null {
  try {
    const decoded = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
    const separator = decoded.indexOf("|");
    if (separator < 0) return null;
    const receivedAt = new Date(decoded.slice(0, separator));
    const id = decoded.slice(separator + 1);
    if (Number.isNaN(receivedAt.getTime()) || !id) return null;
    return { receivedAt, id };
  } catch {
    return null;
  }
}

/** Search words as a prefix query: `inv ali` finds "invoice" from "alice". */
function searchQuery(search: string): SQL | null {
  const words = search
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 10);
  if (words.length === 0) return null;
  const query = words.map((word) => `${word}:*`).join(" & ");
  return sql`${messages.search} @@ to_tsquery('simple', ${query})`;
}

/** One page of Messages, newest first. Rows only; bodies stay out of lists. */
export async function listMessages(db: Db, filters: MessageFilters, cursor: Cursor | null, limit: number) {
  const conditions: SQL[] = [eq(messages.unmatched, filters.unmatched), eq(messages.archived, filters.archived)];
  if (filters.domainId) conditions.push(eq(messages.domainId, filters.domainId));
  if (filters.addressId) conditions.push(eq(messages.addressId, filters.addressId));
  if (filters.unread) conditions.push(eq(messages.read, false));
  if (filters.search) {
    const query = searchQuery(filters.search);
    if (query) conditions.push(query);
  }
  if (cursor) {
    conditions.push(sql`(${messages.receivedAt}, ${messages.id}) < (${cursor.receivedAt.toISOString()}::timestamptz, ${cursor.id})`);
  }
  const rows = await db
    .select({
      id: messages.id,
      domainId: messages.domainId,
      addressId: messages.addressId,
      recipient: messages.recipient,
      unmatched: messages.unmatched,
      fromAddress: messages.fromAddress,
      fromName: messages.fromName,
      subject: messages.subject,
      snippet: messages.snippet,
      sentAt: messages.sentAt,
      receivedAt: messages.receivedAt,
      hasAttachments: messages.hasAttachments,
      read: messages.read,
      archived: messages.archived,
    })
    .from(messages)
    .where(and(...conditions))
    .orderBy(desc(messages.receivedAt), desc(messages.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return { rows: page, nextCursor: rows.length > limit && last ? encodeCursor(last) : null };
}

export async function findMessage(db: Db, id: string): Promise<MessageRow | null> {
  const [row] = await db.select().from(messages).where(eq(messages.id, id));
  return row ?? null;
}

export async function listAttachments(db: Db, messageId: string): Promise<AttachmentRow[]> {
  return db.select().from(messageAttachments).where(eq(messageAttachments.messageId, messageId)).orderBy(messageAttachments.filename);
}

export async function listForwards(db: Db, messageId: string): Promise<ForwardRow[]> {
  return db.select().from(messageForwards).where(eq(messageForwards.messageId, messageId)).orderBy(messageForwards.createdAt);
}

export async function recordForwards(
  db: Db,
  messageId: string,
  outcomes: { destination: string; outcome: ForwardRow["outcome"]; reason: string | null }[],
): Promise<void> {
  if (outcomes.length === 0) return;
  await db
    .insert(messageForwards)
    .values(outcomes.map((outcome) => ({ id: crypto.randomUUID(), messageId, ...outcome })));
}

export async function findAttachment(db: Db, messageId: string, attachmentId: string): Promise<AttachmentRow | null> {
  const [row] = await db
    .select()
    .from(messageAttachments)
    .where(and(eq(messageAttachments.messageId, messageId), eq(messageAttachments.id, attachmentId)));
  return row ?? null;
}

/** Marks one Message read, as opening it does. */
export async function markRead(db: Db, id: string): Promise<void> {
  await db.update(messages).set({ read: true }).where(and(eq(messages.id, id), eq(messages.read, false)));
}

/** Sets read and/or Archived on the given Messages; each flag is independent. Returns how many exist. */
export async function updateMessages(
  db: Db,
  ids: string[],
  state: { read?: boolean; archived?: boolean },
): Promise<number> {
  const rows = await db.update(messages).set(state).where(inArray(messages.id, ids)).returning({ id: messages.id });
  return rows.length;
}

/** Unread, non-Archived Messages per Address, and Unmatched messages per Domain. */
export async function unreadCounts(db: Db) {
  const unread = and(eq(messages.read, false), eq(messages.archived, false));
  const [byAddress, unmatchedByDomain] = await Promise.all([
    db
      .select({ addressId: messages.addressId, unread: count() })
      .from(messages)
      .where(and(unread, eq(messages.unmatched, false), isNotNull(messages.addressId)))
      .groupBy(messages.addressId),
    db
      .select({ domainId: messages.domainId, unread: count() })
      .from(messages)
      .where(and(unread, eq(messages.unmatched, true)))
      .groupBy(messages.domainId),
  ]);
  return {
    byAddress: new Map(byAddress.map((row) => [row.addressId!, row.unread])),
    unmatchedByDomain: new Map(unmatchedByDomain.map((row) => [row.domainId, row.unread])),
  };
}

/** Messages a Domain holds, Unmatched messages included. */
export async function countDomainMessages(db: Db, domainId: string): Promise<number> {
  const [row] = await db.select({ total: count() }).from(messages).where(eq(messages.domainId, domainId));
  return row?.total ?? 0;
}
