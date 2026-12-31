ALTER TABLE "organization" ALTER COLUMN "monthly_sms_credit_limit" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "organization" ALTER COLUMN "monthly_sms_credit_limit" DROP NOT NULL;