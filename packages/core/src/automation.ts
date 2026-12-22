import { randomUUID } from "node:crypto";
import {
  and,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import {
  activityLog,
  aiCredentials,
  settings as settingsTable,
  systemState,
  tweets,
  users,
  xAccounts,
  xOauthStates,
  sessions,
  type Db,
  type SettingsRow,
  type TweetRow,
  type XAccountRow,
} from "@cadence/db";
import {
  AIError,
  createAiService,
  userAiConfigFromRow,
  type AiService,
  type GenerationProfile,
} from "./ai";
import type { AiConfig, AppConfig } from "./config";
import { decryptSecret, encryptSecret, randomToken } from "./crypto";
import { FREE_GENERATION_LIMIT, MAX_PENDING_QUEUE } from "./options";
import { checkDuplicate, hashTweetContent, validateTweetContent } from "./text";
import {
  buildXPostUrl,
  createXPost,
  refreshXToken,
  XApiError,
} from "./x";

export const WORKER_HEARTBEAT_KEY = "worker_heartbeat";
export const PUBLISH_MAX_ATTEMPTS = 3;
export const PUBLISH_CLAIM_TIMEOUT_MS = 5 * 60_000;
export const CLEANUP_INTERVAL_MS = 60 * 60_000;
export const DEMO_ACCOUNT_TTL_MS = 7 * 24 * 60 * 60_000;

export class GenerationError extends Error {
  code: string;
  constructor(message: string, code = "GENERATION_FAILED") {
    super(message);
    this.name = "GenerationError";
    this.code = code;
  }
}

export interface TickContext {
  config: AppConfig;
  ai: AiService;
  now?: Date;
  fetchImpl?: typeof fetch;
  workerId?: string;
}

export interface TickSummary {
  generated: number;
  published: number;
  simulatedPublished: number;
  failed: number;
  retried: number;
  skipped: number;
}

export function toGenerationProfile(row: SettingsRow): GenerationProfile {
  return {
    niche: row.niche as GenerationProfile["niche"],
    customNiche: row.customNiche,
    keywords: row.keywords ?? [],
    audience: row.audience,
    tone: row.tone,
    style: row.style,
    personality: row.personality,
    intensity: row.intensity,
    language: row.language,
    emojiLevel: row.emojiLevel,
    hashtagLevel: row.hashtagLevel,
    customInstructions: row.customInstructions,
    postLength: row.postLength,
  };
}

export async function logActivity(
  db: Db,
  userId: string,
  type: string,
  message: string,
  meta: Record<string, unknown> = {},
  now = new Date(),
): Promise<void> {
  await db.insert(activityLog).values({
    id: randomUUID(),
    userId,
    type,
    message,
    meta,
    createdAt: now,
  });
}

export async function upsertSystemState(
  db: Db,
  key: string,
  value: Record<string, unknown>,
  now = new Date(),
): Promise<void> {
  await db
    .insert(systemState)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({
      target: systemState.key,
      set: { value, updatedAt: now },
    });
}

export async function getWorkerStatus(
  db: Db,
  intervalMs: number,
  now = new Date(),
): Promise<{ online: boolean; lastSeenAt: string | null; workerId: string | null }> {
  const rows = await db
    .select()
    .from(systemState)
    .where(eq(systemState.key, WORKER_HEARTBEAT_KEY))
    .limit(1);
  const row = rows[0];
  if (!row) return { online: false, lastSeenAt: null, workerId: null };
  const staleAfter = Math.max(45_000, intervalMs * 3 + 5_000);
  const workerId = typeof row.value?.workerId === "string" ? row.value.workerId : null;
  return {
    online: now.getTime() - row.updatedAt.getTime() <= staleAfter,
    lastSeenAt: row.updatedAt.toISOString(),
    workerId,
  };
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  return (
    e.code === "23505" ||
    e.cause?.code === "23505" ||
    /duplicate key|unique constraint/i.test(e.message ?? "") ||
    /duplicate key|unique constraint/i.test(e.cause?.message ?? "")
  );
}

export async function getRecentTweetRows(db: Db, userId: string, limit = 60) {
  return db
    .select({ id: tweets.id, content: tweets.content, status: tweets.status, createdAt: tweets.createdAt })
    .from(tweets)
    .where(eq(tweets.userId, userId))
    .orderBy(desc(tweets.createdAt))
    .limit(limit);
}

export interface GenerationParams {
  ai: AiService;
  trigger: "schedule" | "manual" | "demo_seed";
  now?: Date;
  fetchImpl?: typeof fetch;
  config?: AppConfig;
}

export async function claimFreeGeneration(db: Db, userId: string): Promise<boolean> {
  const rows = await db
    .update(settingsTable)
    .set({ freeGenerationsUsed: sql`${settingsTable.freeGenerationsUsed} + 1` })
    .where(and(eq(settingsTable.userId, userId), lt(settingsTable.freeGenerationsUsed, FREE_GENERATION_LIMIT)))
    .returning({ used: settingsTable.freeGenerationsUsed });
  return rows.length > 0;
}

export async function releaseFreeGeneration(db: Db, userId: string): Promise<void> {
  await db
    .update(settingsTable)
    .set({ freeGenerationsUsed: sql`greatest(${settingsTable.freeGenerationsUsed} - 1, 0)` })
    .where(eq(settingsTable.userId, userId));
}

export function freeGenerationsExhaustedMessage(): string {
  return `You've used your ${FREE_GENERATION_LIMIT} free generations. Connect your own AI API key to continue.`;
}

export async function generateTweetForUser(db: Db, userId: string, params: GenerationParams): Promise<TweetRow> {
  let ai = params.ai;
  let ownKey = false;

  if (params.config) {
    const rows = await db.select().from(aiCredentials).where(eq(aiCredentials.userId, userId)).limit(1);
    const row = rows[0];
    if (row) {
      let ownConfig: AiConfig;
      try {
        ownConfig = userAiConfigFromRow(row, params.config.tokenKey, params.config.aiUserBaseUrl);
      } catch {
        throw new GenerationError(
          "We couldn't read your saved AI key. Re-enter it in Settings to keep generating.",
          "AI_KEY_UNREADABLE",
        );
      }
      ai = createAiService(ownConfig);
      ownKey = true;
    }
  }

  const chargingSharedKey = !ownKey && Boolean(params.config) && !ai.isDemo;
  if (chargingSharedKey && !(await claimFreeGeneration(db, userId))) {
    throw new GenerationError(freeGenerationsExhaustedMessage(), "FREE_GENERATIONS_EXHAUSTED");
  }

  try {
    return await generateTweetWithAi(db, userId, { ...params, ai });
  } catch (error) {
    if (chargingSharedKey) await releaseFreeGeneration(db, userId).catch(() => undefined);
    throw error;
  }
}

async function generateTweetWithAi(
  db: Db,
  userId: string,
  params: { ai: AiService; trigger: "schedule" | "manual" | "demo_seed"; now?: Date; fetchImpl?: typeof fetch },
): Promise<TweetRow> {
  const now = params.now ?? new Date();
  const settingsRows = await db.select().from(settingsTable).where(eq(settingsTable.userId, userId)).limit(1);
  const settings = settingsRows[0];
  if (!settings) throw new GenerationError("Finish setting up your content profile first.", "SETTINGS_MISSING");
  if (settings.niche === "custom" && !settings.customNiche.trim()) {
    throw new GenerationError("Add your custom niche before generating posts.", "NICHE_REQUIRED");
  }

  const mode = settings.publishingMode === "auto" ? "auto" : "manual";
  if (mode === "auto") {
    const accounts = await db.select().from(xAccounts).where(eq(xAccounts.userId, userId)).limit(1);
    const account = accounts[0];
    if (!account) throw new GenerationError("Connect your X account before using Autopilot.", "X_NOT_CONNECTED");
    if (account.needsReconnect && !account.isSimulated) {
      throw new GenerationError("Reconnect your X account before using Autopilot.", "X_RECONNECT_REQUIRED");
    }
  }

  const recentRows = await getRecentTweetRows(db, userId, 60);
  const recentPosts = recentRows
    .filter((row) => row.status !== "rejected" && row.status !== "cancelled")
    .slice(0, 20)
    .map((row) => row.content);
  const existing = recentRows.map((row) => ({ id: row.id, content: row.content }));
  const profile = toGenerationProfile(settings);
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const candidates = await params.ai.generate(profile, {
      recentPosts,
      count: 3,
      fetchImpl: params.fetchImpl,
      now,
    });
    for (const candidate of candidates) {
      const validation = validateTweetContent(candidate.text);
      if (!validation.ok) continue;
      const content = validation.content;
      const duplicate = checkDuplicate(content, existing);
      if (duplicate.duplicate) continue;
      const contentHash = hashTweetContent(content);
      const sameHash = await db
        .select({ id: tweets.id })
        .from(tweets)
        .where(and(eq(tweets.userId, userId), eq(tweets.contentHash, contentHash)))
        .limit(1);
      if (sameHash.length > 0) continue;

      const isAuto = mode === "auto";
      try {
        const inserted = await db
          .insert(tweets)
          .values({
            id: randomUUID(),
            userId,
            content,
            topic: candidate.topic.slice(0, 80),
            angle: candidate.angle.slice(0, 80),
            status: isAuto ? "queued" : "pending",
            queueReason: isAuto ? "auto_schedule" : null,
            scheduledFor: isAuto ? now : null,
            contentHash,
            source: "ai",
            meta: {
              provider: params.ai.provider,
              model: params.ai.model,
              demo: params.ai.isDemo,
              trigger: params.trigger,
            },
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        const tweet = inserted[0];
        if (isAuto) {
          await logActivity(
            db,
            userId,
            "tweet_queued",
            params.trigger === "schedule"
              ? "Autopilot wrote a new post and queued it to publish."
              : "New post queued for publishing.",
            { tweetId: tweet.id, topic: tweet.topic },
            now,
          );
        } else {
          await logActivity(
            db,
            userId,
            "tweet_generated",
            "A new draft is ready for your review.",
            { tweetId: tweet.id, topic: tweet.topic },
            now,
          );
        }
        return tweet;
      } catch (error) {
        if (isUniqueViolation(error)) continue;
        throw error;
      }
    }
    lastError = new GenerationError(
      "We couldn't find a fresh angle that wasn't too close to a recent post. Try again, or tweak your niche or voice.",
      "DUPLICATE_EXHAUSTED",
    );
  }
  if (lastError instanceof AIError) throw lastError;
  throw lastError instanceof Error ? lastError : new GenerationError("Tweet generation failed.", "GENERATION_FAILED");
}

interface PublishContext {
  db: Db;
  config: AppConfig;
  now: Date;
  fetchImpl?: typeof fetch;
}

async function markTweetFailed(
  db: Db,
  tweet: TweetRow,
  errorCode: string,
  errorMessage: string,
  now: Date,
): Promise<void> {
  await db
    .update(tweets)
    .set({ status: "failed", errorCode, errorMessage: errorMessage.slice(0, 500), updatedAt: now })
    .where(eq(tweets.id, tweet.id));
  await logActivity(
    db,
    tweet.userId,
    "tweet_failed",
    "A post couldn't be published.",
    { tweetId: tweet.id, errorCode, errorMessage: errorMessage.slice(0, 200) },
    now,
  );
}

async function pauseAutomation(
  db: Db,
  userId: string,
  message: string,
  reason: string,
  now: Date,
): Promise<void> {
  const rows = await db
    .update(settingsTable)
    .set({ automationStatus: "paused", updatedAt: now })
    .where(and(eq(settingsTable.userId, userId), eq(settingsTable.automationStatus, "active")))
    .returning({ userId: settingsTable.userId });
  if (rows.length > 0) {
    await logActivity(db, userId, "automation_paused", message, { reason }, now);
  }
}

async function ensureAccessToken(
  db: Db,
  account: XAccountRow,
  config: AppConfig,
  now: Date,
  fetchImpl?: typeof fetch,
): Promise<string> {
  if (!account.accessTokenEnc) {
    throw new XApiError("X authorization is missing. Reconnect your X account.", {
      kind: "auth",
      code: "X_UNAUTHORIZED",
    });
  }
  let accessToken: string;
  try {
    accessToken = decryptSecret(account.accessTokenEnc, config.tokenKey);
  } catch {
    throw new XApiError("X authorization couldn't be read. Reconnect your X account.", {
      kind: "auth",
      code: "X_UNAUTHORIZED",
    });
  }
  const expiringSoon =
    account.tokenExpiresAt && account.tokenExpiresAt.getTime() <= now.getTime() + 60_000;
  if (!expiringSoon) return accessToken;

  if (!account.refreshTokenEnc) {
    if (account.tokenExpiresAt && account.tokenExpiresAt.getTime() <= now.getTime()) {
      throw new XApiError("X authorization expired. Reconnect your X account.", {
        kind: "auth",
        code: "X_UNAUTHORIZED",
      });
    }
    return accessToken;
  }

  let refreshToken: string;
  try {
    refreshToken = decryptSecret(account.refreshTokenEnc, config.tokenKey);
  } catch {
    throw new XApiError("X authorization couldn't be read. Reconnect your X account.", {
      kind: "auth",
      code: "X_UNAUTHORIZED",
    });
  }

  try {
    const token = await refreshXToken({
      clientId: config.x.clientId,
      clientSecret: config.x.clientSecret || undefined,
      refreshToken,
      apiBaseUrl: config.x.apiBaseUrl,
      fetchImpl,
    });
    const expiresAt = token.expiresIn ? new Date(now.getTime() + token.expiresIn * 1000) : account.tokenExpiresAt;
    await db
      .update(xAccounts)
      .set({
        accessTokenEnc: encryptSecret(token.accessToken, config.tokenKey),
        refreshTokenEnc: token.refreshToken
          ? encryptSecret(token.refreshToken, config.tokenKey)
          : account.refreshTokenEnc,
        tokenExpiresAt: expiresAt,
        scopes: token.scope || account.scopes,
        needsReconnect: false,
        updatedAt: now,
      })
      .where(eq(xAccounts.id, account.id));
    return token.accessToken;
  } catch (error) {
    if (error instanceof XApiError && (error.kind === "auth" || error.kind === "client")) {
      await db
        .update(xAccounts)
        .set({ needsReconnect: true, updatedAt: now })
        .where(eq(xAccounts.id, account.id));
      throw new XApiError("X authorization expired. Reconnect your X account.", {
        kind: "auth",
        code: "X_UNAUTHORIZED",
        detail: error.detail,
      });
    }
    throw error;
  }
}

async function publishClaimedTweet(
  ctx: PublishContext,
  tweet: TweetRow,
  summary: TickSummary,
): Promise<void> {
  const { db, config, now } = ctx;
  const settingsRows = await db.select().from(settingsTable).where(eq(settingsTable.userId, tweet.userId)).limit(1);
  const settings = settingsRows[0];
  const accountRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, tweet.userId)).limit(1);
  const account = accountRows[0];

  const autoModeActive = settings?.publishingMode === "auto" && settings.automationStatus === "active";

  if (!account) {
    await markTweetFailed(
      db,
      tweet,
      "x_not_connected",
      "Connect your X account in Settings, then retry this post.",
      now,
    );
    summary.failed += 1;
    if (tweet.queueReason === "auto_schedule" && autoModeActive) {
      await pauseAutomation(
        db,
        tweet.userId,
        "Autopilot paused because your X account isn't connected.",
        "x_not_connected",
        now,
      );
    }
    return;
  }

  if (account.isSimulated) {
    const xTweetId = `sim_${now.getTime().toString(36)}${randomToken(4).replace(/[^a-zA-Z0-9]/g, "").slice(0, 6)}`;
    await db
      .update(tweets)
      .set({
        status: "published",
        xTweetId,
        xUrl: null,
        publishedAt: now,
        errorCode: null,
        errorMessage: null,
        isSample: false,
        updatedAt: now,
      })
      .where(eq(tweets.id, tweet.id));
    await logActivity(
      db,
      tweet.userId,
      "tweet_published",
      "Post published to your simulated X account.",
      { tweetId: tweet.id, xTweetId, simulated: true, topic: tweet.topic },
      now,
    );
    summary.published += 1;
    summary.simulatedPublished += 1;
    return;
  }

  if (account.needsReconnect) {
    await markTweetFailed(
      db,
      tweet,
      "x_reconnect_required",
      "X authorization expired. Reconnect your X account, then retry this post.",
      now,
    );
    summary.failed += 1;
    if (autoModeActive) {
      await pauseAutomation(
        db,
        tweet.userId,
        "Autopilot paused because your X account needs to be reconnected.",
        "x_reconnect_required",
        now,
      );
    }
    return;
  }

  if (!config.x.clientId) {
    await markTweetFailed(
      db,
      tweet,
      "x_not_configured",
      "X API credentials aren't configured on this server yet.",
      now,
    );
    summary.failed += 1;
    if (autoModeActive) {
      await pauseAutomation(
        db,
        tweet.userId,
        "Autopilot paused because X API credentials aren't configured.",
        "x_not_configured",
        now,
      );
    }
    return;
  }

  try {
    const accessToken = await ensureAccessToken(db, account, config, now, ctx.fetchImpl);
    const result = await createXPost(accessToken, tweet.content, {
      apiBaseUrl: config.x.apiBaseUrl,
      fetchImpl: ctx.fetchImpl,
    });
    const xUrl = buildXPostUrl(account.username, result.id);
    await db
      .update(tweets)
      .set({
        status: "published",
        xTweetId: result.id,
        xUrl,
        publishedAt: now,
        errorCode: null,
        errorMessage: null,
        isSample: false,
        updatedAt: now,
      })
      .where(eq(tweets.id, tweet.id));
    await logActivity(
      db,
      tweet.userId,
      "tweet_published",
      "Post published to X.",
      { tweetId: tweet.id, xTweetId: result.id, url: xUrl, topic: tweet.topic },
      now,
    );
    summary.published += 1;
  } catch (error) {
    if (error instanceof XApiError) {
      if (error.kind === "rate_limit") {
        if (tweet.attemptCount < PUBLISH_MAX_ATTEMPTS) {
          const retryAt = new Date(now.getTime() + (error.retryAfterMs ?? 5 * 60_000));
          await db
            .update(tweets)
            .set({
              status: "queued",
              scheduledFor: retryAt,
              errorCode: "x_rate_limited",
              errorMessage: "X rate-limited this post — retrying automatically.",
              updatedAt: now,
            })
            .where(eq(tweets.id, tweet.id));
          await logActivity(
            db,
            tweet.userId,
            "tweet_retry_scheduled",
            "X rate-limited a post. It's queued to retry automatically.",
            { tweetId: tweet.id, retryAt: retryAt.toISOString() },
            now,
          );
          summary.retried += 1;
          return;
        }
        await markTweetFailed(
          db,
          tweet,
          "x_rate_limited",
          "X kept rate-limiting this post. Try again in a little while.",
          now,
        );
        summary.failed += 1;
        return;
      }

      if (error.kind === "auth") {
        await db
          .update(xAccounts)
          .set({ needsReconnect: true, updatedAt: now })
          .where(eq(xAccounts.id, account.id));
        await markTweetFailed(
          db,
          tweet,
          "x_reconnect_required",
          "X authorization expired. Reconnect your X account, then retry this post.",
          now,
        );
        summary.failed += 1;
        if (autoModeActive) {
          await pauseAutomation(
            db,
            tweet.userId,
            "Autopilot paused because your X account needs to be reconnected.",
            "x_reconnect_required",
            now,
          );
        }
        return;
      }

      if (error.kind === "billing") {
        await markTweetFailed(
          db,
          tweet,
          "x_credits_exhausted",
          "X API credits for this app are used up. Add credits in the X developer console, then retry this post.",
          now,
        );
        summary.failed += 1;
        if (autoModeActive) {
          await pauseAutomation(
            db,
            tweet.userId,
            "Autopilot paused because the X API credits for this app are used up.",
            "x_credits_exhausted",
            now,
          );
        }
        return;
      }

      if (!error.uncertain && (error.kind === "network" || error.kind === "server") && tweet.attemptCount < PUBLISH_MAX_ATTEMPTS) {
        const retryAt = new Date(now.getTime() + Math.min(10 * 60_000, 60_000 * tweet.attemptCount));
        await db
          .update(tweets)
          .set({
            status: "queued",
            scheduledFor: retryAt,
            errorCode: "x_temporary_error",
            errorMessage: "X couldn't be reached — retrying automatically.",
            updatedAt: now,
          })
          .where(eq(tweets.id, tweet.id));
        await logActivity(
          db,
          tweet.userId,
          "tweet_retry_scheduled",
          "A post hit a temporary X error. It's queued to retry automatically.",
          { tweetId: tweet.id, retryAt: retryAt.toISOString() },
          now,
        );
        summary.retried += 1;
        return;
      }

      const code = error.uncertain ? "publish_uncertain" : error.code.toLowerCase();
      const message = error.uncertain
        ? "X didn't confirm whether this post was published. Check your X profile before retrying."
        : error.message;
      await markTweetFailed(db, tweet, code, message, now);
      summary.failed += 1;
      return;
    }

    await markTweetFailed(
      db,
      tweet,
      "publish_failed",
      "Something went wrong while publishing. Check your X account, then retry.",
      now,
    );
    console.error("[cadence] Unexpected publish error:", error);
    summary.failed += 1;
  }
}

