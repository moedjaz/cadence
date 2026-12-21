import { randomUUID } from "node:crypto";
import { settings as settingsTable, tweets, users, xAccounts, activityLog, type Db, type SettingsRow, type UserRow } from "@cadence/db";
import {
  DEMO_SEED_POSTS,
  X_SCOPE_STRING,
  hashPassword,
  hashTweetContent,
  randomToken,
  validateTweetContent,
} from "@cadence/core";

export async function createDemoAccount(
  db: Db,
  now: Date,
  timezone = "UTC",
): Promise<{ user: UserRow; settings: SettingsRow }> {
  const userId = randomUUID();
  const suffix = randomToken(5).replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 5) || "demo";
  const handle = `alex_${suffix}`;
  const email = `demo-${userId.slice(0, 8)}@demo.cadence.local`;
  const passwordHash = await hashPassword(randomToken(24));

  const userRows = await db
    .insert(users)
    .values({
      id: userId,
      name: "Alex Rivera",
      email,
      passwordHash,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const settingsRows = await db
    .insert(settingsTable)
    .values({
      userId,
      niche: "ai",
      customNiche: "",
      audience: "Founders, operators and curious technologists",
      keywords: ["AI agents", "LLMs", "automation"],
      tone: "Analytical",
      style: "Insight-led",
      personality: "Builder",
      intensity: 4,
      language: "English",
      emojiLevel: "sparing",
      hashtagLevel: "none",
      customInstructions: "",
      postLength: 200,
      timezone,
      intervalMinutes: 210,
      publishingMode: "manual",
      automationStatus: "active",
      onboardingCompletedAt: new Date(now.getTime() - 2 * 24 * 60 * 60_000 + 5 * 60_000),
      lastRunAt: new Date(now.getTime() - 90 * 60_000),
      nextRunAt: new Date(now.getTime() + 2 * 60 * 60_000 + 5 * 60_000),
      createdAt: new Date(now.getTime() - 2 * 24 * 60 * 60_000),
      updatedAt: now,
    })
    .returning();

  await db.insert(xAccounts).values({
    id: randomUUID(),
    userId,
    xUserId: `sim_${suffix}`,
    username: handle,
    name: "Alex Rivera",
    profileImageUrl: null,
    accessTokenEnc: null,
    refreshTokenEnc: null,
    tokenExpiresAt: null,
    scopes: X_SCOPE_STRING,
    isSimulated: true,
    needsReconnect: false,
    connectedAt: new Date(now.getTime() - 2 * 24 * 60 * 60_000),
    updatedAt: now,
  });

  const day = 24 * 60 * 60_000;
  const seeds = [
    { post: DEMO_SEED_POSTS[0], status: "published", created: now.getTime() - 4 * day, published: now.getTime() - 4 * day + 4 * 60_000 },
    { post: DEMO_SEED_POSTS[1], status: "published", created: now.getTime() - 2 * day - 18 * 60 * 60_000, published: now.getTime() - 2 * day - 18 * 60 * 60_000 + 5 * 60_000 },
    { post: DEMO_SEED_POSTS[2], status: "published", created: now.getTime() - day - 2 * 60 * 60_000, published: now.getTime() - day - 2 * 60 * 60_000 + 5 * 60_000 },
    { post: DEMO_SEED_POSTS[3], status: "pending", created: now.getTime() - 2 * 60 * 60_000, published: null },
    { post: DEMO_SEED_POSTS[4], status: "pending", created: now.getTime() - 38 * 60_000, published: null },
    { post: DEMO_SEED_POSTS[5], status: "rejected", created: now.getTime() - 3 * day, published: null },
  ] as const;

  for (let index = 0; index < seeds.length; index += 1) {
    const seed = seeds[index];
    const content = seed.post.text;
    const validation = validateTweetContent(content);
    if (!validation.ok) throw new Error("Invalid demo seed tweet");
    const createdAt = new Date(seed.created);
    const updatedAt = seed.published ? new Date(seed.published) : new Date(createdAt.getTime() + 60 * 60_000);
    await db.insert(tweets).values({
      id: randomUUID(),
      userId,
      content,
      topic: seed.post.topic,
      angle: seed.post.angle,
      status: seed.status,
      queueReason: seed.status === "published" ? "manual_approve" : null,
      scheduledFor: null,
      publishedAt: seed.published ? new Date(seed.published) : null,
      xTweetId: seed.status === "published" ? `sample_${index + 1}` : null,
      xUrl: null,
      errorCode: null,
      errorMessage: null,
      attemptCount: seed.status === "published" ? 1 : 0,
      contentHash: hashTweetContent(content),
      editedByUser: false,
      source: "ai",
      isSample: true,
      meta: { seed: true },
      createdAt,
      updatedAt,
    });
  }

  const activityBase = now.getTime() - 2 * 24 * 60 * 60_000;
  const activitySeed = [
    { type: "x_connected", message: `Simulated X account connected (@${handle}).`, at: activityBase, meta: { simulated: true } },
    { type: "onboarding_completed", message: "Your content workspace is ready.", at: activityBase + 5 * 60_000, meta: {} },
    { type: "tweet_published", message: "Post published to your simulated X account.", at: seeds[0].published as number, meta: { simulated: true, sample: true } },
    { type: "tweet_published", message: "Post published to your simulated X account.", at: seeds[1].published as number, meta: { simulated: true, sample: true } },
    { type: "tweet_generated", message: "A new draft is ready for your review.", at: seeds[3].created, meta: { topic: seeds[3].post.topic } },
    { type: "tweet_published", message: "Post published to your simulated X account.", at: seeds[2].published as number, meta: { simulated: true, sample: true } },
    { type: "tweet_generated", message: "A new draft is ready for your review.", at: seeds[4].created, meta: { topic: seeds[4].post.topic } },
    { type: "tweet_rejected", message: "A draft was rejected.", at: seeds[5].created + 60 * 60_000, meta: { sample: true } },
  ];
  for (const event of activitySeed) {
    await db.insert(activityLog).values({
      id: randomUUID(),
      userId,
      type: event.type,
      message: event.message,
      meta: event.meta,
      createdAt: new Date(event.at),
    });
  }

  return { user: userRows[0], settings: settingsRows[0] };
}
