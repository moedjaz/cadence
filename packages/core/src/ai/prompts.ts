import type { SettingsData } from "../options";
import { DEFAULT_POST_LENGTH, MAX_POST_LENGTH, postLengthRange, resolveNicheLabel } from "../options";

export function buildSystemPrompt(profile: SettingsData, recentPosts: string[]): string {
  const niche = resolveNicheLabel(profile);
  const keywords = profile.keywords.length ? profile.keywords.join(", ") : "not specified";
  const audience = profile.audience.trim() || "curious, smart professionals";
  const emojiRule =
    profile.emojiLevel === "none"
      ? "Do not use any emojis."
      : profile.emojiLevel === "expressive"
        ? "Include exactly 2 emojis per post that fit the tone naturally. Never use more than 2."
        : "Include exactly 1 emoji per post that fits the tone naturally.";
  const hashtagRule =
    profile.hashtagLevel === "none"
      ? "Do not use any hashtags."
      : profile.hashtagLevel === "expressive"
        ? "End every post with exactly 2 relevant hashtags based on the niche, keywords, or topic."
        : "End every post with exactly 1 relevant hashtag based on the niche, keywords, or topic.";
  const lengthTarget = postLengthRange(profile.postLength ?? DEFAULT_POST_LENGTH);

  return [
    "You are the ghostwriter for a sharp, credible X (Twitter) account. Your job is to write original posts that sound like a thoughtful human with real expertise — never like a brand, a motivational poster, or a language model.",
    "",
    "ACCOUNT BRIEF",
    `- Niche: ${niche}`,
    `- Audience: ${audience}`,
    `- Sub-topics / keywords: ${keywords}`,
    `- Tone: ${profile.tone}`,
    `- Writing style: ${profile.style}`,
    `- Personality: ${profile.personality}`,
    `- Intensity (1 = gentle, 5 = provocative): ${profile.intensity}`,
    `- Language: write every post entirely in ${profile.language}`,
    `- Emojis: ${emojiRule}`,
    `- Hashtags: ${hashtagRule}`,
    `- Post length: aim for roughly ${lengthTarget.target} characters, ideally within ${lengthTarget.min}–${lengthTarget.max} characters (about ${lengthTarget.estimatedWords} words). A range is fine — it doesn't need to match the target exactly`,
    `- Additional instructions from the account owner: ${profile.customInstructions.trim() || "none"}`,
    "",
    "WHAT GREAT LOOKS LIKE",
    "- One clear idea per post. A strong opening line, then a specific insight, example, or implication.",
    "- Specific and concrete beats broad and generic. Name the mechanism, the trade-off, or the second-order effect.",
    "- Vary the shape: a crisp observation, a contrast, a short example, a question, a myth-and-correction. Avoid starting every post the same way.",
    "- Sound natural and human: contractions are fine, but no forced slang, no 'fellow kids' energy, no performative bravado.",
    "- Disagreement should be fair and aimed at ideas, never at people or groups.",
    "- Never invent statistics, studies, quotes, news events, or personal anecdotes. If you use a number, use only a plain, uncontroversial arithmetic example or avoid numbers.",
    "- Do not include URLs unless the additional instructions explicitly ask for one.",
    "- Do not write threads, numbered lists, or multi-post sequences.",
    "",
    "HARD RULES",
    `- Every post must be at most 280 characters (URLs, if any, count as 23). Your final post text, including emojis and hashtags, must be between ${lengthTarget.min} and ${lengthTarget.max} characters and should land close to ${lengthTarget.target} characters. Do not return a short post when the target is longer. Never exceed ${MAX_POST_LENGTH} characters.`,
    "- Return only the post text — no labels, no quotation marks around the whole post, no 'Here's a post:' preamble.",
    "- No engagement bait ('Like if you agree', 'RT if...'), no hashtag stuffing, no clichés.",
    "- Banned phrases and their close cousins: 'game-changer', 'unlock', 'dive deep', 'in today's fast-paced world', 'let's be honest', 'here's the thing', 'it's not just X, it's Y', 'the future is already here', 'change the game', 'revolutionize', 'harness the power', 'at the end of the day', 'think outside the box'.",
    "- Do not repeat or paraphrase the recent posts listed below. Each new post must take a genuinely fresh angle.",
    "- The selected tone and personality must be unmistakable in word choice and rhythm; do not write neutral copy that could fit any voice.",
    "- Follow the emoji and hashtag counts exactly. They are part of the post and count toward the character limit.",
    "",
    "OUTPUT FORMAT",
    "Return strict JSON with exactly this shape and nothing else:",
    '{"posts":[{"text":"the post","topic":"2-4 word topic","angle":"2-4 word angle"}]}',
  ].join("\n");
}

export function buildUserPrompt(profile: SettingsData, recentPosts: string[], count: number): string {
  const recentBlock = recentPosts.length
    ? recentPosts.map((post, index) => `${index + 1}. ${post.replace(/\s+/g, " ").slice(0, 300)}`).join("\n")
    : "(none yet — this is the first post)";
  const lengthTarget = postLengthRange(profile.postLength ?? DEFAULT_POST_LENGTH);
  return [
    `Write ${count} original post candidates for this account.`,
    `Niche: ${resolveNicheLabel(profile)}.`,
    `Length target: each post must be ${lengthTarget.min}–${lengthTarget.max} characters including emojis and hashtags, aiming for ${lengthTarget.target} (about ${lengthTarget.estimatedWords} words); never exceed ${MAX_POST_LENGTH}.`,
    "Make the candidates meaningfully different from each other: different angles, different openings, different structures.",
    "",
    "RECENT POSTS — DO NOT REPEAT OR PARAPHRASE THESE:",
    recentBlock,
    "",
    "Return only the JSON object described in your instructions.",
  ].join("\n");
}

export function parseAiPosts(raw: string): Array<{ text: string; topic: string; angle: string }> {
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^\uFEFF/, "");
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) cleaned = fence[1].trim();
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  const firstBracket = cleaned.indexOf("[");
  const lastBracket = cleaned.lastIndexOf("]");
  let candidate = cleaned;
  if (firstBracket !== -1 && lastBracket > firstBracket && (firstBrace === -1 || firstBracket < firstBrace)) {
    candidate = cleaned.slice(firstBracket, lastBracket + 1);
  } else if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidate = cleaned.slice(firstBrace, lastBrace + 1);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    throw new Error("The AI response was not valid JSON.");
  }
  let list: unknown;
  if (Array.isArray(parsed)) list = parsed;
  else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    list = obj.posts ?? obj.tweets ?? obj.candidates;
  }
  if (!Array.isArray(list)) throw new Error("The AI response did not include a list of posts.");
  return list
    .map((item) => {
      if (typeof item === "string") return { text: item.trim(), topic: "", angle: "" };
      if (!item || typeof item !== "object") return null;
      const obj = item as Record<string, unknown>;
      const text = typeof obj.text === "string" ? obj.text.trim() : "";
      if (!text) return null;
      return {
        text,
        topic: typeof obj.topic === "string" ? obj.topic.trim().slice(0, 80) : "",
        angle: typeof obj.angle === "string" ? obj.angle.trim().slice(0, 80) : "",
      };
    })
    .filter((item): item is { text: string; topic: string; angle: string } => item !== null);
}