export async function processQueuedTweets(ctx: PublishContext, summary: TickSummary): Promise<void> {
  const { db, now } = ctx;
  const due = await db
    .select()
    .from(tweets)
    .where(
      and(
        eq(tweets.status, "queued"),
        or(isNull(tweets.scheduledFor), lte(tweets.scheduledFor, now)),
      ),
    )
    .orderBy(tweets.scheduledFor, tweets.createdAt)
    .limit(30);

  for (const candidate of due) {
    if (candidate.queueReason === "auto_schedule") {
      const settingRows = await db
        .select({ automationStatus: settingsTable.automationStatus, publishingMode: settingsTable.publishingMode })
        .from(settingsTable)
        .where(eq(settingsTable.userId, candidate.userId))
        .limit(1);
      const setting = settingRows[0];
      // Autopilot-generated posts wait while automation is paused; they are not lost or failed.
      if (!setting || setting.automationStatus !== "active" || setting.publishingMode !== "auto") {
        summary.skipped += 1;
        continue;
      }
    }

    const claimed = await db
      .update(tweets)
      .set({
        status: "publishing",
        attemptCount: sql`${tweets.attemptCount} + 1`,
        updatedAt: now,
      })
      .where(and(eq(tweets.id, candidate.id), eq(tweets.status, "queued")))
      .returning();
    const tweet = claimed[0];
    if (!tweet) continue;

    try {
      await publishClaimedTweet(ctx, tweet, summary);
    } catch (error) {
      console.error("[cadence] Publish handler failed:", error);
      try {
        await markTweetFailed(
          db,
          tweet,
          "publish_failed",
          "Something went wrong while publishing. Check your X account, then retry.",
          now,
        );
      } catch {
        // If even the failure update fails, the stale-publishing recovery will pick it up later.
      }
      summary.failed += 1;
    }
  }
}

