import { z } from "zod";
import {
  EMOJI_LEVELS,
  HASHTAG_LEVELS,
  LANGUAGES,
  MAX_INTERVAL_MINUTES,
  MAX_KEYWORD_LENGTH,
  MAX_KEYWORDS,
  MAX_POST_LENGTH,
  MIN_INTERVAL_MINUTES,
  MIN_POST_LENGTH,
  NICHE_IDS,
  PERSONALITIES,
  STYLES,
  TONES,
} from "@cadence/core";

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

const idList = (items: ReadonlyArray<{ id: string }>) => items.map((item) => item.id) as [string, ...string[]];

export const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidTimezone, "Use a valid IANA time zone like Asia/Kolkata.");

export const signupSchema = z.object({
  name: z.string().trim().min(1, "Tell us your name.").max(60),
  email: z.string().trim().email("Enter a valid email address.").max(254),
  password: z
    .string()
    .min(8, "Use at least 8 characters.")
    .max(128, "That password is too long.")
    .refine((value) => /[A-Za-z]/.test(value) && /[0-9]/.test(value), "Include at least one letter and one number."),
  timezone: timezoneSchema.optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  password: z.string().min(1, "Enter your password.").max(128),
});

export const updateNameSchema = z.object({
  name: z.string().trim().min(1, "Name can't be empty.").max(60),
});

export const settingsUpdateSchema = z.object({
  niche: z.enum(NICHE_IDS as [string, ...string[]]).optional(),
  customNiche: z.string().trim().max(60).optional(),
  audience: z.string().trim().max(160).optional(),
  keywords: z
    .array(z.string().trim().min(1).max(MAX_KEYWORD_LENGTH))
    .max(MAX_KEYWORDS, `Add up to ${MAX_KEYWORDS} keywords.`)
    .optional(),
  tone: z.enum(idList(TONES)).optional(),
  style: z.enum(idList(STYLES)).optional(),
  personality: z.enum(idList(PERSONALITIES)).optional(),
  intensity: z.number().int().min(1).max(5).optional(),
  language: z.enum(LANGUAGES as unknown as [string, ...string[]]).optional(),
  emojiLevel: z.enum(idList(EMOJI_LEVELS)).optional(),
  hashtagLevel: z.enum(idList(HASHTAG_LEVELS)).optional(),
  customInstructions: z.string().trim().max(600).optional(),
  postLength: z
    .number()
    .int()
    .min(MIN_POST_LENGTH, `Post length must be at least ${MIN_POST_LENGTH} characters.`)
    .max(MAX_POST_LENGTH, `Post length can be at most ${MAX_POST_LENGTH} characters.`)
    .optional(),
  timezone: timezoneSchema.optional(),
  intervalMinutes: z
    .number()
    .int()
    .min(MIN_INTERVAL_MINUTES, `Minimum interval is ${MIN_INTERVAL_MINUTES} minutes.`)
    .max(MAX_INTERVAL_MINUTES, `Maximum interval is ${MAX_INTERVAL_MINUTES} minutes.`)
    .optional(),
  publishingMode: z.enum(["manual", "auto"]).optional(),
  automationStatus: z.enum(["active", "paused"]).optional(),
});

export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;

export const tweetContentSchema = z.object({
  content: z.string().min(1, "Write something first.").max(4000),
});

export const aiKeySchema = z.object({
  provider: z.enum(["openai", "gemini", "openrouter", "anthropic"]),
  apiKey: z.string().trim().min(20, "That key looks too short. Paste the full key.").max(400, "That key is too long."),
  model: z.string().trim().max(80).optional(),
});

export const retrySchema = z.object({
  confirmUncertain: z.boolean().optional(),
});

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Please check the form and try again.";
}
