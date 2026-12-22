ALTER TABLE "booking_table" ADD COLUMN "isell_booking_id" varchar(20);--> statement-breakpoint
ALTER TABLE "booking_isell_check_requests" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_isell_check_requests" ADD COLUMN "claimed_by" varchar(40);--> statement-breakpoint
ALTER TABLE "booking_isell_check_requests" ADD COLUMN "last_error_code" varchar(24);--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ADD COLUMN "source" varchar(8) DEFAULT 'grok' NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ADD COLUMN "receipts" jsonb;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ADD COLUMN "refunds" jsonb;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ADD COLUMN "isell_booking_id" varchar(20);--> statement-breakpoint
ALTER TABLE "booking_payments" ADD COLUMN "isell_receipt_id" varchar(20);--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "username_enc" text;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "password_enc" text;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "username_hint" varchar(40);--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "credentials_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "credentials_set_by" text;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "session_enc" text;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "session_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "last_login_ok_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "last_error_code" varchar(24);--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "last_error_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "trading_name_seen" varchar(120);--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "trading_name_expected" varchar(120);--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "trading_name_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD COLUMN "trading_name_confirmed_by" text;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD CONSTRAINT "org_isell_settings_credentials_set_by_user_id_fk" FOREIGN KEY ("credentials_set_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD CONSTRAINT "org_isell_settings_trading_name_confirmed_by_user_id_fk" FOREIGN KEY ("trading_name_confirmed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_booking_payments_org_isell_receipt" ON "booking_payments" USING btree ("org_id","isell_receipt_id") WHERE "booking_payments"."isell_receipt_id" IS NOT NULL;