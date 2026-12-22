export const NICHES = [
  { id: "ai", label: "AI & Technology", description: "Models, tools, and where tech is heading.", keywords: ["AI agents", "LLMs", "automation"] },
  { id: "technology", label: "Technology", description: "Software, hardware, the internet and its discontents.", keywords: ["software", "startups", "privacy"] },
  { id: "business", label: "Business & Strategy", description: "Markets, leadership and company building.", keywords: ["strategy", "leadership", "markets"] },
  { id: "entrepreneurship", label: "Entrepreneurship", description: "Building, shipping and lessons from the arena.", keywords: ["bootstrapping", "shipping", "founders"] },
  { id: "finance", label: "Finance & Investing", description: "Markets, money and long-term thinking.", keywords: ["markets", "investing", "compounding"] },
  { id: "politics", label: "Politics & Policy", description: "Governance, policy and civic debate.", keywords: ["policy", "governance", "public debate"] },
  { id: "health", label: "Health & Longevity", description: "Habits, science and feeling your best.", keywords: ["longevity", "habits", "nutrition"] },
  { id: "marketing", label: "Marketing & Growth", description: "Positioning, distribution and attention.", keywords: ["positioning", "distribution", "content"] },
  { id: "productivity", label: "Productivity & Focus", description: "Systems, habits and meaningful work.", keywords: ["focus", "systems", "deep work"] },
  { id: "science", label: "Science & Research", description: "Discoveries, ideas and how the world works.", keywords: ["research", "discovery", "evidence"] },
  { id: "culture", label: "Culture & Ideas", description: "Media, design and the conversations shaping us.", keywords: ["media", "design", "ideas"] },
  { id: "custom", label: "Something else", description: "Name your own niche and sub-topics.", keywords: [] },
] as const;

export type NicheId = (typeof NICHES)[number]["id"];
export const NICHE_IDS = NICHES.map((n) => n.id) as NicheId[];

export const TONES = [
  { id: "Analytical", label: "Analytical", description: "Calm, evidence-led, clear." },
  { id: "Witty", label: "Witty", description: "Clever and light on its feet." },
  { id: "Direct", label: "Direct", description: "No filler. Says the thing." },
  { id: "Warm", label: "Warm", description: "Generous, human and encouraging." },
  { id: "Inspiring", label: "Inspiring", description: "Uplifting without the fluff." },
  { id: "Provocative", label: "Provocative", description: "Pushes on comfortable assumptions." },
  { id: "Deadpan", label: "Deadpan", description: "Dry humor, straight face." },
  { id: "Optimistic", label: "Optimistic", description: "Forward-looking and possibility-minded." },
] as const;

export const STYLES = [
  { id: "Insight-led", label: "Insight-led", description: "An observation, then a fresh takeaway." },
  { id: "Short & punchy", label: "Short & punchy", description: "One sharp idea. Plenty of white space." },
  { id: "Story-driven", label: "Story-driven", description: "A tiny narrative with a point." },
  { id: "Contrarian", label: "Contrarian", description: "Challenges the default view, fairly." },
  { id: "Practical", label: "Practical", description: "Actionable, specific and useful." },
  { id: "Conversational", label: "Conversational", description: "Sounds like a smart friend texting." },
  { id: "Data-informed", label: "Data-informed", description: "Grounded in mechanisms and evidence." },
  { id: "Aphoristic", label: "Aphoristic", description: "Compact lines that stick." },
] as const;

export const PERSONALITIES = [
  { id: "Builder", label: "Builder", description: "Talks about what is being made and what breaks." },
  { id: "Educator", label: "Educator", description: "Makes complex things click." },
  { id: "Operator", label: "Operator", description: "Processes, incentives and what works in practice." },
  { id: "Analyst", label: "Analyst", description: "Second-order effects and pattern recognition." },
  { id: "Storyteller", label: "Storyteller", description: "Uses scenes and specifics to make a point." },
  { id: "Futurist", label: "Futurist", description: "Connects weak signals to what comes next." },
  { id: "Skeptic", label: "Skeptic", description: "Asks what would have to be true." },
  { id: "Insider", label: "Insider", description: "Shares the unwritten rules of the room." },
] as const;

export const INTENSITY_LEVELS = [
  { level: 1, label: "Gentle", description: "Considered and low-key. Never picks a fight." },
  { level: 2, label: "Measured", description: "Confident, with the edges sanded down." },
  { level: 3, label: "Balanced", description: "Clear opinions, delivered with nuance." },
  { level: 4, label: "Bold", description: "Takes a stance and isn't shy about it." },
  { level: 5, label: "Provocative", description: "Challenges the consensus head-on — respectfully." },
] as const;

export const EMOJI_LEVELS = [
  { id: "none", label: "No emojis" },
  { id: "sparing", label: "Sparingly" },
  { id: "expressive", label: "Expressive" },
] as const;

export const HASHTAG_LEVELS = [
  { id: "none", label: "No hashtags" },
  { id: "sparing", label: "1 max" },
  { id: "expressive", label: "2 max" },
] as const;

