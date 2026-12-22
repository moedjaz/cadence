import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { activityLog, settings as settingsTable, tweets, xAccounts, type Db, type TweetRow } from "@cadence/db";
import {
  AIError,
  GenerationError,
  TWEET_VIEWS,
  checkDuplicate,
  generateTweetForUser,
  getOrCreateSettings,
  getRecentTweetRows,
  hashTweetContent,
  logActivity,
  validateTweetContent,
  type TweetView,
} from "@cadence/core";
import { authOf, requireAuth, type AppContext, type AppEnv } from "../context";
import { clientIp, readJson } from "../services/http";
import type { RateLimiter } from "../services/rate-limit";
import { getTweetCounts, serializeTweet } from "../services/serializers";
import { retrySchema, tweetContentSchema } from "../validation";

async function findDuplicate(
  db: Db,
  userId: string,
  content: string,
  excludeId?: string,
): Promise<{ duplicate: boolean; reason?: string | null }> {
  const recent = await getRecentTweetRows(db, userId, 80);
  const check = checkDuplicate(
    content,
    recent.map((row) => ({ id: row.id, content: row.content })),
    { excludeId },
  );
  if (check.duplicate) return { duplicate: true, reason: check.reason };
  const hash = hashTweetContent(content);
  const sameHash = await db
    .select({ id: tweets.id })
    .from(tweets)
    .where(and(eq(tweets.userId, userId), eq(tweets.contentHash, hash)))
    .limit(5);
  if (sameHash.some((row) => row.id !== excludeId)) return { duplicate: true, reason: "exact" };
  return { duplicate: false, reason: null };
}

