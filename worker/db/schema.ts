import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** One row per Owner, keyed by their Neon Auth user id. */
export const ownerPreferences = pgTable(
  "owner_preferences",
  {
    userId: text("user_id").primaryKey(),
    language: text("language", { enum: ["en", "pt-BR"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("owner_preferences_language_check", sql`${table.language} in ('en', 'pt-BR')`)],
);
