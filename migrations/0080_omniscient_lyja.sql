CREATE TABLE "community_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" varchar DEFAULT 'ai-scraper' NOT NULL,
	"external_id" varchar NOT NULL,
	"title" varchar NOT NULL,
	"subtitle" varchar,
	"destination" varchar,
	"country" varchar,
	"hotel_name" varchar,
	"tour_operator" varchar,
	"departure_airport" varchar,
	"board_basis" varchar,
	"nights" integer,
	"travel_date" date,
	"price" numeric(10, 2),
	"price_basis" varchar,
	"currency" varchar DEFAULT 'GBP' NOT NULL,
	"deal_url" varchar,
	"hashtags" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"images" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar DEFAULT 'active' NOT NULL,
	"source_image_urls" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"content_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source_updated_at" timestamp with time zone,
	"raw_payload" jsonb,
	"created_by" text,
	"form_values" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_community_posts_source_external" UNIQUE("source","external_id")
);
--> statement-breakpoint
ALTER TABLE "travel_deal" ADD COLUMN "community_post_id" uuid;--> statement-breakpoint
ALTER TABLE "travel_deal" ADD COLUMN "community_source_content_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_posts" ADD CONSTRAINT "community_posts_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_community_posts_status_travel_date" ON "community_posts" USING btree ("status","travel_date");--> statement-breakpoint
CREATE INDEX "idx_community_posts_created_by_status" ON "community_posts" USING btree ("created_by","status");--> statement-breakpoint
ALTER TABLE "travel_deal" ADD CONSTRAINT "travel_deal_community_post_id_community_posts_id_fk" FOREIGN KEY ("community_post_id") REFERENCES "public"."community_posts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_travel_deal_community_per_shop" ON "travel_deal" USING btree ("org_id",coalesce("branch_id", '00000000-0000-0000-0000-000000000000'::uuid),"community_post_id") WHERE "travel_deal"."community_post_id" IS NOT NULL;