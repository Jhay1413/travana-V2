CREATE TABLE "isell_booking_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"hays_ref" varchar NOT NULL,
	"requested_by" text,
	"branch_id" uuid,
	"status" varchar(16) DEFAULT 'reading' NOT NULL,
	"result_booking_id" uuid,
	"result_client_id" uuid,
	"problems" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"review_enc" text,
	"review_expires_at" timestamp with time zone,
	"snapshot" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "isell_booking_imports" ADD CONSTRAINT "isell_booking_imports_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "isell_booking_imports" ADD CONSTRAINT "isell_booking_imports_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "isell_booking_imports" ADD CONSTRAINT "isell_booking_imports_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "isell_booking_imports" ADD CONSTRAINT "isell_booking_imports_result_booking_id_booking_table_id_fk" FOREIGN KEY ("result_booking_id") REFERENCES "public"."booking_table"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "isell_booking_imports" ADD CONSTRAINT "isell_booking_imports_result_client_id_client_table_id_fk" FOREIGN KEY ("result_client_id") REFERENCES "public"."client_table"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_isell_booking_imports_open" ON "isell_booking_imports" USING btree ("org_id","hays_ref") WHERE "isell_booking_imports"."status" IN ('reading', 'needs_review');--> statement-breakpoint
CREATE INDEX "idx_isell_booking_imports_org_created" ON "isell_booking_imports" USING btree ("org_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_isell_booking_imports_review_expiry" ON "isell_booking_imports" USING btree ("review_expires_at") WHERE "isell_booking_imports"."review_enc" IS NOT NULL;