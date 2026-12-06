CREATE TABLE "domains" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"cloudflare_zone_id" text NOT NULL,
	"resend_domain_id" text,
	"sending_requested" boolean DEFAULT false NOT NULL,
	"last_sending_error" text,
	"reject_unmatched" boolean DEFAULT false NOT NULL,
	"email_routing_enabled_by_mail_router" boolean DEFAULT false NOT NULL,
	"resend_domain_created_by_mail_router" boolean DEFAULT false NOT NULL,
	"dmarc_record_id" text,
	"catch_all_replaced" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "domains_name_unique" UNIQUE("name"),
	CONSTRAINT "domains_cloudflare_zone_id_unique" UNIQUE("cloudflare_zone_id")
);