export async function recoverStalePublishing(db: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - PUBLISH_CLAIM_TIMEOUT_MS);
  const stale = await db
    .update(tweets)
    .set({
      status: "failed",
      errorCode: "publish_uncertain",
      errorMessage: "Publishing was interrupted before X confirmed the result. Check your X profile before retrying.",
      updatedAt: now,
    })
    .where(and(eq(tweets.status, "publishing"), lt(tweets.updatedAt, cutoff)))
    .returning({ id: tweets.id, userId: tweets.userId });
  for (const row of stale) {
    await logActivity(
      db,
      row.userId,
      "tweet_failed",
      "A publish attempt was interrupted. Check your X profile before retrying.",
      { tweetId: row.id, errorCode: "publish_uncertain", recovered: true },
      now,
    );
  }
  return stale.length;
}

export async function processDueSchedules(
  db: Db,
  params: { ai: AiService; now: Date; fetchImpl?: typeof fetch; config: AppConfig },
  summary: TickSummary,
): Promise<void> {
  const { ai, now, fetchImpl, config } = params;
  const due = await db
    .select({ settings: settingsTable })
    .from(settingsTable)
    .innerJoin(users, eq(users.id, settingsTable.userId))
    .where(
      and(
        eq(settingsTable.automationStatus, "active"),
        sql`${settingsTable.onboardingCompletedAt} IS NOT NULL`,
        lte(settingsTable.nextRunAt, now),
      ),
    )
    .orderBy(settingsTable.nextRunAt)
    .limit(20);

  for (const row of due) {
    const current = row.settings;
    const intervalMs = Math.max(60, current.intervalMinutes) * 60_000;
    const nextRunAt = new Date(now.getTime() + intervalMs);
    const claimCondition = current.nextRunAt
      ? and(
          eq(settingsTable.userId, current.userId),
          eq(settingsTable.automationStatus, "active"),
          eq(settingsTable.nextRunAt, current.nextRunAt),
        )
      : and(
          eq(settingsTable.userId, current.userId),
          eq(settingsTable.automationStatus, "active"),
          isNull(settingsTable.nextRunAt),
        );
    const claimed = await db
      .update(settingsTable)
      .set({ nextRunAt, lastRunAt: now, updatedAt: now })
      .where(claimCondition)
      .returning();
    if (claimed.length === 0) continue;

    const mode = current.publishingMode === "auto" ? "auto" : "manual";

    if (mode === "auto") {
      const accounts = await db.select().from(xAccounts).where(eq(xAccounts.userId, current.userId)).limit(1);
      const account = accounts[0];
      if (!account || (account.needsReconnect && !account.isSimulated)) {
        await pauseAutomation(
          db,
          current.userId,
          !account
            ? "Autopilot paused because your X account isn't connected."
            : "Autopilot paused because your X account needs to be reconnected.",
          !account ? "x_not_connected" : "x_reconnect_required",
          now,
        );
        summary.skipped += 1;
        continue;
      }
    } else {
      const pendingRows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(tweets)
        .where(and(eq(tweets.userId, current.userId), eq(tweets.status, "pending")));
      const pendingCount = Number(pendingRows[0]?.count ?? 0);
      if (pendingCount >= MAX_PENDING_QUEUE) {
        await logActivity(
          db,
          current.userId,
          "queue_full",
          "Your approval queue is full, so this slot was skipped. Review a few drafts to keep posts coming.",
          { pendingCount },
          now,
        );
        summary.skipped += 1;
        continue;
      }
    }

    try {
      await generateTweetForUser(db, current.userId, { ai, trigger: "schedule", now, fetchImpl, config });
      summary.generated += 1;
    } catch (error) {
      const friendly =
        error instanceof AIError || error instanceof GenerationError
          ? error.message
          : "Couldn't generate a post for this slot. We'll try again next time.";
      const code =
        error instanceof AIError || error instanceof GenerationError ? error.code : "GENERATION_FAILED";
      await logActivity(
        db,
        current.userId,
        "generation_failed",
        friendly,
        { code, detail: error instanceof Error ? error.message.slice(0, 200) : undefined },
        now,
      );
      if (
        error instanceof GenerationError &&
        ["X_NOT_CONNECTED", "X_RECONNECT_REQUIRED", "FREE_GENERATIONS_EXHAUSTED", "AI_KEY_UNREADABLE"].includes(error.code)
      ) {
        await pauseAutomation(db, current.userId, friendly, error.code.toLowerCase(), now);
      }
      summary.skipped += 1;
    }
  }
}

