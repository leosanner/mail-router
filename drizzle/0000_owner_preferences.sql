CREATE TABLE "owner_preferences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"language" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "owner_preferences_language_check" CHECK ("owner_preferences"."language" in ('en', 'pt-BR'))
);
