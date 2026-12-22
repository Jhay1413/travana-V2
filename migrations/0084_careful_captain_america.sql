CREATE TABLE "org_isell_settings" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"mode" varchar(12) DEFAULT 'off' NOT NULL,
	"platform_status" varchar(16) DEFAULT 'not_connected' NOT NULL,
	"vault_label" varchar(80),
	"paused_reason" varchar(16),
	"paused_at" timestamp with time zone,
	"connected_at" timestamp with time zone,
	"connected_by" text,
	"daily_cap" integer DEFAULT 200 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "platform_grok_routine" (
	"key" varchar(32) PRIMARY KEY DEFAULT 'isell' NOT NULL,
	"webhook_url" text,
	"encrypted_secret" text,
	"enabled" boolean DEFAULT false NOT NULL,
	"last_triggered_at" timestamp with time zone,
	"last_status" varchar(20),
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admin_audit_log" ALTER COLUMN "actor_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "org_integration_tokens" ALTER COLUMN "org_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD CONSTRAINT "org_isell_settings_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD CONSTRAINT "org_isell_settings_connected_by_user_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_isell_settings" ADD CONSTRAINT "org_isell_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_org_isell_settings_vault_label_lower" ON "org_isell_settings" USING btree (lower("vault_label"));--> statement-breakpoint
ALTER TABLE "org_integration_tokens" ADD CONSTRAINT "chk_org_integration_tokens_org_by_kind" CHECK (("org_integration_tokens"."kind" = 'isell_platform') = ("org_integration_tokens"."org_id" IS NULL));