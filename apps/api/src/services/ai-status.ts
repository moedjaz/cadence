import { eq } from "drizzle-orm";
import { aiCredentials, type Db, type SettingsRow } from "@cadence/db";
import {
  FREE_GENERATION_LIMIT,
  USER_AI_PROVIDER_LABELS,
  decryptSecret,
  defaultModelFor,
  freeGenerationsExhaustedMessage,
  isUserAiProvider,
  maskApiKey,
  type AppConfig,
} from "@cadence/core";

export interface PublicAiStatus {
  shared: { available: boolean; isDemo: boolean; provider: string };
  freeGenerations: { limit: number; used: number; remaining: number; enforced: boolean };
  ownKey: { provider: string; providerLabel: string; model: string; masked: string; updatedAt: string } | null;
  gateMessage: string | null;
}

export async function buildAiStatus(
  db: Db,
  userId: string,
  config: AppConfig,
  settings: SettingsRow,
): Promise<PublicAiStatus> {
  const rows = await db.select().from(aiCredentials).where(eq(aiCredentials.userId, userId)).limit(1);
  const row = rows[0] ?? null;

  let ownKey: PublicAiStatus["ownKey"] = null;
  if (row) {
    let masked = "••••••••";
    try {
      masked = maskApiKey(decryptSecret(row.apiKeyEnc, config.tokenKey));
    } catch {
      masked = "••••••••";
    }
    const provider = isUserAiProvider(row.provider) ? row.provider : "openai";
    ownKey = {
      provider,
      providerLabel: USER_AI_PROVIDER_LABELS[provider],
      model: row.model.trim() || defaultModelFor(provider),
      masked,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  const enforced = !config.ai.isDemo;
  const used = Math.max(0, settings.freeGenerationsUsed ?? 0);
  const remaining = Math.max(0, FREE_GENERATION_LIMIT - used);
  return {
    shared: { available: !config.ai.isDemo, isDemo: config.ai.isDemo, provider: config.ai.provider },
    freeGenerations: {
      limit: FREE_GENERATION_LIMIT,
      used: Math.min(used, FREE_GENERATION_LIMIT),
      remaining,
      enforced,
    },
    ownKey,
    gateMessage: !ownKey && enforced && remaining === 0 ? freeGenerationsExhaustedMessage() : null,
  };
}