export async function maybeCleanup(db: Db, now: Date): Promise<void> {
  const rows = await db
    .select()
    .from(systemState)
    .where(eq(systemState.key, "last_cleanup_at"))
    .limit(1);
  const last = rows[0]?.updatedAt?.getTime() ?? 0;
  if (now.getTime() - last < CLEANUP_INTERVAL_MS) return;
  await upsertSystemState(db, "last_cleanup_at", { at: now.toISOString() }, now);
  await db.delete(xOauthStates).where(lt(xOauthStates.expiresAt, now));
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  const demoCutoff = new Date(now.getTime() - DEMO_ACCOUNT_TTL_MS);
  await db.delete(users).where(and(eq(users.isDemo, true), lt(users.createdAt, demoCutoff)));
}

export async function runTick(db: Db, ctx: TickContext): Promise<TickSummary> {
  const now = ctx.now ?? new Date();
  const summary: TickSummary = { generated: 0, published: 0, simulatedPublished: 0, failed: 0, retried: 0, skipped: 0 };

  await upsertSystemState(
    db,
    WORKER_HEARTBEAT_KEY,
    {
      workerId: ctx.workerId ?? "worker",
      pid: process.pid,
      intervalMs: ctx.config.workerIntervalMs,
      at: now.toISOString(),
    },
    now,
  );

  try {
    await recoverStalePublishing(db, now);
  } catch (error) {
    console.error("[cadence] Stale publishing recovery failed:", error);
  }

  try {
    await processDueSchedules(db, { ai: ctx.ai, now, fetchImpl: ctx.fetchImpl, config: ctx.config }, summary);
  } catch (error) {
    console.error("[cadence] Due schedule processing failed:", error);
  }

  try {
    await processQueuedTweets({ db, config: ctx.config, now, fetchImpl: ctx.fetchImpl }, summary);
  } catch (error) {
    console.error("[cadence] Queued tweet processing failed:", error);
  }

  try {
    await maybeCleanup(db, now);
  } catch (error) {
    console.error("[cadence] Cleanup failed:", error);
  }

  return summary;
}

export async function getOrCreateSettings(db: Db, userId: string): Promise<SettingsRow> {
  const existing = await db.select().from(settingsTable).where(eq(settingsTable.userId, userId)).limit(1);
  if (existing[0]) return existing[0];
  const now = new Date();
  const inserted = await db
    .insert(settingsTable)
    .values({ userId, createdAt: now, updatedAt: now })
    .onConflictDoNothing()
    .returning();
  if (inserted[0]) return inserted[0];
  const again = await db.select().from(settingsTable).where(eq(settingsTable.userId, userId)).limit(1);
  return again[0];
}

export { inArray };
