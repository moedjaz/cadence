import type { Context, MiddlewareHandler } from "hono";
import type { Db, UserRow } from "@cadence/db";
import type { AiService, AppConfig } from "@cadence/core";

export interface AuthContext {
  user: UserRow;
  sessionId: string;
  tokenHash: string;
}

export interface AppEnv {
  Variables: {
    db: Db;
    config: AppConfig;
    ai: AiService;
    auth: AuthContext | null;
    now: Date;
    requestId: string;
  };
}

export type AppContext = Context<AppEnv>;

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get("auth")) {
    return c.json({ error: "Please sign in to continue.", code: "UNAUTHENTICATED" }, 401);
  }
  await next();
};

export function authOf(c: AppContext): AuthContext {
  const auth = c.get("auth");
  if (!auth) throw new Error("Authentication required");
  return auth;
}
