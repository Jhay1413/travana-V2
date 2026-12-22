ALTER TABLE "booking_payments" ADD COLUMN "source" varchar(16) DEFAULT 'staff' NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_payments" ADD COLUMN "isell_check_id" uuid;--> statement-breakpoint
ALTER TABLE "booking_payments" ADD CONSTRAINT "booking_payments_isell_check_id_booking_isell_checks_id_fk" FOREIGN KEY ("isell_check_id") REFERENCES "public"."booking_isell_checks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" DROP COLUMN "reported_balance_status";--> statement-breakpoint
ALTER TABLE "booking_isell_checks" DROP COLUMN "reported_direct_debit";