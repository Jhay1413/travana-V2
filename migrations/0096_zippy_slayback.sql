ALTER TABLE "org_usage_limits" ADD COLUMN "isell_checks_unlimited" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "org_usage_limits" ADD COLUMN "whatsapp_unlimited" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "org_usage_limits" ADD COLUMN "sms_unlimited" boolean DEFAULT false NOT NULL;