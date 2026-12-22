CREATE TABLE "accommodation_board_basis" (
	"accommodation_id" uuid NOT NULL,
	"board_basis_id" uuid NOT NULL,
	CONSTRAINT "accommodation_board_basis_accommodation_id_board_basis_id_pk" PRIMARY KEY("accommodation_id","board_basis_id")
);
--> statement-breakpoint
CREATE TABLE "accommodation_room_type" (
	"accommodation_id" uuid NOT NULL,
	"room_type_id" uuid NOT NULL,
	CONSTRAINT "accommodation_room_type_accommodation_id_room_type_id_pk" PRIMARY KEY("accommodation_id","room_type_id")
);
--> statement-breakpoint
CREATE TABLE "billing_invoice" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"stripe_invoice_id" varchar NOT NULL,
	"number" varchar,
	"period_start" timestamp,
	"period_end" timestamp,
	"issued_at" timestamp,
	"paid_at" timestamp,
	"status" varchar(16) NOT NULL,
	"subtotal_cents" integer DEFAULT 0 NOT NULL,
	"tax_cents" integer DEFAULT 0 NOT NULL,
	"total_cents" integer DEFAULT 0 NOT NULL,
	"amount_paid_cents" integer DEFAULT 0 NOT NULL,
	"currency" varchar(3) DEFAULT 'gbp' NOT NULL,
	"hosted_invoice_url" text,
	"invoice_pdf_url" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "billing_invoice_stripe_invoice_id_unique" UNIQUE("stripe_invoice_id")
);
--> statement-breakpoint
CREATE TABLE "booking_isell_check_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"hays_ref" varchar NOT NULL,
	"reason" varchar(16) NOT NULL,
	"target_date" date NOT NULL,
	"first_requested_on" date NOT NULL,
	"last_dispatched_at" timestamp with time zone,
	"dispatch_status" varchar(16) DEFAULT 'not_configured' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"fulfilled_check_id" uuid,
	"fulfilled_at" timestamp with time zone,
	"expired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_booking_isell_check_requests_booking_reason_target" UNIQUE("booking_id","reason","target_date")
);
--> statement-breakpoint
CREATE TABLE "booking_isell_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"hays_ref" varchar NOT NULL,
	"token_id" uuid,
	"checked_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"currency" varchar(3) DEFAULT 'GBP' NOT NULL,
	"gross_package_price" numeric(10, 2) NOT NULL,
	"gross_total_price" numeric(10, 2) NOT NULL,
	"service_charge" numeric(10, 2),
	"promo_discount" numeric(10, 2),
	"deposit_paid" numeric(10, 2) NOT NULL,
	"deposit_method" varchar(60),
	"deposit_date" date,
	"costings_deposit" numeric(10, 2),
	"balance_due" numeric(10, 2) NOT NULL,
	"payment_due_date" date NOT NULL,
	"departure_date" date NOT NULL,
	"reported_balance_status" varchar(8) NOT NULL,
	"reported_direct_debit" boolean NOT NULL,
	"adults" integer NOT NULL,
	"children" integer NOT NULL,
	"infants" integer NOT NULL,
	"total_passengers" integer NOT NULL,
	"passenger_list_count" integer NOT NULL,
	"lead_count" integer NOT NULL,
	"email_present" boolean NOT NULL,
	"email_source" varchar(20),
	"grok_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"server_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"snapshot" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "destination_airport" (
	"destination_id" uuid NOT NULL,
	"airport_id" uuid NOT NULL,
	CONSTRAINT "destination_airport_destination_id_airport_id_pk" PRIMARY KEY("destination_id","airport_id")
);
--> statement-breakpoint
CREATE TABLE "org_billing_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"billing_mode" varchar(12) DEFAULT 'manual' NOT NULL,
	"stripe_customer_id" varchar,
	"stripe_subscription_id" varchar,
	"stripe_schedule_id" varchar,
	"status" varchar(16) DEFAULT 'none' NOT NULL,
	"plan_code" varchar,
	"interval" varchar(8),
	"current_period_start" timestamp,
	"current_period_end" timestamp,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"canceled_at" timestamp,
	"pause_resumes_at" timestamp,
	"last_paused_at" timestamp,
	"pending_plan_code" varchar,
	"pending_interval" varchar(8),
	"pending_effective_at" timestamp,
	"default_payment_method_type" varchar(24),
	"default_payment_method_label" varchar,
	"company_name" varchar,
	"address_line1" varchar,
	"address_line2" varchar,
	"city" varchar,
	"postal_code" varchar(16),
	"country" varchar(2) DEFAULT 'GB' NOT NULL,
	"vat_number" varchar(32),
	"invoice_emails" text[] DEFAULT '{}'::text[] NOT NULL,
	"po_number" varchar(64),
	"locked_at" timestamp,
	"last_synced_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "org_billing_account_org_id_unique" UNIQUE("org_id"),
	CONSTRAINT "org_billing_account_stripe_customer_id_unique" UNIQUE("stripe_customer_id"),
	CONSTRAINT "org_billing_account_stripe_subscription_id_unique" UNIQUE("stripe_subscription_id")
);
--> statement-breakpoint
CREATE TABLE "org_grok_routine" (
	"org_id" uuid PRIMARY KEY NOT NULL,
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
CREATE TABLE "org_integration_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"kind" varchar(32) NOT NULL,
	"name" varchar(80) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"token_prefix" varchar(16) NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" text,
	CONSTRAINT "org_integration_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "stripe_webhook_event" (
	"id" varchar PRIMARY KEY NOT NULL,
	"type" varchar NOT NULL,
	"org_id" uuid,
	"received_at" timestamp DEFAULT now() NOT NULL,
	"processed_at" timestamp,
	"status" varchar(12) DEFAULT 'received' NOT NULL,
	"error" text,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accomodation_list_table" ADD COLUMN "star_rating" smallint;--> statement-breakpoint
ALTER TABLE "accomodation_list_table" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "board_basis" ADD COLUMN "code" varchar;--> statement-breakpoint
ALTER TABLE "board_basis" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "board_basis" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "country_table" ADD COLUMN "currency" varchar;--> statement-breakpoint
ALTER TABLE "country_table" ADD COLUMN "passport_rule" text;--> statement-breakpoint
ALTER TABLE "country_table" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "destination_table" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "package_type_table" ADD COLUMN "code" varchar;--> statement-breakpoint
ALTER TABLE "package_type_table" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "package_type_table" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "price_cents_yearly" integer;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "currency" varchar DEFAULT 'gbp' NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "is_public" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "tagline" text;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "stripe_product_id" varchar;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "stripe_price_monthly_id" varchar;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "stripe_price_yearly_id" varchar;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "allowances" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "updated_at" timestamp;--> statement-breakpoint
ALTER TABLE "resorts_table" ADD COLUMN "transfer_minutes" integer;--> statement-breakpoint
ALTER TABLE "resorts_table" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "room_type" ADD COLUMN "code" varchar;--> statement-breakpoint
ALTER TABLE "room_type" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "room_type" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "accommodation_board_basis" ADD CONSTRAINT "accommodation_board_basis_accommodation_id_accomodation_list_table_id_fk" FOREIGN KEY ("accommodation_id") REFERENCES "public"."accomodation_list_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accommodation_board_basis" ADD CONSTRAINT "accommodation_board_basis_board_basis_id_board_basis_id_fk" FOREIGN KEY ("board_basis_id") REFERENCES "public"."board_basis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accommodation_room_type" ADD CONSTRAINT "accommodation_room_type_accommodation_id_accomodation_list_table_id_fk" FOREIGN KEY ("accommodation_id") REFERENCES "public"."accomodation_list_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accommodation_room_type" ADD CONSTRAINT "accommodation_room_type_room_type_id_room_type_id_fk" FOREIGN KEY ("room_type_id") REFERENCES "public"."room_type"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_invoice" ADD CONSTRAINT "billing_invoice_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_isell_check_requests" ADD CONSTRAINT "booking_isell_check_requests_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_isell_check_requests" ADD CONSTRAINT "booking_isell_check_requests_booking_id_booking_table_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_isell_check_requests" ADD CONSTRAINT "booking_isell_check_requests_fulfilled_check_id_booking_isell_checks_id_fk" FOREIGN KEY ("fulfilled_check_id") REFERENCES "public"."booking_isell_checks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ADD CONSTRAINT "booking_isell_checks_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ADD CONSTRAINT "booking_isell_checks_booking_id_booking_table_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_isell_checks" ADD CONSTRAINT "booking_isell_checks_token_id_org_integration_tokens_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."org_integration_tokens"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destination_airport" ADD CONSTRAINT "destination_airport_destination_id_destination_table_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."destination_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "destination_airport" ADD CONSTRAINT "destination_airport_airport_id_airport_table_id_fk" FOREIGN KEY ("airport_id") REFERENCES "public"."airport_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_billing_account" ADD CONSTRAINT "org_billing_account_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_grok_routine" ADD CONSTRAINT "org_grok_routine_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_integration_tokens" ADD CONSTRAINT "org_integration_tokens_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_integration_tokens" ADD CONSTRAINT "org_integration_tokens_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_integration_tokens" ADD CONSTRAINT "org_integration_tokens_revoked_by_user_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_accommodation_board_basis_board" ON "accommodation_board_basis" USING btree ("board_basis_id");--> statement-breakpoint
CREATE INDEX "idx_accommodation_room_type_room" ON "accommodation_room_type" USING btree ("room_type_id");--> statement-breakpoint
CREATE INDEX "idx_billing_invoice_org_issued" ON "billing_invoice" USING btree ("org_id","issued_at");--> statement-breakpoint
CREATE INDEX "idx_booking_isell_check_requests_org_open" ON "booking_isell_check_requests" USING btree ("org_id") WHERE "booking_isell_check_requests"."fulfilled_at" IS NULL AND "booking_isell_check_requests"."expired_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_booking_isell_checks_booking_checked" ON "booking_isell_checks" USING btree ("booking_id","checked_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_booking_isell_checks_org_checked" ON "booking_isell_checks" USING btree ("org_id","checked_at");--> statement-breakpoint
CREATE INDEX "idx_destination_airport_airport" ON "destination_airport" USING btree ("airport_id");--> statement-breakpoint
CREATE INDEX "idx_org_integration_tokens_org_kind" ON "org_integration_tokens" USING btree ("org_id","kind");--> statement-breakpoint
CREATE INDEX "idx_stripe_webhook_event_received" ON "stripe_webhook_event" USING btree ("received_at");