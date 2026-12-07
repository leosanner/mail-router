import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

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

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

/** A mailbox as a header names it: `{ address, name }`. */
export type MailboxJson = { address: string; name: string };

/**
 * An inbound Message: one row per recipient Address (or Unmatched recipient). Files live in
 * R2 under `domains/<domainId>/messages/<id>/`; the row is written after them. Removing the
 * Address keeps the row (address_id becomes null); removing the Domain deletes it.
 * SPF, DKIM and DMARC are the raw result words Cloudflare recorded, or null when unavailable.
 */
export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    domainId: text("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    addressId: text("address_id").references(() => addresses.id, { onDelete: "set null" }),
    recipient: text("recipient").notNull(),
    recipientLocalPart: text("recipient_local_part").notNull(),
    unmatched: boolean("unmatched").notNull().default(false),
    messageIdHeader: text("message_id_header"),
    inReplyTo: text("in_reply_to"),
    references: text("references"),
    fromAddress: text("from_address").notNull().default(""),
    fromName: text("from_name").notNull().default(""),
    to: jsonb("to").$type<MailboxJson[]>().notNull().default([]),
    cc: jsonb("cc").$type<MailboxJson[]>().notNull().default([]),
    replyTo: jsonb("reply_to").$type<MailboxJson[]>().notNull().default([]),
    subject: text("subject").notNull().default(""),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    textBody: text("text_body").notNull().default(""),
    snippet: text("snippet").notNull().default(""),
    hasHtml: boolean("has_html").notNull().default(false),
    hasAttachments: boolean("has_attachments").notNull().default(false),
    rawSize: integer("raw_size").notNull().default(0),
    rawKey: text("raw_key").notNull(),
    htmlKey: text("html_key"),
    read: boolean("read").notNull().default(false),
    archived: boolean("archived").notNull().default(false),
    spf: text("spf"),
    dkim: text("dkim"),
    dmarc: text("dmarc"),
    search: tsvector("search")
      .notNull()
      .generatedAlwaysAs(
        sql`setweight(to_tsvector('simple'::regconfig, coalesce(from_name, '') || ' ' || coalesce(from_address, '') || ' ' || translate(coalesce(from_address, ''), '@.', '  ')), 'A') || setweight(to_tsvector('simple'::regconfig, coalesce(subject, '')), 'B') || setweight(to_tsvector('simple'::regconfig, coalesce(text_body, '')), 'C')`,
      ),
  },
  (table) => [
    unique("messages_address_message_id").on(table.addressId, table.messageIdHeader),
    uniqueIndex("messages_unmatched_message_id")
      .on(table.domainId, table.recipientLocalPart, table.messageIdHeader)
      .where(sql`${table.unmatched}`),
    index("messages_received").on(table.receivedAt.desc(), table.id.desc()),
    index("messages_domain").on(table.domainId),
    index("messages_address").on(table.addressId),
    index("messages_search").using("gin", table.search),
  ],
);

/** A file that arrived with a Message, inline (`cid:`) parts included. */
export const messageAttachments = pgTable(
  "message_attachments",
  {
  id: text("id").primaryKey(),
  messageId: text("message_id")
    .notNull()
    .references(() => messages.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  contentId: text("content_id"),
  inline: boolean("inline").notNull().default(false),
  r2Key: text("r2_key").notNull(),
  },
  (table) => [index("message_attachments_message").on(table.messageId)],
);

/** What happened when a Message was copied to one Forwarding destination. */
export const messageForwards = pgTable(
  "message_forwards",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    destination: text("destination").notNull(),
    outcome: text("outcome", { enum: ["forwarded", "failed", "skipped_unverified"] }).notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("message_forwards_message").on(table.messageId),
    check("message_forwards_outcome_check", sql`${table.outcome} in ('forwarded', 'failed', 'skipped_unverified')`),
  ],
);
