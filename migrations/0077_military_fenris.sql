CREATE TABLE "auto_message_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"purpose" varchar(40) NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"days_offset" integer,
	"send_as" text DEFAULT 'shop' NOT NULL,
	"sms_body" text,
	"template_name" text,
	"template_channel_id" text,
	"template_language" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "uq_auto_message_rules_purpose" UNIQUE("org_id","purpose"),
	CONSTRAINT "auto_message_rules_send_as_check" CHECK ("auto_message_rules"."send_as" IN ('shop', 'agent'))
);
--> statement-breakpoint
CREATE TABLE "auto_message_sends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"purpose" varchar(40) NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"period_key" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_auto_message_sends_subject" UNIQUE("org_id","purpose","subject_type","subject_id","period_key"),
	CONSTRAINT "auto_message_sends_subject_type_check" CHECK ("auto_message_sends"."subject_type" IN ('quote', 'booking', 'client', 'conversation'))
);
--> statement-breakpoint
CREATE TABLE "deferred_customer_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"client_id" uuid,
	"purpose" varchar(40) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"release_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'held' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deferred_customer_messages_status_check" CHECK ("deferred_customer_messages"."status" IN ('held', 'released', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "message_quick_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"title" varchar(80) NOT NULL,
	"body" varchar(700) NOT NULL,
	"channels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"visibility" text DEFAULT 'team' NOT NULL,
	"owner_user_id" text,
	"use_count" integer DEFAULT 0 NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "message_quick_replies_visibility_check" CHECK ("message_quick_replies"."visibility" IN ('team', 'me'))
);
--> statement-breakpoint
CREATE TABLE "org_message_settings" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"quote_message_body" text,
	"quote_sign_off_agent" boolean DEFAULT false NOT NULL,
	"quote_link_days" integer DEFAULT 7 NOT NULL,
	"quiet_hours_enabled" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "org_message_settings_link_days_check" CHECK ("org_message_settings"."quote_link_days" BETWEEN 1 AND 90)
);
--> statement-breakpoint
CREATE TABLE "quote_link_expiry" (
	"quote_id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "whatsapp_template_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"channel_id" text NOT NULL,
	"name" text NOT NULL,
	"base_name" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"category" text DEFAULT 'UTILITY' NOT NULL,
	"language" text DEFAULT 'en_GB' NOT NULL,
	"header_text" text,
	"body_text" text NOT NULL,
	"footer_text" text,
	"button_text" text,
	"details" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"replaces_template_name" text,
	"state" text DEFAULT 'draft' NOT NULL,
	"submitted_template_id" text,
	"rejection_reason" text,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "whatsapp_template_drafts_state_check" CHECK ("whatsapp_template_drafts"."state" IN ('draft', 'submitted', 'rejected', 'live', 'superseded', 'promotion_blocked'))
);
--> statement-breakpoint
ALTER TABLE "auto_message_rules" ADD CONSTRAINT "auto_message_rules_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auto_message_rules" ADD CONSTRAINT "auto_message_rules_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auto_message_sends" ADD CONSTRAINT "auto_message_sends_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deferred_customer_messages" ADD CONSTRAINT "deferred_customer_messages_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deferred_customer_messages" ADD CONSTRAINT "deferred_customer_messages_client_id_client_table_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."client_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_quick_replies" ADD CONSTRAINT "message_quick_replies_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_quick_replies" ADD CONSTRAINT "message_quick_replies_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_quick_replies" ADD CONSTRAINT "message_quick_replies_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_quick_replies" ADD CONSTRAINT "message_quick_replies_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_message_settings" ADD CONSTRAINT "org_message_settings_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_message_settings" ADD CONSTRAINT "org_message_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_link_expiry" ADD CONSTRAINT "quote_link_expiry_quote_id_quote_table_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quote_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_link_expiry" ADD CONSTRAINT "quote_link_expiry_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_template_drafts" ADD CONSTRAINT "whatsapp_template_drafts_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_template_drafts" ADD CONSTRAINT "whatsapp_template_drafts_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_template_drafts" ADD CONSTRAINT "whatsapp_template_drafts_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_auto_message_rules_org" ON "auto_message_rules" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "idx_deferred_customer_messages_due" ON "deferred_customer_messages" USING btree ("status","release_at");--> statement-breakpoint
CREATE INDEX "idx_deferred_customer_messages_org" ON "deferred_customer_messages" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "idx_message_quick_replies_org" ON "message_quick_replies" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "idx_message_quick_replies_org_owner" ON "message_quick_replies" USING btree ("org_id","owner_user_id");--> statement-breakpoint
CREATE INDEX "idx_whatsapp_template_drafts_org" ON "whatsapp_template_drafts" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_whatsapp_template_drafts_name" ON "whatsapp_template_drafts" USING btree ("org_id","channel_id",lower("name")) WHERE "whatsapp_template_drafts"."state" <> 'superseded';