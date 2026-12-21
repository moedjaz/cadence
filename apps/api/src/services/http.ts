import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import type { ZodType, ZodTypeDef } from "zod";
import type { AppContext, AppEnv } from "../context";
import { firstIssue } from "../validation";
import { requireAuth } from "../context";

export function clientIp(c: Context<AppEnv>): string {
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  const real = c.req.header("x-real-ip");
  if (real) return real.trim();
  try {
    const info = getConnInfo(c);
    return info.remote.address || "local";
  } catch {
    return "local";
  }
}

export async function readJson<T>(
  c: AppContext,
  schema: ZodType<T, ZodTypeDef, unknown>,
): Promise<{ success: true; data: T } | { success: false; error: string }> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return { success: false, error: "Send a valid JSON request body." };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { success: false, error: firstIssue(parsed.error) };
  return { success: true, data: parsed.data };
}

export { requireAuth };
