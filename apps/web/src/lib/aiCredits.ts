import type { QueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { AiStatus } from "./types";

export const AI_KEY_SETTINGS_PATH = "/app/settings?ai=1";

export async function refreshAiCredits(queryClient: QueryClient): Promise<AiStatus | null> {
  try {
    const { ai } = await api<{ ai: AiStatus }>("/ai");
    queryClient.setQueryData(["ai"], { ai });
    return ai;
  } catch {
    return null;
  }
}

export function freeGenerationsExhausted(ai: AiStatus | null | undefined): boolean {
  return Boolean(ai && !ai.ownKey && ai.freeGenerations.enforced && ai.freeGenerations.remaining === 0);
}
