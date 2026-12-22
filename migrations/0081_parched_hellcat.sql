CREATE TYPE "public"."booking_payment_method" AS ENUM('card', 'bank_transfer', 'cash');--> statement-breakpoint
CREATE TABLE "booking_balance_due_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"reason" varchar(200),
	"restarted_reminders" boolean NOT NULL,
	"client_told" boolean NOT NULL,
	"client_told_status" varchar(20),
	"changed_by" text,
	"changed_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "booking_balance_reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"client_id" uuid,
	"stage" integer NOT NULL,
	"cycle" integer NOT NULL,
	"channel" varchar(10) NOT NULL,
	"status" varchar(12) NOT NULL,
	"reason" varchar(40),
	"batch_id" uuid,
	"amount_due" numeric(10, 2),
	"due_date" date,
	"sent_by" text,
	"sent_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_balance_reminders_stage_check" CHECK ("booking_balance_reminders"."stage" IN (1, 2, 3))
);
--> statement-breakpoint
CREATE TABLE "booking_balance_state" (
	"booking_id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"due_date_override" date,
	"reminder_cycle" integer DEFAULT 0 NOT NULL,
	"legacy_paid_cleared_by" text,
	"legacy_paid_cleared_by_name" text,
	"legacy_paid_cleared_at" timestamp with time zone,
	"updated_by" text,
	"updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "booking_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	"method" "booking_payment_method" NOT NULL,
	"paid_at" date NOT NULL,
	"note" varchar(200),
	"created_by" text,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"deleted_by" text,
	CONSTRAINT "booking_payments_amount_positive" CHECK ("booking_payments"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "region" varchar(16) DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "hook" varchar(40);--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "caption" text;--> statement-breakpoint
ALTER TABLE "community_posts" ADD COLUMN "who_for" varchar(20);--> statement-breakpoint
ALTER TABLE "booking_balance_due_changes" ADD CONSTRAINT "booking_balance_due_changes_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_balance_due_changes" ADD CONSTRAINT "booking_balance_due_changes_booking_id_booking_table_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_balance_due_changes" ADD CONSTRAINT "booking_balance_due_changes_changed_by_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_balance_reminders" ADD CONSTRAINT "booking_balance_reminders_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_balance_reminders" ADD CONSTRAINT "booking_balance_reminders_booking_id_booking_table_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_balance_reminders" ADD CONSTRAINT "booking_balance_reminders_client_id_client_table_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."client_table"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_balance_reminders" ADD CONSTRAINT "booking_balance_reminders_sent_by_user_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_balance_state" ADD CONSTRAINT "booking_balance_state_booking_id_booking_table_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_balance_state" ADD CONSTRAINT "booking_balance_state_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_balance_state" ADD CONSTRAINT "booking_balance_state_legacy_paid_cleared_by_user_id_fk" FOREIGN KEY ("legacy_paid_cleared_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_balance_state" ADD CONSTRAINT "booking_balance_state_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_payments" ADD CONSTRAINT "booking_payments_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_payments" ADD CONSTRAINT "booking_payments_booking_id_booking_table_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_payments" ADD CONSTRAINT "booking_payments_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_payments" ADD CONSTRAINT "booking_payments_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_payments" ADD CONSTRAINT "booking_payments_deleted_by_user_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_booking_balance_due_changes_booking" ON "booking_balance_due_changes" USING btree ("booking_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_booking_balance_reminders_booking_cycle" ON "booking_balance_reminders" USING btree ("booking_id","cycle");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_booking_balance_reminders_stage_sent" ON "booking_balance_reminders" USING btree ("booking_id","cycle","stage") WHERE "booking_balance_reminders"."status" IN ('sent', 'fallback', 'pending');--> statement-breakpoint
CREATE INDEX "idx_booking_balance_state_org" ON "booking_balance_state" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "idx_booking_payments_booking_live" ON "booking_payments" USING btree ("booking_id") WHERE "booking_payments"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_booking_payments_org_paid_at_live" ON "booking_payments" USING btree ("org_id","paid_at") WHERE "booking_payments"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_community_posts_status_region" ON "community_posts" USING btree ("status","region");