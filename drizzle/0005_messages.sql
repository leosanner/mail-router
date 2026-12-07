CREATE TABLE "message_attachments" (
	"id" text PRIMARY KEY NOT NULL,
	"message_id" text NOT NULL,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"content_id" text,
	"inline" boolean DEFAULT false NOT NULL,
	"r2_key" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "message_forwards" (
	"id" text PRIMARY KEY NOT NULL,
	"message_id" text NOT NULL,
	"destination" text NOT NULL,
	"outcome" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_forwards_outcome_check" CHECK ("message_forwards"."outcome" in ('forwarded', 'failed', 'skipped_unverified'))
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" text PRIMARY KEY NOT NULL,
	"domain_id" text NOT NULL,
	"address_id" text,
	"recipient" text NOT NULL,
	"recipient_local_part" text NOT NULL,
	"unmatched" boolean DEFAULT false NOT NULL,
	"message_id_header" text,
	"in_reply_to" text,
	"references" text,
	"from_address" text DEFAULT '' NOT NULL,
	"from_name" text DEFAULT '' NOT NULL,
	"to" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cc" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reply_to" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"sent_at" timestamp with time zone,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"text_body" text DEFAULT '' NOT NULL,
	"snippet" text DEFAULT '' NOT NULL,
	"has_html" boolean DEFAULT false NOT NULL,
	"has_attachments" boolean DEFAULT false NOT NULL,
	"raw_size" integer DEFAULT 0 NOT NULL,
	"raw_key" text NOT NULL,
	"html_key" text,
	"read" boolean DEFAULT false NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"spf" text,
	"dkim" text,
	"dmarc" text,
	"search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple'::regconfig, coalesce(from_name, '') || ' ' || coalesce(from_address, '') || ' ' || translate(coalesce(from_address, ''), '@.', '  ')), 'A') || setweight(to_tsvector('simple'::regconfig, coalesce(subject, '')), 'B') || setweight(to_tsvector('simple'::regconfig, coalesce(text_body, '')), 'C')) STORED NOT NULL,
	CONSTRAINT "messages_address_message_id" UNIQUE("address_id","message_id_header")
);
--> statement-breakpoint
ALTER TABLE "message_attachments" ADD CONSTRAINT "message_attachments_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_forwards" ADD CONSTRAINT "message_forwards_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_domain_id_domains_id_fk" FOREIGN KEY ("domain_id") REFERENCES "public"."domains"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_address_id_addresses_id_fk" FOREIGN KEY ("address_id") REFERENCES "public"."addresses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_attachments_message" ON "message_attachments" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "message_forwards_message" ON "message_forwards" USING btree ("message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_unmatched_message_id" ON "messages" USING btree ("domain_id","recipient_local_part","message_id_header") WHERE "messages"."unmatched";--> statement-breakpoint
CREATE INDEX "messages_received" ON "messages" USING btree ("received_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "messages_domain" ON "messages" USING btree ("domain_id");--> statement-breakpoint
CREATE INDEX "messages_address" ON "messages" USING btree ("address_id");--> statement-breakpoint
CREATE INDEX "messages_search" ON "messages" USING gin ("search");