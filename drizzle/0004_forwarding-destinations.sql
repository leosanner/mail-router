CREATE TABLE "address_destinations" (
	"address_id" text NOT NULL,
	"destination_id" text NOT NULL,
	CONSTRAINT "address_destinations_address_id_destination_id_pk" PRIMARY KEY("address_id","destination_id")
);
--> statement-breakpoint
CREATE TABLE "forwarding_destinations" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "forwarding_destinations_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "address_destinations" ADD CONSTRAINT "address_destinations_address_id_addresses_id_fk" FOREIGN KEY ("address_id") REFERENCES "public"."addresses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "address_destinations" ADD CONSTRAINT "address_destinations_destination_id_forwarding_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."forwarding_destinations"("id") ON DELETE cascade ON UPDATE no action;