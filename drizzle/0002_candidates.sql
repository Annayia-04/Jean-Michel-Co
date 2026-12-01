CREATE TABLE "candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" text NOT NULL,
	"seq" integer NOT NULL,
	"source" text NOT NULL,
	"file_name" text NOT NULL,
	"file_data" "bytea" NOT NULL,
	"original_text" text DEFAULT '' NOT NULL,
	"identity" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"masked_text" text DEFAULT '' NOT NULL,
	"masked_items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'a_relire' NOT NULL,
	"error" text,
	"analysis" jsonb,
	"score" integer,
	"eliminated" boolean DEFAULT false NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"analyzed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE cascade;