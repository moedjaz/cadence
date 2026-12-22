import { AI_DEFAULT_BASE_URLS, AI_DEFAULT_MODELS, type AiConfig } from "../config";
import { decryptSecret, encryptSecret } from "../crypto";

export const USER_AI_PROVIDERS = ["openai", "gemini", "openrouter", "anthropic"] as const;
export type UserAiProvider = (typeof USER_AI_PROVIDERS)[number];

export const USER_AI_PROVIDER_LABELS: Record<UserAiProvider, string> = {
  openai: "OpenAI",
  gemini: "Google Gemini",
  openrouter: "OpenRouter",
  anthropic: "Anthropic",
};

export function isUserAiProvider(value: string): value is UserAiProvider {
  return (USER_AI_PROVIDERS as readonly string[]).includes(value);
}

export function defaultModelFor(provider: UserAiProvider): string {
  return AI_DEFAULT_MODELS[provider];
}

export function defaultBaseUrlFor(provider: UserAiProvider): string {
  return AI_DEFAULT_BASE_URLS[provider];
}

export function maskApiKey(apiKey: string): string {
  const tail = apiKey.slice(-4);
  return tail ? `••••••••${tail}` : "••••••••";
}

export function encryptUserApiKey(apiKey: string, tokenKey: string): string {
  return encryptSecret(apiKey.trim(), tokenKey);
}

export function userAiConfigFromRow(
  row: { provider: string; model: string; apiKeyEnc: string },
  tokenKey: string,
  baseUrlOverride?: string,
): AiConfig {
  if (!isUserAiProvider(row.provider)) throw new Error("Unknown AI provider on the saved credential");
  const provider = row.provider;
  return {
    provider,
    apiKey: decryptSecret(row.apiKeyEnc, tokenKey),
    model: row.model.trim() || defaultModelFor(provider),
    baseUrl: (baseUrlOverride ?? "").trim() || defaultBaseUrlFor(provider),
    isDemo: false,
  };
}

export interface AiKeyCheck {
  ok: boolean;
  message?: string;
}

function providerLabel(provider: UserAiProvider): string {
  return USER_AI_PROVIDER_LABELS[provider];
}

function rejectedMessage(provider: UserAiProvider, status: number): string {
  if (status === 401 || status === 403) {
    return `${providerLabel(provider)} rejected this key. Double-check it was copied completely and is still active.`;
  }
  if (status === 429) {
    return `${providerLabel(provider)} is rate-limiting this key right now. Try again in a minute.`;
  }
  return `${providerLabel(provider)} returned an unexpected response (HTTP ${status}). Try again or check the key's permissions.`;
}

export async function verifyAiKey(
  input: { provider: UserAiProvider; apiKey: string; model?: string; baseUrl?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<AiKeyCheck> {
  const apiKey = input.apiKey.trim();
  const base = (input.baseUrl ?? "").trim() || defaultBaseUrlFor(input.provider);
  const model = input.model?.trim() || defaultModelFor(input.provider);
  const signal = AbortSignal.timeout(15_000);
  try {
    let response: Response;
    if (input.provider === "openai") {
      response = await fetchImpl(`${base}/models`, {
        headers: { authorization: `Bearer ${apiKey}` },
        signal,
      });
    } else if (input.provider === "openrouter") {
      response = await fetchImpl(`${base}/key`, {
        headers: { authorization: `Bearer ${apiKey}` },
        signal,
      });
    } else if (input.provider === "gemini") {
      response = await fetchImpl(`${base}/v1beta/models?key=${encodeURIComponent(apiKey)}`, { signal });
    } else {
      response = await fetchImpl(`${base}/v1/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 1,
          messages: [{ role: "user", content: "ping" }],
        }),
        signal,
      });
    }
    if (response.ok) return { ok: true };
    if (response.status === 400 && input.provider === "anthropic") {
      return { ok: false, message: `Anthropic rejected this key or the model "${model}". Check both and try again.` };
    }
    return { ok: false, message: rejectedMessage(input.provider, response.status) };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      message: `Couldn't reach ${providerLabel(input.provider)} to verify the key. Check the key and try again. (${detail.slice(0, 120)})`,
    };
  }
}
