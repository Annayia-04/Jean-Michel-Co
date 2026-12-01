CREATE TABLE "sas_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"request" text NOT NULL,
	"answer_labeled" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sas_answers" ADD CONSTRAINT "sas_answers_document_id_sas_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."sas_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sas_answers" ADD CONSTRAINT "sas_answers_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sas_answers_document_idx" ON "sas_answers" USING btree ("document_id");