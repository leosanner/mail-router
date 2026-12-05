import { eq, sql } from "drizzle-orm";
import type { Preferences } from "../../shared/api-types";
import type { Language } from "../../shared/language";
import type { Db } from "./client";
import { ownerPreferences } from "./schema";

export async function getPreferences(db: Db, ownerId: string): Promise<Preferences> {
  const [row] = await db
    .select({ language: ownerPreferences.language })
    .from(ownerPreferences)
    .where(eq(ownerPreferences.userId, ownerId));
  return { language: row?.language ?? null };
}

export async function saveLanguage(db: Db, ownerId: string, language: Language): Promise<Preferences> {
  const [row] = await db
    .insert(ownerPreferences)
    .values({ userId: ownerId, language })
    .onConflictDoUpdate({
      target: ownerPreferences.userId,
      set: { language, updatedAt: sql`now()` },
    })
    .returning({ language: ownerPreferences.language });
  return { language: row.language };
}
