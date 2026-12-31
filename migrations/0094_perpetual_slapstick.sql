CREATE TABLE "org_usage_alert_settings" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"email_at_80" boolean DEFAULT true NOT NULL,
	"email_when_over" boolean DEFAULT true NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usage_alert_sent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"metric" varchar(16) NOT NULL,
	"period_start" date NOT NULL,
	"kind" varchar(12) NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_alert_sent_org_metric_period_kind_unique" UNIQUE("org_id","metric","period_start","kind")
);
--> statement-breakpoint
CREATE TABLE "usage_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"branch_id" uuid,
	"user_id" text,
	"metric" varchar(16) NOT NULL,
	"type" varchar(40) NOT NULL,
	"channel" varchar(24),
	"source" varchar(12) DEFAULT 'manual' NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"dedupe_key" varchar(120),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_event_org_metric_dedupe_unique" UNIQUE("org_id","metric","dedupe_key")
);
--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "extra_prices" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "org_usage_alert_settings" ADD CONSTRAINT "org_usage_alert_settings_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_usage_alert_settings" ADD CONSTRAINT "org_usage_alert_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_alert_sent" ADD CONSTRAINT "usage_alert_sent_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_event" ADD CONSTRAINT "usage_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_usage_event_org_occurred" ON "usage_event" USING btree ("org_id","occurred_at");--> statement-breakpoint
CREATE INDEX "idx_usage_event_org_metric_occurred" ON "usage_event" USING btree ("org_id","metric","occurred_at");--> statement-breakpoint
CREATE INDEX "idx_usage_event_occurred" ON "usage_event" USING btree ("occurred_at");