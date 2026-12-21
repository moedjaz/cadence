import { and, eq, sql } from "drizzle-orm";
import { tweets, type Db, type TweetRow, type XAccountRow } from "@cadence/db";
import { countWords } from "@cadence/core";

export function publicXAccount(account: XAccountRow | null | undefined) {
  if (!account) return null;
  return {
    xUserId: account.xUserId,
    username: account.username,
    name: account.name,
    profileImageUrl: account.profileImageUrl,
    isSimulated: account.isSimulated,
    needsReconnect: account.needsReconnect,
    scopes: account.scopes,
    connectedAt: account.connectedAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
  };
}

export function serializeTweet(row: TweetRow) {
  return {
    id: row.id,
    content: row.content,
    wordCount: countWords(row.content),
    topic: row.topic,
    angle: row.angle,
    status: row.status,
    queueReason: row.queueReason,
    scheduledFor: row.scheduledFor ? row.scheduledFor.toISOString() : null,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    xTweetId: row.xTweetId,
    xUrl: row.xUrl,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    attemptCount: row.attemptCount,
    editedByUser: row.editedByUser,
    source: row.source,
    isSample: row.isSample,
    simulated: row.status === "published" && !row.xUrl && !row.isSample,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getTweetCounts(db: Db, userId: string) {
  const rows = await db
    .select({ status: tweets.status, count: sql<number>`count(*)::int` })
    .from(tweets)
    .where(eq(tweets.userId, userId))
    .groupBy(tweets.status);
  const byStatus: Record<string, number> = {};
  for (const row of rows) byStatus[row.status] = Number(row.count);
  const pending = byStatus.pending ?? 0;
  const queued = (byStatus.queued ?? 0) + (byStatus.publishing ?? 0);
  const published = byStatus.published ?? 0;
  const failed = byStatus.failed ?? 0;
  const archived = (byStatus.rejected ?? 0) + (byStatus.cancelled ?? 0);
  return {
    pending,
    queued,
    published,
    failed,
    archived,
    all: pending + queued + published + failed + archived,
  };
}

export async function countPendingTweets(db: Db, userId: string): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(tweets)
    .where(and(eq(tweets.userId, userId), eq(tweets.status, "pending")));
  return Number(rows[0]?.count ?? 0);
}
