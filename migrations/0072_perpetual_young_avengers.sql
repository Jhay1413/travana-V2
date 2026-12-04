CREATE TABLE "portal_conversation_state" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"status" varchar(16) DEFAULT 'open' NOT NULL,
	"snoozed_until" timestamp with time zone,
	"assigned_user_id" text,
	"assigned_at" timestamp with time zone,
	"conversation_type" text,
	"staff_last_read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_conversation_state_client_unique" UNIQUE("client_id")
);
--> statement-breakpoint
ALTER TABLE "travel_deal" ALTER COLUMN "nights" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "travel_deal" ALTER COLUMN "quote_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "travel_deal" ADD COLUMN "post_images" jsonb;--> statement-breakpoint
ALTER TABLE "travel_deal" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "travel_deal" ADD COLUMN "branch_id" uuid;--> statement-breakpoint
ALTER TABLE "travel_deal" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "portal_conversation_state" ADD CONSTRAINT "portal_conversation_state_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_conversation_state" ADD CONSTRAINT "portal_conversation_state_client_id_client_table_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."client_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portal_conversation_state" ADD CONSTRAINT "portal_conversation_state_assigned_user_id_user_id_fk" FOREIGN KEY ("assigned_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_portal_conversation_state_org_status" ON "portal_conversation_state" USING btree ("org_id","status");--> statement-breakpoint
CREATE INDEX "idx_portal_conversation_state_assigned" ON "portal_conversation_state" USING btree ("org_id","assigned_user_id");--> statement-breakpoint
ALTER TABLE "travel_deal" ADD CONSTRAINT "travel_deal_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "travel_deal" ADD CONSTRAINT "travel_deal_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "travel_deal" ADD CONSTRAINT "travel_deal_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_portal_messages_client_created" ON "portal_messages" USING btree ("client_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);