async function loadOwnedTweet(db: Db, userId: string, id: string): Promise<TweetRow | null> {
  const rows = await db
    .select()
    .from(tweets)
    .where(and(eq(tweets.id, id), eq(tweets.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

function generationErrorResponse(c: AppContext, error: unknown) {
  if (error instanceof AIError || error instanceof GenerationError) {
    const status =
      error.code === "FREE_GENERATIONS_EXHAUSTED"
        ? 402
        : error.code === "X_NOT_CONNECTED" || error.code === "X_RECONNECT_REQUIRED" || error.code === "AI_KEY_UNREADABLE"
          ? 409
          : error.code === "SETTINGS_MISSING" || error.code === "NICHE_REQUIRED"
            ? 400
            : 502;
    if (error instanceof AIError) {
      console.warn(`[cadence] AI generation failed (${error.code}): ${error.detail ?? error.message}`);
    }
    return c.json({ error: error.message, code: error.code }, status as 400 | 402 | 409 | 502);
  }
  console.error("[cadence] Unexpected generation error:", error);
  return c.json({ error: "Couldn't generate a post right now. Please try again.", code: "GENERATION_FAILED" }, 500);
}

export function tweetRoutes(limiter: RateLimiter) {
  const router = new Hono<AppEnv>();

  router.get("/", requireAuth, async (c) => {
    const { db } = { db: c.get("db") };
    const auth = authOf(c);
    const viewRaw = c.req.query("view") ?? "pending";
    if (!TWEET_VIEWS.includes(viewRaw as TweetView)) {
      return c.json({ error: "Unknown content view.", code: "VALIDATION_ERROR" }, 400);
    }
    const view = viewRaw as TweetView;
    const limitRaw = Number(c.req.query("limit") ?? 20);
    const limit = Math.min(50, Math.max(1, Number.isFinite(limitRaw) ? Math.trunc(limitRaw) : 20));
    const cursorRaw = c.req.query("cursor");
    let cursor: { createdAt: Date; id: string } | null = null;
    if (cursorRaw) {
      const sep = cursorRaw.lastIndexOf("|");
      if (sep === -1) return c.json({ error: "Invalid cursor.", code: "VALIDATION_ERROR" }, 400);
      const createdAt = new Date(cursorRaw.slice(0, sep));
      const id = cursorRaw.slice(sep + 1);
      if (Number.isNaN(createdAt.getTime()) || !id) {
        return c.json({ error: "Invalid cursor.", code: "VALIDATION_ERROR" }, 400);
      }
      cursor = { createdAt, id };
    }

    const conditions = [eq(tweets.userId, auth.user.id)];
    if (view === "pending") conditions.push(eq(tweets.status, "pending"));
    else if (view === "queue") conditions.push(inArray(tweets.status, ["queued", "publishing"]));
    else if (view === "published") conditions.push(eq(tweets.status, "published"));
    else if (view === "failed") conditions.push(eq(tweets.status, "failed"));
    else if (view === "archived") conditions.push(inArray(tweets.status, ["rejected", "cancelled"]));
    if (cursor) {
      const cursorCondition = or(
        lt(tweets.createdAt, cursor.createdAt),
        and(eq(tweets.createdAt, cursor.createdAt), lt(tweets.id, cursor.id)),
      );
      if (cursorCondition) conditions.push(cursorCondition);
    }

    const rows = await db
      .select()
      .from(tweets)
      .where(and(...conditions))
      .orderBy(desc(tweets.createdAt), desc(tweets.id))
      .limit(limit + 1);
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];
    const nextCursor = hasMore && last ? `${last.createdAt.toISOString()}|${last.id}` : null;
    const counts = await getTweetCounts(db, auth.user.id);
    return c.json({ items: page.map(serializeTweet), nextCursor, counts });
  });

  router.post("/generate", requireAuth, async (c) => {
    const { db, ai, now, config } = { db: c.get("db"), ai: c.get("ai"), now: c.get("now"), config: c.get("config") };
    const auth = authOf(c);
    const ip = clientIp(c);
    const limit = limiter.check(`generate:${auth.user.id}`, 15, 10 * 60_000);
    const burst = limiter.check(`generate-ip:${ip}`, 40, 10 * 60_000);
    if (!limit.allowed || !burst.allowed) {
      c.header("Retry-After", String(limit.retryAfterSeconds || burst.retryAfterSeconds));
      return c.json({ error: "You're generating posts very quickly. Give it a minute and try again.", code: "RATE_LIMITED" }, 429);
    }
    const settings = await getOrCreateSettings(db, auth.user.id);
    if (!settings.onboardingCompletedAt) {
      return c.json({ error: "Finish setting up your content profile first.", code: "ONBOARDING_REQUIRED" }, 409);
    }
    try {
      const tweet = await generateTweetForUser(db, auth.user.id, { ai, trigger: "manual", now, config });
      return c.json({ tweet: serializeTweet(tweet) }, 201);
    } catch (error) {
      return generationErrorResponse(c, error);
    }
  });

  router.post("/", requireAuth, async (c) => {
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const auth = authOf(c);
    const parsed = await readJson(c, tweetContentSchema);
    if (!parsed.success) return c.json({ error: parsed.error, code: "VALIDATION_ERROR" }, 400);
    const validation = validateTweetContent(parsed.data.content);
    if (!validation.ok) return c.json({ error: validation.error, code: "INVALID_TWEET" }, 400);
    const dup = await findDuplicate(db, auth.user.id, validation.content);
    if (dup.duplicate) {
      return c.json({ error: "That's too close to a post you already have. Try a different angle.", code: "DUPLICATE" }, 409);
    }
    const inserted = await db
      .insert(tweets)
      .values({
        id: randomUUID(),
        userId: auth.user.id,
        content: validation.content,
        topic: "",
        angle: "",
        status: "pending",
        queueReason: null,
        contentHash: hashTweetContent(validation.content),
        source: "manual",
        meta: { manual: true },
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await logActivity(db, auth.user.id, "manual_post_created", "You added a post to your approval queue.", { tweetId: inserted[0].id }, now);
    return c.json({ tweet: serializeTweet(inserted[0]) }, 201);
  });

  router.patch("/:id", requireAuth, async (c) => {
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const auth = authOf(c);
    const tweet = await loadOwnedTweet(db, auth.user.id, c.req.param("id"));
    if (!tweet) return c.json({ error: "Post not found.", code: "NOT_FOUND" }, 404);
    if (tweet.status !== "pending" && tweet.status !== "failed") {
      return c.json({ error: "Only drafts or posts that need attention can be edited.", code: "NOT_EDITABLE" }, 409);
    }
    const parsed = await readJson(c, tweetContentSchema);
    if (!parsed.success) return c.json({ error: parsed.error, code: "VALIDATION_ERROR" }, 400);
    const validation = validateTweetContent(parsed.data.content);
    if (!validation.ok) return c.json({ error: validation.error, code: "INVALID_TWEET" }, 400);
    if (validation.content !== tweet.content) {
      const dup = await findDuplicate(db, auth.user.id, validation.content, tweet.id);
      if (dup.duplicate) {
        return c.json({ error: "That's too close to another post you already have. Try a different angle.", code: "DUPLICATE" }, 409);
      }
    }
    const updated = await db
      .update(tweets)
      .set({
        content: validation.content,
        contentHash: hashTweetContent(validation.content),
        editedByUser: true,
        isSample: false,
        updatedAt: now,
      })
      .where(eq(tweets.id, tweet.id))
      .returning();
    if (tweet.status === "pending") {
      await logActivity(db, auth.user.id, "tweet_edited", "A draft was edited.", { tweetId: tweet.id }, now);
    }
    return c.json({ tweet: serializeTweet(updated[0]) });
  });

  router.post("/:id/approve", requireAuth, async (c) => {
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const auth = authOf(c);
    const tweet = await loadOwnedTweet(db, auth.user.id, c.req.param("id"));
    if (!tweet) return c.json({ error: "Post not found.", code: "NOT_FOUND" }, 404);
    if (tweet.status !== "pending") {
      return c.json({ error: "This post has already been reviewed.", code: "ALREADY_REVIEWED" }, 409);
    }
    const validation = validateTweetContent(tweet.content);
    if (!validation.ok) return c.json({ error: validation.error, code: "INVALID_TWEET" }, 400);

    const accountRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, auth.user.id)).limit(1);
    const account = accountRows[0];
    if (!account) {
      return c.json({ error: "Connect your X account in Settings before approving posts.", code: "X_NOT_CONNECTED" }, 409);
    }
    if (account.needsReconnect && !account.isSimulated) {
      return c.json({ error: "Reconnect your X account in Settings before approving posts.", code: "X_RECONNECT_REQUIRED" }, 409);
    }
    const dup = await findDuplicate(db, auth.user.id, validation.content, tweet.id);
    if (dup.duplicate) {
      return c.json({ error: "This post is too close to another one in your queue or history. Edit it or reject it.", code: "DUPLICATE" }, 409);
    }

    const claimed = await db
      .update(tweets)
      .set({
        status: "queued",
        queueReason: "manual_approve",
        scheduledFor: now,
        errorCode: null,
        errorMessage: null,
        isSample: false,
        updatedAt: now,
      })
      .where(and(eq(tweets.id, tweet.id), eq(tweets.status, "pending")))
      .returning();
    if (!claimed[0]) {
      return c.json({ error: "This post has already been reviewed.", code: "ALREADY_REVIEWED" }, 409);
    }
    await logActivity(db, auth.user.id, "tweet_queued", "Draft approved and queued for publishing.", { tweetId: tweet.id }, now);
    return c.json({ tweet: serializeTweet(claimed[0]) });
  });

  router.post("/:id/reject", requireAuth, async (c) => {
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const auth = authOf(c);
    const tweet = await loadOwnedTweet(db, auth.user.id, c.req.param("id"));
    if (!tweet) return c.json({ error: "Post not found.", code: "NOT_FOUND" }, 404);
    if (tweet.status !== "pending" && tweet.status !== "failed") {
      return c.json({ error: "This post can no longer be rejected.", code: "NOT_REJECTABLE" }, 409);
    }
    const updated = await db
      .update(tweets)
      .set({
        status: "rejected",
        queueReason: null,
        scheduledFor: null,
        errorCode: null,
        errorMessage: null,
        updatedAt: now,
      })
      .where(eq(tweets.id, tweet.id))
      .returning();
    await logActivity(db, auth.user.id, "tweet_rejected", "A draft was rejected.", { tweetId: tweet.id }, now);
    return c.json({ tweet: serializeTweet(updated[0]) });
  });

  router.post("/:id/cancel", requireAuth, async (c) => {
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const auth = authOf(c);
    const tweet = await loadOwnedTweet(db, auth.user.id, c.req.param("id"));
    if (!tweet) return c.json({ error: "Post not found.", code: "NOT_FOUND" }, 404);
    if (tweet.status !== "queued") {
      return c.json({ error: "Only queued posts can be cancelled.", code: "NOT_CANCELLABLE" }, 409);
    }
    const updated = await db
      .update(tweets)
      .set({ status: "cancelled", queueReason: null, scheduledFor: null, errorCode: null, errorMessage: null, updatedAt: now })
      .where(and(eq(tweets.id, tweet.id), eq(tweets.status, "queued")))
      .returning();
    if (!updated[0]) return c.json({ error: "This post is already publishing.", code: "NOT_CANCELLABLE" }, 409);
    await logActivity(db, auth.user.id, "tweet_cancelled", "A queued post was cancelled.", { tweetId: tweet.id }, now);
    return c.json({ tweet: serializeTweet(updated[0]) });
  });

  router.post("/:id/retry", requireAuth, async (c) => {
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const auth = authOf(c);
    const tweet = await loadOwnedTweet(db, auth.user.id, c.req.param("id"));
    if (!tweet) return c.json({ error: "Post not found.", code: "NOT_FOUND" }, 404);
    if (tweet.status !== "failed") {
      return c.json({ error: "Only posts that need attention can be retried.", code: "NOT_RETRYABLE" }, 409);
    }
    const parsed = await readJsonOptional(c, retrySchema);
    if (tweet.errorCode === "publish_uncertain" && !parsed.confirmUncertain) {
      return c.json(
        {
          error: "X may have received this post. Check your X profile first, then confirm the retry.",
          code: "CONFIRM_UNCERTAIN",
        },
        409,
      );
    }
    const accountRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, auth.user.id)).limit(1);
    const account = accountRows[0];
    if (!account) {
      return c.json({ error: "Connect your X account in Settings before retrying posts.", code: "X_NOT_CONNECTED" }, 409);
    }
    if (account.needsReconnect && !account.isSimulated) {
      return c.json({ error: "Reconnect your X account in Settings before retrying posts.", code: "X_RECONNECT_REQUIRED" }, 409);
    }
    const validation = validateTweetContent(tweet.content);
    if (!validation.ok) return c.json({ error: validation.error, code: "INVALID_TWEET" }, 400);
    const dup = await findDuplicate(db, auth.user.id, validation.content, tweet.id);
    if (dup.duplicate) {
      return c.json({ error: "This post is too close to another one in your history. Edit it first.", code: "DUPLICATE" }, 409);
    }
    const updated = await db
      .update(tweets)
      .set({
        status: "queued",
        queueReason: "manual_approve",
        scheduledFor: now,
        errorCode: null,
        errorMessage: null,
        attemptCount: 0,
        isSample: false,
        updatedAt: now,
      })
      .where(and(eq(tweets.id, tweet.id), eq(tweets.status, "failed")))
      .returning();
    if (!updated[0]) return c.json({ error: "This post is no longer retryable.", code: "NOT_RETRYABLE" }, 409);
    await logActivity(db, auth.user.id, "tweet_queued", "Post queued to retry.", { tweetId: tweet.id }, now);
    return c.json({ tweet: serializeTweet(updated[0]) });
  });

  return router;
}

async function readJsonOptional<T>(
  c: AppContext,
  schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false } },
): Promise<T> {
  let body: unknown = {};
  try {
    body = await c.req.json();
  } catch {
    body = {};
  }
  const parsed = schema.safeParse(body);
  return parsed.success ? parsed.data : ({} as T);
}

export { getTweetCounts };
