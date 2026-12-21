import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { settings as settingsTable, tweets, xAccounts, type SettingsRow } from "@cadence/db";
import { getOrCreateSettings, logActivity } from "@cadence/core";
import { authOf, requireAuth, type AppEnv } from "../context";
import { readJson } from "../services/http";
import { serializeSettings } from "../services/auth";
import { publicXAccount } from "../services/serializers";
import { settingsUpdateSchema } from "../validation";

function profileChanged(current: SettingsRow, merged: SettingsRow): boolean {
  return (
    current.niche !== merged.niche ||
    current.customNiche !== merged.customNiche ||
    current.audience !== merged.audience ||
    JSON.stringify(current.keywords ?? []) !== JSON.stringify(merged.keywords ?? []) ||
    current.tone !== merged.tone ||
    current.style !== merged.style ||
    current.personality !== merged.personality ||
    current.intensity !== merged.intensity ||
    current.language !== merged.language ||
    current.emojiLevel !== merged.emojiLevel ||
    current.hashtagLevel !== merged.hashtagLevel ||
    current.customInstructions !== merged.customInstructions ||
    current.postLength !== merged.postLength ||
    current.timezone !== merged.timezone
  );
}

export function settingsRoutes() {
  const router = new Hono<AppEnv>();

  router.put("/", requireAuth, async (c) => {
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const auth = authOf(c);
    const parsed = await readJson(c, settingsUpdateSchema);
    if (!parsed.success) return c.json({ error: parsed.error, code: "VALIDATION_ERROR" }, 400);
    const patch = parsed.data;

    const current = await getOrCreateSettings(db, auth.user.id);
    const merged: SettingsRow = {
      ...current,
      niche: patch.niche ?? current.niche,
      customNiche: patch.customNiche !== undefined ? patch.customNiche : current.customNiche,
      audience: patch.audience !== undefined ? patch.audience : current.audience,
      keywords: patch.keywords !== undefined ? Array.from(new Set(patch.keywords.map((k) => k.trim()).filter(Boolean))) : current.keywords,
      tone: patch.tone ?? current.tone,
      style: patch.style ?? current.style,
      personality: patch.personality ?? current.personality,
      intensity: patch.intensity ?? current.intensity,
      language: patch.language ?? current.language,
      emojiLevel: patch.emojiLevel ?? current.emojiLevel,
      hashtagLevel: patch.hashtagLevel ?? current.hashtagLevel,
      customInstructions: patch.customInstructions !== undefined ? patch.customInstructions : current.customInstructions,
      postLength: patch.postLength ?? current.postLength,
      timezone: patch.timezone ?? current.timezone,
      intervalMinutes: patch.intervalMinutes ?? current.intervalMinutes,
      publishingMode: patch.publishingMode ?? current.publishingMode,
      automationStatus: patch.automationStatus ?? current.automationStatus,
    };

    if (merged.niche === "custom" && !merged.customNiche.trim()) {
      return c.json({ error: "Name your custom niche so Cadence knows what to write about.", code: "NICHE_REQUIRED" }, 400);
    }
    if (merged.niche !== "custom") {
      merged.customNiche = merged.customNiche; // preserve optional note only for custom
    }

    const accountRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, auth.user.id)).limit(1);
    const account = accountRows[0] ?? null;

    const modeChanged = merged.publishingMode !== current.publishingMode;
    const statusChanged = merged.automationStatus !== current.automationStatus;
    const intervalChanged = merged.intervalMinutes !== current.intervalMinutes;

    const wantsAuto = merged.publishingMode === "auto" && (patch.publishingMode !== undefined || patch.automationStatus !== undefined || modeChanged);
    if (wantsAuto && current.onboardingCompletedAt) {
      if (!account) {
        return c.json({ error: "Connect your X account before enabling Autopilot.", code: "X_NOT_CONNECTED" }, 409);
      }
      if (account.needsReconnect && !account.isSimulated) {
        return c.json({ error: "Reconnect your X account before enabling Autopilot.", code: "X_RECONNECT_REQUIRED" }, 409);
      }
    }
    if (statusChanged && merged.automationStatus === "active" && !current.onboardingCompletedAt) {
      return c.json({ error: "Finish setting up your content profile first.", code: "ONBOARDING_REQUIRED" }, 409);
    }

    let nextRunAt = current.nextRunAt;
    if (statusChanged) {
      if (merged.automationStatus === "active") {
        nextRunAt = new Date(now.getTime() + merged.intervalMinutes * 60_000);
      }
    } else if (intervalChanged && merged.automationStatus === "active" && current.onboardingCompletedAt) {
      const anchor = current.lastRunAt ? Math.max(current.lastRunAt.getTime(), now.getTime()) : now.getTime();
      nextRunAt = new Date(anchor + merged.intervalMinutes * 60_000);
    }

    const updatedRows = await db
      .update(settingsTable)
      .set({
        niche: merged.niche,
        customNiche: merged.customNiche,
        audience: merged.audience,
        keywords: merged.keywords,
        tone: merged.tone,
        style: merged.style,
        personality: merged.personality,
        intensity: merged.intensity,
        language: merged.language,
        emojiLevel: merged.emojiLevel,
        hashtagLevel: merged.hashtagLevel,
        customInstructions: merged.customInstructions,
        postLength: merged.postLength,
        timezone: merged.timezone,
        intervalMinutes: merged.intervalMinutes,
        publishingMode: merged.publishingMode,
        automationStatus: merged.automationStatus,
        nextRunAt,
        updatedAt: now,
      })
      .where(eq(settingsTable.userId, auth.user.id))
      .returning();
    const updated = updatedRows[0];

    let converted = 0;
    if (modeChanged && merged.publishingMode === "manual") {
      const moved = await db
        .update(tweets)
        .set({
          status: "pending",
          queueReason: null,
          scheduledFor: null,
          errorCode: null,
          errorMessage: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(tweets.userId, auth.user.id),
            eq(tweets.status, "queued"),
            eq(tweets.queueReason, "auto_schedule"),
          ),
        )
        .returning({ id: tweets.id });
      converted = moved.length;
    }

    if (statusChanged) {
      if (merged.automationStatus === "paused") {
        await logActivity(
          db,
          auth.user.id,
          "automation_paused",
          "Automation paused. Nothing new will be generated until you resume.",
          { reason: "user_paused" },
          now,
        );
      } else {
        await logActivity(
          db,
          auth.user.id,
          "automation_resumed",
          "Automation resumed. The next post is scheduled on your posting rhythm.",
          { nextRunAt: nextRunAt ? nextRunAt.toISOString() : null },
          now,
        );
      }
    }

    if (modeChanged) {
      await logActivity(
        db,
        auth.user.id,
        "mode_changed",
        merged.publishingMode === "auto"
          ? "Switched to Full autopilot. New posts will publish automatically."
          : `Switched to Approval required.${converted > 0 ? ` ${converted} autopilot draft${converted === 1 ? "" : "s"} moved to your approval queue.` : ""}`,
        { mode: merged.publishingMode, converted },
        now,
      );
    }

    if (profileChanged(current, updated)) {
      await logActivity(db, auth.user.id, "settings_updated", "Content settings updated.", {}, now);
    }

    return c.json({ settings: serializeSettings(updated), xAccount: publicXAccount(account) });
  });

  return router;
}

