CREATE TABLE "campaigns" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"team" text DEFAULT '' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Ouverte' NOT NULL,
	"gmail_label" text DEFAULT '' NOT NULL,
	"shortlist_size" integer DEFAULT 7 NOT NULL,
	"opened_at" date DEFAULT now() NOT NULL,
	"weight_experience" integer DEFAULT 40 NOT NULL,
	"weight_equipe" integer DEFAULT 35 NOT NULL,
	"weight_diplomes" integer DEFAULT 25 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "criteria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" text NOT NULL,
	"kind" text DEFAULT 'libre' NOT NULL,
	"label" text NOT NULL,
	"value" text DEFAULT '' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"eliminatory" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "criteria" ADD CONSTRAINT "criteria_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE cascade;