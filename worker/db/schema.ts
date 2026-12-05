import { sql } from "drizzle-orm";
import { boolean, check, pgTable, text, timestamp } from "drizzle-orm/pg-core";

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

/**
 * A Domain the Owner added. Provider ids and the "created by Mail Router" flags
 * stay empty until Domain setup runs; removal later undoes only those flags.
 */
export const domains = pgTable("domains", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  cloudflareZoneId: text("cloudflare_zone_id").notNull().unique(),
  resendDomainId: text("resend_domain_id"),
  sendingRequested: boolean("sending_requested").notNull().default(false),
  lastSendingError: text("last_sending_error"),
  rejectUnmatched: boolean("reject_unmatched").notNull().default(false),
  emailRoutingEnabledByMailRouter: boolean("email_routing_enabled_by_mail_router").notNull().default(false),
  resendDomainCreatedByMailRouter: boolean("resend_domain_created_by_mail_router").notNull().default(false),
  dmarcRecordId: text("dmarc_record_id"),
  catchAllReplaced: boolean("catch_all_replaced").notNull().default(false),
  catchAllSetByMailRouter: boolean("catch_all_set_by_mail_router").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
