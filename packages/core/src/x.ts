import { createHash } from "node:crypto";
import { randomToken } from "./crypto";

export const X_SCOPES = ["tweet.read", "tweet.write", "users.read", "offline.access"] as const;
export const X_SCOPE_STRING = X_SCOPES.join(" ");

export type XErrorKind = "rate_limit" | "auth" | "client" | "billing" | "server" | "network" | "config";

const X_CREDITS_PATTERN = /usage[\s_-]?cap|capped|credit|quota|not[\s_-]enrolled|billing|spend/i;

export class XApiError extends Error {
  kind: XErrorKind;
  status?: number;
  code: string;
  retryAfterMs?: number;
  uncertain: boolean;
  detail?: string;

  constructor(
    message: string,
    options: {
      kind: XErrorKind;
      code: string;
      status?: number;
      retryAfterMs?: number;
      uncertain?: boolean;
      detail?: string;
    },
  ) {
    super(message);
    this.name = "XApiError";
    this.kind = options.kind;
    this.code = options.code;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
    this.uncertain = options.uncertain ?? false;
    this.detail = options.detail;
  }
}

export interface XTokenResponse {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  scope: string;
  tokenType: string;
}

export interface XUser {
  id: string;
  name: string;
  username: string;
  profileImageUrl?: string;
}

export interface XPostResult {
  id: string;
  text?: string;
}

export interface XApiOptions {
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
}

function baseUrl(options?: XApiOptions): string {
  return (options?.apiBaseUrl ?? "https://api.x.com").replace(/\/+$/, "");
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomToken(48);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function buildXAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeVerifier: string;
}): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: X_SCOPE_STRING,
    state: input.state,
    code_challenge: createHash("sha256").update(input.codeVerifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  return `https://x.com/i/oauth2/authorize?${params.toString()}`;
}

function authHeaders(clientId: string, clientSecret: string | undefined, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { ...extra };
  if (clientSecret) {
    headers.authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64")}`;
  }
  return headers;
}

async function describeError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      detail?: string;
      title?: string;
      error?: string;
      error_description?: string;
      errors?: Array<{ message?: string; detail?: string }>;
    };
    return (
      body.detail ||
      body.errors?.[0]?.message ||
      body.errors?.[0]?.detail ||
      body.error_description ||
      body.error ||
      body.title ||
      ""
    ).slice(0, 200);
  } catch {
    return "";
  }
}

function parseRetryAfterMs(response: Response): number | undefined {
  const reset = response.headers.get("x-rate-limit-reset");
  if (reset) {
    const epochSeconds = Number(reset);
    if (Number.isFinite(epochSeconds) && epochSeconds > 0) {
      return Math.min(15 * 60_000, Math.max(30_000, epochSeconds * 1000 - Date.now()));
    }
  }
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(15 * 60_000, Math.max(30_000, seconds * 1000));
    }
  }
  return undefined;
}

