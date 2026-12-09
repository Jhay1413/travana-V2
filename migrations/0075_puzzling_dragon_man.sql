CREATE TABLE "booking_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"what" text NOT NULL,
	"effect" text,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"actor_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "booking_passenger" (
	"booking_id" uuid NOT NULL,
	"passenger_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_passenger_booking_id_passenger_id_pk" PRIMARY KEY("booking_id","passenger_id")
);
--> statement-breakpoint
CREATE TABLE "homeworker_bonus_setting_table" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"bonus_at_target" numeric(5, 2),
	"bonus_at_stretch" numeric(5, 2),
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "homeworker_bonus_setting_branch_year_unique" UNIQUE("branch_id","year")
);
--> statement-breakpoint
CREATE TABLE "target_row_setting_table" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" text,
	"year" integer NOT NULL,
	"metric" varchar(16) NOT NULL,
	"stretch_percent" integer NOT NULL,
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "booking_departure_checks" ADD COLUMN "passport_info_auto" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_departure_checks" ADD COLUMN "tickets_in_house_auto" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_departure_checks" ADD COLUMN "check_in_auto" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_departure_checks" ADD COLUMN "tickets_pick_up_method" text;--> statement-breakpoint
ALTER TABLE "booking_departure_checks" ADD COLUMN "tickets_pick_up_by" text;--> statement-breakpoint
ALTER TABLE "booking_departure_checks" ADD COLUMN "tickets_pick_up_by_name" text;--> statement-breakpoint
ALTER TABLE "booking_departure_checks" ADD COLUMN "tickets_pick_up_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "client_files" ADD COLUMN "client_visible" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "last_active_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_history" ADD CONSTRAINT "booking_history_booking_id_booking_table_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_history" ADD CONSTRAINT "booking_history_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_passenger" ADD CONSTRAINT "booking_passenger_booking_id_booking_table_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_passenger" ADD CONSTRAINT "booking_passenger_passenger_id_client_passenger_id_fk" FOREIGN KEY ("passenger_id") REFERENCES "public"."client_passenger"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homeworker_bonus_setting_table" ADD CONSTRAINT "homeworker_bonus_setting_table_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homeworker_bonus_setting_table" ADD CONSTRAINT "homeworker_bonus_setting_table_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "target_row_setting_table" ADD CONSTRAINT "target_row_setting_table_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "target_row_setting_table" ADD CONSTRAINT "target_row_setting_table_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "target_row_setting_table" ADD CONSTRAINT "target_row_setting_table_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_booking_history_booking_created" ON "booking_history" USING btree ("booking_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_booking_passenger_passenger" ON "booking_passenger" USING btree ("passenger_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_target_row_setting_user" ON "target_row_setting_table" USING btree ("branch_id","user_id","year","metric") WHERE "target_row_setting_table"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_target_row_setting_shop" ON "target_row_setting_table" USING btree ("branch_id","year","metric") WHERE "target_row_setting_table"."user_id" IS NULL;