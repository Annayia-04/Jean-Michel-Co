CREATE TABLE "sas_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"file_name" text NOT NULL,
	"file_data" "bytea" NOT NULL,
	"doc_type" text DEFAULT 'autre' NOT NULL,
	"labeled_text" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "sas_documents" ADD CONSTRAINT "sas_documents_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sas_documents_created_idx" ON "sas_documents" USING btree ("created_at");