export const LANGUAGES = [
  "English", "Spanish", "French", "German", "Portuguese", "Hindi", "Urdu",
  "Arabic", "Japanese", "Korean", "Chinese", "Indonesian", "Turkish", "Italian", "Dutch",
] as const;

export const CADENCE_PRESETS = [
  { minutes: 180, label: "Every 3 hours" },
  { minutes: 240, label: "Every 4 hours" },
  { minutes: 360, label: "Every 6 hours" },
  { minutes: 480, label: "Every 8 hours" },
  { minutes: 720, label: "Every 12 hours" },
  { minutes: 1440, label: "Once a day" },
] as const;

export const DEFAULT_INTERVAL_MINUTES = 210;
export const MIN_INTERVAL_MINUTES = 60;
export const MAX_INTERVAL_MINUTES = 2880;
export const TWEET_LIMIT = 280;
export const MIN_POST_LENGTH = 11;
export const MAX_POST_LENGTH = 264;
export const DEFAULT_POST_LENGTH = 200;
export const MAX_PENDING_QUEUE = 8;
export const FREE_GENERATION_LIMIT = 3;
export const MAX_KEYWORDS = 8;
export const MAX_KEYWORD_LENGTH = 40;

export const PUBLISHING_MODES = [
  {
    id: "manual",
    label: "Approval required",
    shortLabel: "Manual approval",
    description: "Cadence writes posts and holds them for your review. Nothing goes live until you approve it.",
  },
  {
    id: "auto",
    label: "Full autopilot",
    shortLabel: "Autopilot",
    description: "Cadence writes and publishes on schedule by itself. You can pause anytime.",
  },
] as const;

export const TWEET_STATUSES = [
  "pending", "queued", "publishing", "published", "rejected", "failed", "cancelled",
] as const;
export type TweetStatus = (typeof TWEET_STATUSES)[number];

export const TWEET_VIEWS = ["pending", "queue", "published", "failed", "archived", "all"] as const;
export type TweetView = (typeof TWEET_VIEWS)[number];

export const STATUS_LABELS: Record<TweetStatus, string> = {
  pending: "Awaiting approval",
  queued: "Queued",
  publishing: "Publishing",
  published: "Published",
  rejected: "Rejected",
  failed: "Needs attention",
  cancelled: "Cancelled",
};

export interface SettingsData {
  niche: NicheId;
  customNiche: string;
  audience: string;
  keywords: string[];
  tone: string;
  style: string;
  personality: string;
  intensity: number;
  language: string;
  emojiLevel: string;
  hashtagLevel: string;
  customInstructions: string;
  postLength: number;
  timezone: string;
  intervalMinutes: number;
  publishingMode: "manual" | "auto";
  automationStatus: "active" | "paused";
}

export const DEFAULT_SETTINGS: SettingsData = {
  niche: "ai",
  customNiche: "",
  audience: "",
  keywords: [],
  tone: "Analytical",
  style: "Insight-led",
  personality: "Builder",
  intensity: 3,
  language: "English",
  emojiLevel: "sparing",
  hashtagLevel: "none",
  customInstructions: "",
  postLength: DEFAULT_POST_LENGTH,
  timezone: "UTC",
  intervalMinutes: DEFAULT_INTERVAL_MINUTES,
  publishingMode: "manual",
  automationStatus: "paused",
};

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function estimateWordsForLength(chars: number): number {
  if (!Number.isFinite(chars)) return 1;
  return Math.max(1, Math.round(chars / 5.5));
}

export interface PostLengthRange {
  target: number;
  min: number;
  max: number;
  estimatedWords: number;
}

export function postLengthRange(target?: number | null): PostLengthRange {
  const requested = typeof target === "number" && Number.isFinite(target) ? Math.round(target) : DEFAULT_POST_LENGTH;
  const clamped = Math.min(MAX_POST_LENGTH, Math.max(MIN_POST_LENGTH, requested));
  const spread = Math.max(6, Math.round(clamped * 0.15));
  return {
    target: clamped,
    min: Math.max(MIN_POST_LENGTH, clamped - spread),
    max: Math.min(MAX_POST_LENGTH, clamped + spread),
    estimatedWords: estimateWordsForLength(clamped),
  };
}

export function resolveNicheLabel(settings: { niche: string; customNiche: string }): string {
  if (settings.niche === "custom") return settings.customNiche.trim() || "Custom niche";
  return NICHES.find((n) => n.id === settings.niche)?.label ?? settings.niche;
}

export function formatInterval(minutes: number): string {
  if (minutes < 60) return `Every ${minutes} min`;
  const hours = minutes / 60;
  const pretty = Number.isInteger(hours) ? String(hours) : hours.toFixed(1).replace(/\.0$/, "");
  return hours === 24 ? "Once a day" : `Every ${pretty} hours`;
}

export function intensityInfo(level: number) {
  return INTENSITY_LEVELS.find((l) => l.level === level) ?? INTENSITY_LEVELS[2];
}
