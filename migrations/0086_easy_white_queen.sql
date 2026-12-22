ALTER TABLE "booking_isell_checks" ALTER COLUMN "gross_package_price" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ALTER COLUMN "gross_total_price" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ALTER COLUMN "adults" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ALTER COLUMN "children" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ALTER COLUMN "infants" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ALTER COLUMN "total_passengers" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ALTER COLUMN "passenger_list_count" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ALTER COLUMN "lead_count" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ALTER COLUMN "email_present" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ALTER COLUMN "snapshot" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ADD COLUMN "scope" varchar(10) DEFAULT 'full' NOT NULL;