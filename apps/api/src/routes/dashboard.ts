import { Hono } from "hono";
import { and, desc, eq, gte, or } from "drizzle-orm";
import { activityLog, tweets, xAccounts } from "@cadence/db";
import { getOrCreateSettings, getWorkerStatus, publicConfig } from "@cadence/core";
import { authOf, requireAuth, type AppEnv } from "../context";
import { publicUser, serializeSettings } from "../services/auth";
import { buildAiStatus } from "../services/ai-status";
import { getTweetCounts, publicXAccount, serializeTweet } from "../services/serializers";

const DAY_MS = 24 * 60 * 60_000;

function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function dashboardRoutes() {
  const router = new Hono<AppEnv>();

  router.get("/", requireAuth, async (c) => {
    const { db, config, now } = { db: c.get("db"), config: c.get("config"), now: c.get("now") };
    const auth = authOf(c);
    const settings = await getOrCreateSettings(db, auth.user.id);
    const accountRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, auth.user.id)).limit(1);
    const account = accountRows[0] ?? null;
    const counts = await getTweetCounts(db, auth.user.id);
    const worker = await getWorkerStatus(db, config.workerIntervalMs, now);
    const ai = await buildAiStatus(db, auth.user.id, config, settings);

    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const chartStart = new Date(todayUtc.getTime() - 13 * DAY_MS);
    const last7Start = new Date(now.getTime() - 7 * DAY_MS);
    const rows = await db
      .select({
        status: tweets.status,
        createdAt: tweets.createdAt,
        publishedAt: tweets.publishedAt,
      })
      .from(tweets)
      .where(
        and(
          eq(tweets.userId, auth.user.id),
          or(gte(tweets.createdAt, chartStart), gte(tweets.publishedAt, chartStart)),
        ),
      )
      .limit(1000);

    const buckets = new Map<string, { date: string; label: string; generated: number; published: number }>();
    for (let i = 0; i < 14; i += 1) {
      const date = new Date(chartStart.getTime() + i * DAY_MS);
      const key = utcDayKey(date);
      buckets.set(key, {
        date: key,
        label: new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(date),
        generated: 0,
        published: 0,
      });
    }
    let generatedLast7Days = 0;
    let publishedLast7Days = 0;
    for (const row of rows) {
      if (row.createdAt.getTime() >= chartStart.getTime()) {
        const bucket = buckets.get(utcDayKey(row.createdAt));
        if (bucket) bucket.generated += 1;
      }
      if (row.publishedAt && row.publishedAt.getTime() >= chartStart.getTime()) {
        const bucket = buckets.get(utcDayKey(row.publishedAt));
        if (bucket) bucket.published += 1;
      }
      if (row.createdAt.getTime() >= last7Start.getTime()) generatedLast7Days += 1;
      if (row.publishedAt && row.publishedAt.getTime() >= last7Start.getTime()) publishedLast7Days += 1;
    }

    const pendingRows = await db
      .select()
      .from(tweets)
      .where(and(eq(tweets.userId, auth.user.id), eq(tweets.status, "pending")))
      .orderBy(desc(tweets.createdAt))
      .limit(3);
    const activityRows = await db
      .select()
      .from(activityLog)
      .where(eq(activityLog.userId, auth.user.id))
      .orderBy(desc(activityLog.createdAt))
      .limit(8);

    return c.json({
      user: publicUser(auth.user),
      settings: serializeSettings(settings),
      xAccount: publicXAccount(account),
      config: publicConfig(config),
      ai,
      onboardingCompleted: Boolean(settings.onboardingCompletedAt),
      counts,
      stats: {
        published: counts.published,
        pending: counts.pending,
        queued: counts.queued,
        failed: counts.failed,
        publishedLast7Days,
        generatedLast7Days,
      },
      worker,
      pendingPreview: pendingRows.map(serializeTweet),
      recentActivity: activityRows.map((row) => ({
        id: row.id,
        type: row.type,
        message: row.message,
        meta: row.meta,
        createdAt: row.createdAt.toISOString(),
      })),
      chart: Array.from(buckets.values()),
      serverTime: now.toISOString(),
    });
  });

  return router;
}
