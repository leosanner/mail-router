import { sql } from "drizzle-orm";
import { boolean, check, pgTable, primaryKey, text, timestamp, unique } from "drizzle-orm/pg-core";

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

/** A mailbox on a Domain. The local part is stored lower-cased and never changes. */
export const addresses = pgTable(
  "addresses",
  {
    id: text("id").primaryKey(),
    domainId: text("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    localPart: text("local_part").notNull(),
    displayName: text("display_name").notNull().default(""),
    signature: text("signature").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("addresses_domain_local_part").on(table.domainId, table.localPart)],
);

/** A Forwarding destination on the shared list. The Cloudflare address is matched by email. */
export const forwardingDestinations = pgTable("forwarding_destinations", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Which Verified destinations an Address copies inbound mail to. */
export const addressDestinations = pgTable(
  "address_destinations",
  {
    addressId: text("address_id")
      .notNull()
      .references(() => addresses.id, { onDelete: "cascade" }),
    destinationId: text("destination_id")
      .notNull()
      .references(() => forwardingDestinations.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.addressId, table.destinationId] })],
);
