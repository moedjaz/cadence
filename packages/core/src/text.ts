import twitter from "twitter-text";
import { TWEET_LIMIT } from "./options";
import { sha256Hex } from "./crypto";

export interface TweetValidation {
  ok: boolean;
  content: string;
  length: number;
  error?: string;
}

export function getTweetLength(text: string): number {
  const parsed = twitter.parseTweet(text);
  return parsed.weightedLength;
}

export function normalizeTweetContent(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function validateTweetContent(raw: string, maxLength = TWEET_LIMIT): TweetValidation {
  if (typeof raw !== "string") {
    return { ok: false, content: "", length: 0, error: "Tweet must be text." };
  }
  if (raw.length > 4000) {
    return { ok: false, content: "", length: 0, error: "That post is far too long." };
  }
  const content = normalizeTweetContent(raw);
  // Allow newlines and tabs; reject other control characters.
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(content)) {
    return { ok: false, content, length: 0, error: "Post contains unsupported control characters." };
  }
  if (!content) {
    return { ok: false, content, length: 0, error: "Write something first." };
  }
  const parsed = twitter.parseTweet(content);
  const length = parsed.weightedLength;
  if (length > maxLength) {
    return {
      ok: false,
      content,
      length,
      error: `That post is ${length - maxLength} character${length - maxLength === 1 ? "" : "s"} over the ${maxLength}-character limit.`,
    };
  }
  return { ok: true, content, length };
}

export function normalizeForHash(text: string): string {
  const cleaned = text
    .normalize("NFKC")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\uFFFF]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return cleaned || text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function hashTweetContent(text: string): string {
  return sha256Hex(normalizeForHash(text));
}

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from", "has", "have",
  "if", "in", "into", "is", "it", "its", "of", "on", "or", "so", "that", "the", "their",
  "them", "then", "there", "these", "they", "this", "to", "was", "we", "were", "will",
  "with", "you", "your", "not", "can", "just", "about", "what", "when", "how", "why",
]);

export function tokenize(text: string): string[] {
  const words = normalizeForHash(text).split(" ").filter(Boolean);
  const tokens: string[] = [];
  for (const word of words) {
    if (word.length < 3 || STOPWORDS.has(word)) continue;
    tokens.push(word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);
  }
  return tokens;
}

export function jaccardSimilarity(a: string, b: string): number {
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  let shared = 0;
  for (const token of setA) {
    if (setB.has(token)) shared += 1;
  }
  return shared / (setA.size + setB.size - shared);
}

export const NEAR_DUPLICATE_THRESHOLD = 0.62;

export interface DuplicateCheckResult {
  duplicate: boolean;
  reason: "exact" | "similar" | null;
  matchedId?: string;
  similarity?: number;
}

export function checkDuplicate(
  content: string,
  existing: Array<{ id?: string; content: string }>,
  options: { excludeId?: string; threshold?: number } = {},
): DuplicateCheckResult {
  const threshold = options.threshold ?? NEAR_DUPLICATE_THRESHOLD;
  const hash = hashTweetContent(content);
  let best: { id?: string; similarity: number } | null = null;
  for (const item of existing) {
    if (options.excludeId && item.id === options.excludeId) continue;
    if (hashTweetContent(item.content) === hash) {
      return { duplicate: true, reason: "exact", matchedId: item.id, similarity: 1 };
    }
    const similarity = jaccardSimilarity(content, item.content);
    if (!best || similarity > best.similarity) best = { id: item.id, similarity };
  }
  if (best && best.similarity >= threshold) {
    return { duplicate: true, reason: "similar", matchedId: best.id, similarity: best.similarity };
  }
  return { duplicate: false, reason: null };
}
