CREATE TABLE "activity_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid,
	"actor_user_id" text,
	"actor_name" text,
	"impersonated_by" text,
	"action" varchar(60) NOT NULL,
	"entity_type" varchar(40),
	"entity_id" text,
	"entity_label" text,
	"summary" text,
	"metadata" jsonb,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalogue_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"table_key" varchar(40) NOT NULL,
	"entity_id" text NOT NULL,
	"entity_label" text,
	"action" varchar(10) NOT NULL,
	"changed_fields" jsonb,
	"actor_user_id" text,
	"actor_name" text,
	"org_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalogue_changes_action_check" CHECK ("catalogue_changes"."action" IN ('create', 'update', 'delete'))
);
--> statement-breakpoint
CREATE TABLE "channel_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"channel_type" varchar(30) NOT NULL,
	"channel_id" text,
	"channel_name" text,
	"event" varchar(30) NOT NULL,
	"actor_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "channel_events_event_check" CHECK ("channel_events"."event" IN ('reconnect_started', 'disconnected'))
);
--> statement-breakpoint
CREATE TABLE "daily_brief_meeting_ticks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"brief_date" date NOT NULL,
	"point_key" varchar(100) NOT NULL,
	"ticked_by" text,
	"ticked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_brief_meeting_ticks_org_date_key" UNIQUE("org_id","brief_date","point_key")
);
--> statement-breakpoint
ALTER TABLE "accomodation_list_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accomodation_list_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "accomodation_list_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "accomodation_list_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accomodation_list_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "accomodation_type" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accomodation_type" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "accomodation_type" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "accomodation_type" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accomodation_type" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "airport_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "airport_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "airport_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "airport_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "airport_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "board_basis" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_basis" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "board_basis" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "board_basis" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_basis" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "booking_table" ADD COLUMN "lost_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cottages_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cottages_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "cottages_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "cottages_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cottages_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "country_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "country_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "country_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "country_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "country_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "cruise_extra_item_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cruise_extra_item_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "cruise_extra_item_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "cruise_extra_item_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cruise_extra_item_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "cruise_itenary_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cruise_itenary_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "cruise_itenary_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "cruise_itenary_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cruise_itenary_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "cruise_line_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cruise_line_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "cruise_line_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "cruise_line_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cruise_line_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "ship_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ship_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "ship_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "ship_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ship_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "cruise_voyage_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cruise_voyage_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "cruise_voyage_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "cruise_voyage_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cruise_voyage_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "deletion_codes" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "deletion_codes" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "deletion_codes" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "deletion_codes" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "destination_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "destination_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "destination_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "destination_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "destination_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "enquiry_table" ADD COLUMN "lost_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lodges_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lodges_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "lodges_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "lodges_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lodges_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "package_type_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "package_type_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "package_type_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "package_type_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "package_type_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "park_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "park_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "park_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "park_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "park_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "quote_table" ADD COLUMN "lost_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "resorts_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "resorts_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "resorts_table" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "resorts_table" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "resorts_table" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "room_type" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "room_type" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "room_type" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "room_type" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "room_type" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "created_org_id" uuid;--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_events" ADD CONSTRAINT "channel_events_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_events" ADD CONSTRAINT "channel_events_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_brief_meeting_ticks" ADD CONSTRAINT "daily_brief_meeting_ticks_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_brief_meeting_ticks" ADD CONSTRAINT "daily_brief_meeting_ticks_ticked_by_user_id_fk" FOREIGN KEY ("ticked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_activity_log_org_created" ON "activity_log" USING btree ("org_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_activity_log_actor_created" ON "activity_log" USING btree ("actor_user_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_activity_log_action" ON "activity_log" USING btree ("action");--> statement-breakpoint
CREATE INDEX "idx_activity_log_created_at" ON "activity_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_catalogue_changes_created" ON "catalogue_changes" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_catalogue_changes_table_entity" ON "catalogue_changes" USING btree ("table_key","entity_id");--> statement-breakpoint
CREATE INDEX "idx_channel_events_org_created" ON "channel_events" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_booking_lost_at" ON "booking_table" USING btree ("lost_at");--> statement-breakpoint
CREATE INDEX "idx_enquiry_lost_at" ON "enquiry_table" USING btree ("lost_at");--> statement-breakpoint
CREATE INDEX "idx_quote_lost_at" ON "quote_table" USING btree ("lost_at");