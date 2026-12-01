CREATE TABLE "mail_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_ref" text NOT NULL,
	"campaign_id" text,
	"from_address" text DEFAULT '' NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"received_at" timestamp with time zone,
	"file_name" text NOT NULL,
	"file_data" "bytea" NOT NULL,
	"doc_type" text DEFAULT 'autre' NOT NULL,
	"status" text DEFAULT 'proposee' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mail_suggestions" ADD CONSTRAINT "mail_suggestions_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "mail_suggestions_source_idx" ON "mail_suggestions" USING btree ("source_ref");