export function onboardingRoutes() {
  const router = new Hono<AppEnv>();

  router.post("/complete", requireAuth, async (c) => {
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const auth = authOf(c);
    const current = await getOrCreateSettings(db, auth.user.id);
    const accountRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, auth.user.id)).limit(1);
    const account = accountRows[0] ?? null;

    if (current.onboardingCompletedAt) {
      return c.json({ settings: serializeSettings(current), xAccount: publicXAccount(account) });
    }
    if (current.niche === "custom" && !current.customNiche.trim()) {
      return c.json({ error: "Name your custom niche before finishing.", code: "NICHE_REQUIRED" }, 400);
    }
    if (!current.audience.trim()) {
      return c.json({ error: "Add a short description of who you're writing for.", code: "AUDIENCE_REQUIRED" }, 400);
    }
    if (current.publishingMode === "auto") {
      if (!account) {
        return c.json({ error: "Connect your X account to finish setting up Autopilot, or switch to Approval required.", code: "X_NOT_CONNECTED" }, 409);
      }
      if (account.needsReconnect && !account.isSimulated) {
        return c.json({ error: "Reconnect your X account to finish setting up Autopilot.", code: "X_RECONNECT_REQUIRED" }, 409);
      }
    }

    const nextRunAt =
      current.nextRunAt && current.nextRunAt.getTime() > now.getTime()
        ? current.nextRunAt
        : new Date(now.getTime() + current.intervalMinutes * 60_000);
    const updatedRows = await db
      .update(settingsTable)
      .set({
        onboardingCompletedAt: now,
        automationStatus: "active",
        nextRunAt,
        updatedAt: now,
      })
      .where(eq(settingsTable.userId, auth.user.id))
      .returning();
    await logActivity(
      db,
      auth.user.id,
      "onboarding_completed",
      "Your content workspace is ready. Automation is active.",
      { nextRunAt: nextRunAt.toISOString() },
      now,
    );
    return c.json({ settings: serializeSettings(updatedRows[0]), xAccount: publicXAccount(account) });
  });

  return router;
}
