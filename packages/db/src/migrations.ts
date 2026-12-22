// Generated from packages/db/drizzle/0000_luxuriant_invisible_woman.sql.
// Each migration is applied once inside a transaction and recorded in schema_migrations.
export interface Migration {
  id: string;
  statements: string[];
}

export const migrations: Migration[] = [
  {
    id: "0000_init",
    statements: [
      "CREATE TABLE \"activity_log\" (\n\t\"id\" text PRIMARY KEY NOT NULL,\n\t\"user_id\" text NOT NULL,\n\t\"type\" text NOT NULL,\n\t\"message\" text NOT NULL,\n\t\"meta\" jsonb DEFAULT '{}'::jsonb NOT NULL,\n\t\"created_at\" timestamp with time zone DEFAULT now() NOT NULL\n);",
      "CREATE TABLE \"sessions\" (\n\t\"id\" text PRIMARY KEY NOT NULL,\n\t\"user_id\" text NOT NULL,\n\t\"token_hash\" text NOT NULL,\n\t\"expires_at\" timestamp with time zone NOT NULL,\n\t\"created_at\" timestamp with time zone DEFAULT now() NOT NULL,\n\tCONSTRAINT \"sessions_token_hash_unique\" UNIQUE(\"token_hash\")\n);",
      "CREATE TABLE \"settings\" (\n\t\"user_id\" text PRIMARY KEY NOT NULL,\n\t\"niche\" text DEFAULT 'ai' NOT NULL,\n\t\"custom_niche\" text DEFAULT '' NOT NULL,\n\t\"audience\" text DEFAULT '' NOT NULL,\n\t\"keywords\" jsonb DEFAULT '[]'::jsonb NOT NULL,\n\t\"tone\" text DEFAULT 'Analytical' NOT NULL,\n\t\"style\" text DEFAULT 'Insight-led' NOT NULL,\n\t\"personality\" text DEFAULT 'Builder' NOT NULL,\n\t\"intensity\" integer DEFAULT 3 NOT NULL,\n\t\"language\" text DEFAULT 'English' NOT NULL,\n\t\"emoji_level\" text DEFAULT 'sparing' NOT NULL,\n\t\"hashtag_level\" text DEFAULT 'none' NOT NULL,\n\t\"custom_instructions\" text DEFAULT '' NOT NULL,\n\t\"timezone\" text DEFAULT 'UTC' NOT NULL,\n\t\"interval_minutes\" integer DEFAULT 210 NOT NULL,\n\t\"publishing_mode\" text DEFAULT 'manual' NOT NULL,\n\t\"automation_status\" text DEFAULT 'paused' NOT NULL,\n\t\"next_run_at\" timestamp with time zone,\n\t\"last_run_at\" timestamp with time zone,\n\t\"onboarding_completed_at\" timestamp with time zone,\n\t\"created_at\" timestamp with time zone DEFAULT now() NOT NULL,\n\t\"updated_at\" timestamp with time zone DEFAULT now() NOT NULL\n);",
      "CREATE TABLE \"system_state\" (\n\t\"key\" text PRIMARY KEY NOT NULL,\n\t\"value\" jsonb DEFAULT '{}'::jsonb NOT NULL,\n\t\"updated_at\" timestamp with time zone DEFAULT now() NOT NULL\n);",
      "CREATE TABLE \"tweets\" (\n\t\"id\" text PRIMARY KEY NOT NULL,\n\t\"user_id\" text NOT NULL,\n\t\"content\" text NOT NULL,\n\t\"topic\" text DEFAULT '' NOT NULL,\n\t\"angle\" text DEFAULT '' NOT NULL,\n\t\"status\" text DEFAULT 'pending' NOT NULL,\n\t\"queue_reason\" text,\n\t\"scheduled_for\" timestamp with time zone,\n\t\"published_at\" timestamp with time zone,\n\t\"x_tweet_id\" text,\n\t\"x_url\" text,\n\t\"error_code\" text,\n\t\"error_message\" text,\n\t\"attempt_count\" integer DEFAULT 0 NOT NULL,\n\t\"content_hash\" text NOT NULL,\n\t\"edited_by_user\" boolean DEFAULT false NOT NULL,\n\t\"source\" text DEFAULT 'ai' NOT NULL,\n\t\"is_sample\" boolean DEFAULT false NOT NULL,\n\t\"meta\" jsonb DEFAULT '{}'::jsonb NOT NULL,\n\t\"created_at\" timestamp with time zone DEFAULT now() NOT NULL,\n\t\"updated_at\" timestamp with time zone DEFAULT now() NOT NULL\n);",
      "CREATE TABLE \"users\" (\n\t\"id\" text PRIMARY KEY NOT NULL,\n\t\"name\" text NOT NULL,\n\t\"email\" text NOT NULL,\n\t\"password_hash\" text NOT NULL,\n\t\"is_demo\" boolean DEFAULT false NOT NULL,\n\t\"created_at\" timestamp with time zone DEFAULT now() NOT NULL,\n\t\"updated_at\" timestamp with time zone DEFAULT now() NOT NULL,\n\tCONSTRAINT \"users_email_unique\" UNIQUE(\"email\")\n);",
      "CREATE TABLE \"x_accounts\" (\n\t\"id\" text PRIMARY KEY NOT NULL,\n\t\"user_id\" text NOT NULL,\n\t\"x_user_id\" text NOT NULL,\n\t\"username\" text NOT NULL,\n\t\"name\" text NOT NULL,\n\t\"profile_image_url\" text,\n\t\"access_token_enc\" text,\n\t\"refresh_token_enc\" text,\n\t\"token_expires_at\" timestamp with time zone,\n\t\"scopes\" text DEFAULT '' NOT NULL,\n\t\"is_simulated\" boolean DEFAULT false NOT NULL,\n\t\"needs_reconnect\" boolean DEFAULT false NOT NULL,\n\t\"connected_at\" timestamp with time zone DEFAULT now() NOT NULL,\n\t\"updated_at\" timestamp with time zone DEFAULT now() NOT NULL,\n\tCONSTRAINT \"x_accounts_user_id_unique\" UNIQUE(\"user_id\")\n);",
      "CREATE TABLE \"x_oauth_states\" (\n\t\"id\" text PRIMARY KEY NOT NULL,\n\t\"user_id\" text NOT NULL,\n\t\"state_hash\" text NOT NULL,\n\t\"code_verifier\" text NOT NULL,\n\t\"redirect_uri\" text NOT NULL,\n\t\"expires_at\" timestamp with time zone NOT NULL,\n\t\"created_at\" timestamp with time zone DEFAULT now() NOT NULL,\n\tCONSTRAINT \"x_oauth_states_state_hash_unique\" UNIQUE(\"state_hash\")\n);",
      "ALTER TABLE \"activity_log\" ADD CONSTRAINT \"activity_log_user_id_users_id_fk\" FOREIGN KEY (\"user_id\") REFERENCES \"public\".\"users\"(\"id\") ON DELETE cascade ON UPDATE no action;",
      "ALTER TABLE \"sessions\" ADD CONSTRAINT \"sessions_user_id_users_id_fk\" FOREIGN KEY (\"user_id\") REFERENCES \"public\".\"users\"(\"id\") ON DELETE cascade ON UPDATE no action;",
      "ALTER TABLE \"settings\" ADD CONSTRAINT \"settings_user_id_users_id_fk\" FOREIGN KEY (\"user_id\") REFERENCES \"public\".\"users\"(\"id\") ON DELETE cascade ON UPDATE no action;",
      "ALTER TABLE \"tweets\" ADD CONSTRAINT \"tweets_user_id_users_id_fk\" FOREIGN KEY (\"user_id\") REFERENCES \"public\".\"users\"(\"id\") ON DELETE cascade ON UPDATE no action;",
      "ALTER TABLE \"x_accounts\" ADD CONSTRAINT \"x_accounts_user_id_users_id_fk\" FOREIGN KEY (\"user_id\") REFERENCES \"public\".\"users\"(\"id\") ON DELETE cascade ON UPDATE no action;",
      "ALTER TABLE \"x_oauth_states\" ADD CONSTRAINT \"x_oauth_states_user_id_users_id_fk\" FOREIGN KEY (\"user_id\") REFERENCES \"public\".\"users\"(\"id\") ON DELETE cascade ON UPDATE no action;",
      "CREATE INDEX \"activity_log_user_created_idx\" ON \"activity_log\" USING btree (\"user_id\",\"created_at\");",
      "CREATE INDEX \"sessions_user_id_idx\" ON \"sessions\" USING btree (\"user_id\");",
      "CREATE UNIQUE INDEX \"tweets_user_content_hash_idx\" ON \"tweets\" USING btree (\"user_id\",\"content_hash\");",
      "CREATE INDEX \"tweets_user_status_idx\" ON \"tweets\" USING btree (\"user_id\",\"status\");",
      "CREATE INDEX \"tweets_user_created_idx\" ON \"tweets\" USING btree (\"user_id\",\"created_at\");",
      "CREATE INDEX \"tweets_status_scheduled_idx\" ON \"tweets\" USING btree (\"status\",\"scheduled_for\");",
      "CREATE INDEX \"x_accounts_user_id_idx\" ON \"x_accounts\" USING btree (\"user_id\");",
      "CREATE INDEX \"x_oauth_states_user_id_idx\" ON \"x_oauth_states\" USING btree (\"user_id\");",
    ],
  },
  {
    id: "0001_good_hitman",
    statements: ['ALTER TABLE "settings" ADD COLUMN "post_length" integer DEFAULT 200 NOT NULL;'],
  },
  {
    id: "0002_aspiring_forge",
    statements: [
      'CREATE TABLE "ai_credentials" (\n\t"user_id" text PRIMARY KEY NOT NULL,\n\t"provider" text NOT NULL,\n\t"model" text DEFAULT \'\' NOT NULL,\n\t"api_key_enc" text NOT NULL,\n\t"created_at" timestamp with time zone DEFAULT now() NOT NULL,\n\t"updated_at" timestamp with time zone DEFAULT now() NOT NULL\n);',
      'ALTER TABLE "settings" ADD COLUMN "free_generations_used" integer DEFAULT 0 NOT NULL;',
      'ALTER TABLE "ai_credentials" ADD CONSTRAINT "ai_credentials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;',
    ],
  },
];
