import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
);

export const settings = pgTable("settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  niche: text("niche").notNull().default("ai"),
  customNiche: text("custom_niche").notNull().default(""),
  audience: text("audience").notNull().default(""),
  keywords: jsonb("keywords").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  tone: text("tone").notNull().default("Analytical"),
  style: text("style").notNull().default("Insight-led"),
  personality: text("personality").notNull().default("Builder"),
  intensity: integer("intensity").notNull().default(3),
  language: text("language").notNull().default("English"),
  emojiLevel: text("emoji_level").notNull().default("sparing"),
  hashtagLevel: text("hashtag_level").notNull().default("none"),
  customInstructions: text("custom_instructions").notNull().default(""),
  postLength: integer("post_length").notNull().default(200),
  freeGenerationsUsed: integer("free_generations_used").notNull().default(0),
  timezone: text("timezone").notNull().default("UTC"),
  intervalMinutes: integer("interval_minutes").notNull().default(210),
  publishingMode: text("publishing_mode").notNull().default("manual"),
  automationStatus: text("automation_status").notNull().default("paused"),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const xAccounts = pgTable(
  "x_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    xUserId: text("x_user_id").notNull(),
    username: text("username").notNull(),
    name: text("name").notNull(),
    profileImageUrl: text("profile_image_url"),
    accessTokenEnc: text("access_token_enc"),
    refreshTokenEnc: text("refresh_token_enc"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    scopes: text("scopes").notNull().default(""),
    isSimulated: boolean("is_simulated").notNull().default(false),
    needsReconnect: boolean("needs_reconnect").notNull().default(false),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("x_accounts_user_id_idx").on(table.userId)],
);

export const aiCredentials = pgTable("ai_credentials", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  model: text("model").notNull().default(""),
  apiKeyEnc: text("api_key_enc").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const xOauthStates = pgTable(
  "x_oauth_states",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    stateHash: text("state_hash").notNull().unique(),
    codeVerifier: text("code_verifier").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("x_oauth_states_user_id_idx").on(table.userId)],
);

export const tweets = pgTable(
  "tweets",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    topic: text("topic").notNull().default(""),
    angle: text("angle").notNull().default(""),
    status: text("status").notNull().default("pending"),
    queueReason: text("queue_reason"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    xTweetId: text("x_tweet_id"),
    xUrl: text("x_url"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    attemptCount: integer("attempt_count").notNull().default(0),
    contentHash: text("content_hash").notNull(),
    editedByUser: boolean("edited_by_user").notNull().default(false),
    source: text("source").notNull().default("ai"),
    isSample: boolean("is_sample").notNull().default(false),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("tweets_user_content_hash_idx").on(table.userId, table.contentHash),
    index("tweets_user_status_idx").on(table.userId, table.status),
    index("tweets_user_created_idx").on(table.userId, table.createdAt),
    index("tweets_status_scheduled_idx").on(table.status, table.scheduledFor),
  ],
);

export const activityLog = pgTable(
  "activity_log",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    message: text("message").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("activity_log_user_created_idx").on(table.userId, table.createdAt)],
);

export const systemState = pgTable("system_state", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const schema = {
  users,
  sessions,
  settings,
  aiCredentials,
  xAccounts,
  xOauthStates,
  tweets,
  activityLog,
  systemState,
};

export type UserRow = typeof users.$inferSelect;
export type SettingsRow = typeof settings.$inferSelect;
export type AiCredentialRow = typeof aiCredentials.$inferSelect;
export type XAccountRow = typeof xAccounts.$inferSelect;
export type TweetRow = typeof tweets.$inferSelect;
export type ActivityRow = typeof activityLog.$inferSelect;
export type NewTweetRow = typeof tweets.$inferInsert;
