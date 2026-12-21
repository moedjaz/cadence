import { randomUUID } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Context } from "hono";
import { sessions, settings as settingsTable, users, type Db, type SettingsRow, type UserRow } from "@cadence/db";
import { randomToken, sha256Hex } from "@cadence/core";
import type { AppEnv, AuthContext } from "../context";
import { getOrCreateSettings } from "@cadence/core";

export const SESSION_COOKIE = "cadence_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function cookieOptions(isProd: boolean, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "Lax" as const,
    secure: isProd,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function createSession(
  db: Db,
  userId: string,
  isProd: boolean,
  now: Date,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken(32);
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    id: randomUUID(),
    userId,
    tokenHash,
    expiresAt,
    createdAt: now,
  });
  return { token, expiresAt };
}

export function setSessionCookie(c: Context<AppEnv>, token: string, isProd: boolean): void {
  setCookie(c, SESSION_COOKIE, token, cookieOptions(isProd, Math.floor(SESSION_TTL_MS / 1000)));
}

export function clearSessionCookie(c: Context<AppEnv>, isProd: boolean): void {
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: isProd, httpOnly: true, sameSite: "Lax" });
}

export async function resolveAuth(db: Db, token: string | undefined, now: Date): Promise<AuthContext | null> {
  if (!token || token.length > 256) return null;
  const tokenHash = sha256Hex(token);
  const rows = await db
    .select({ sessionId: sessions.id, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return { user: row.user, sessionId: row.sessionId, tokenHash };
}

export function getSessionToken(c: Context): string | undefined {
  return getCookie(c, SESSION_COOKIE);
}

export function publicUser(user: UserRow) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    isDemo: user.isDemo,
    createdAt: user.createdAt.toISOString(),
  };
}

export function serializeSettings(row: SettingsRow) {
  return {
    niche: row.niche,
    customNiche: row.customNiche,
    audience: row.audience,
    keywords: row.keywords ?? [],
    tone: row.tone,
    style: row.style,
    personality: row.personality,
    intensity: row.intensity,
    language: row.language,
    emojiLevel: row.emojiLevel,
    hashtagLevel: row.hashtagLevel,
    customInstructions: row.customInstructions,
    postLength: row.postLength,
    timezone: row.timezone,
    intervalMinutes: row.intervalMinutes,
    publishingMode: row.publishingMode,
    automationStatus: row.automationStatus,
    nextRunAt: row.nextRunAt ? row.nextRunAt.toISOString() : null,
    lastRunAt: row.lastRunAt ? row.lastRunAt.toISOString() : null,
    onboardingCompleted: Boolean(row.onboardingCompletedAt),
    onboardingCompletedAt: row.onboardingCompletedAt ? row.onboardingCompletedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function ensureUserSettings(db: Db, userId: string): Promise<SettingsRow> {
  return getOrCreateSettings(db, userId);
}

export async function createUser(
  db: Db,
  input: { name: string; email: string; passwordHash: string; timezone?: string; isDemo?: boolean },
  now: Date,
): Promise<{ user: UserRow; settings: SettingsRow }> {
  const userId = randomUUID();
  const userRows = await db
    .insert(users)
    .values({
      id: userId,
      name: input.name,
      email: input.email,
      passwordHash: input.passwordHash,
      isDemo: input.isDemo ?? false,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  const settingsRows = await db
    .insert(settingsTable)
    .values({
      userId,
      timezone: input.timezone || "UTC",
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return { user: userRows[0], settings: settingsRows[0] };
}