async function requestToken(
  input: {
    clientId: string;
    clientSecret?: string;
    apiBaseUrl?: string;
    fetchImpl?: typeof fetch;
  },
  body: Record<string, string>,
): Promise<XTokenResponse> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const form = new URLSearchParams(body);
  if (!input.clientSecret) form.set("client_id", input.clientId);
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl(input)}/2/oauth2/token`, {
      method: "POST",
      headers: authHeaders(input.clientId, input.clientSecret, {
        "content-type": "application/x-www-form-urlencoded",
      }),
      body: form.toString(),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new XApiError("Couldn't reach X to complete authorization. Check the connection and try again.", {
      kind: "network",
      code: "X_NETWORK",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  if (!response.ok) {
    const detail = await describeError(response);
    if (response.status === 400 || response.status === 401) {
      throw new XApiError("X rejected the authorization. Please try connecting again.", {
        kind: "auth",
        code: "X_OAUTH_REJECTED",
        status: response.status,
        detail,
      });
    }
    throw new XApiError("X couldn't complete authorization right now. Please try again.", {
      kind: response.status >= 500 ? "server" : "client",
      code: "X_OAUTH_FAILED",
      status: response.status,
      detail,
    });
  }
  const data = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
  };
  if (!data.access_token) {
    throw new XApiError("X returned an incomplete authorization response. Please try again.", {
      kind: "server",
      code: "X_OAUTH_INCOMPLETE",
    });
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: typeof data.expires_in === "number" ? data.expires_in : undefined,
    scope: data.scope ?? "",
    tokenType: data.token_type ?? "bearer",
  };
}

export async function exchangeXCode(input: {
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<XTokenResponse> {
  return requestToken(input, {
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.codeVerifier,
  });
}

export async function refreshXToken(input: {
  clientId: string;
  clientSecret?: string;
  refreshToken: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<XTokenResponse> {
  return requestToken(input, {
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
  });
}

export async function fetchXMe(accessToken: string, options: XApiOptions = {}): Promise<XUser> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl(options)}/2/users/me?user.fields=profile_image_url`, {
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new XApiError("Couldn't reach X to load your profile. Check the connection and try again.", {
      kind: "network",
      code: "X_NETWORK",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  if (!response.ok) {
    const detail = await describeError(response);
    throw new XApiError(
      response.status === 401
        ? "X rejected the access token. Please try connecting again."
        : "Couldn't load your X profile. Please try connecting again.",
      {
        kind: response.status === 401 ? "auth" : response.status >= 500 ? "server" : "client",
        code: "X_ME_FAILED",
        status: response.status,
        detail,
      },
    );
  }
  const data = (await response.json()) as {
    data?: { id?: string; name?: string; username?: string; profile_image_url?: string };
  };
  if (!data.data?.id || !data.data.username) {
    throw new XApiError("X returned an incomplete profile. Please try connecting again.", {
      kind: "server",
      code: "X_ME_INCOMPLETE",
    });
  }
  return {
    id: data.data.id,
    name: data.data.name ?? data.data.username,
    username: data.data.username,
    profileImageUrl: data.data.profile_image_url,
  };
}

export async function createXPost(
  accessToken: string,
  text: string,
  options: XApiOptions = {},
): Promise<XPostResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl(options)}/2/tweets`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new XApiError(
      "We couldn't confirm whether X received this post. Check your X profile before retrying.",
      {
        kind: "network",
        code: "X_NETWORK_UNCERTAIN",
        uncertain: true,
        detail: error instanceof Error ? error.message : String(error),
      },
    );
  }
  if (!response.ok) {
    const detail = await describeError(response);
    if (response.status === 429) {
      throw new XApiError("X is rate-limiting posts right now. We'll retry automatically.", {
        kind: "rate_limit",
        code: "X_RATE_LIMITED",
        status: 429,
        retryAfterMs: parseRetryAfterMs(response),
        detail,
      });
    }
    if (response.status === 401) {
      throw new XApiError("X authorization expired or was revoked. Reconnect your X account.", {
        kind: "auth",
        code: "X_UNAUTHORIZED",
        status: 401,
        detail,
      });
    }
    if (response.status === 403) {
      if (X_CREDITS_PATTERN.test(detail)) {
        throw new XApiError(
          "X API credits for this app are used up. Add credits in the X developer console, then retry this post.",
          { kind: "billing", code: "X_CREDITS_EXHAUSTED", status: 403, detail },
        );
      }
      throw new XApiError(
        `X refused to publish this post${detail ? `: ${detail}` : " (permission or policy restriction)."}`,
        { kind: "client", code: "X_FORBIDDEN", status: 403, detail },
      );
    }
    if (response.status === 400) {
      throw new XApiError(`X rejected this post as invalid${detail ? `: ${detail}` : "."}`, {
        kind: "client",
        code: "X_INVALID_POST",
        status: 400,
        detail,
      });
    }
    if (response.status >= 500) {
      throw new XApiError(
        "X returned a server error. We couldn't confirm whether the post was published — check your X profile before retrying.",
        { kind: "server", code: "X_SERVER_ERROR", status: response.status, uncertain: true, detail },
      );
    }
    throw new XApiError(`X couldn't publish this post (error ${response.status}).`, {
      kind: "client",
      code: "X_PUBLISH_FAILED",
      status: response.status,
      detail,
    });
  }
  const data = (await response.json()) as { data?: { id?: string; text?: string } };
  if (!data.data?.id) {
    throw new XApiError(
      "X accepted the request but returned no post ID. Check your X profile before retrying.",
      { kind: "server", code: "X_POST_INCOMPLETE", uncertain: true },
    );
  }
  return { id: data.data.id, text: data.data.text };
}

export function buildXPostUrl(username: string, tweetId: string): string {
  return `https://x.com/${encodeURIComponent(username)}/status/${encodeURIComponent(tweetId)}`;
}
