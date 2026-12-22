export interface User {
  id: string;
  name: string;
  email: string;
  isDemo: boolean;
  createdAt: string;
}

export interface Settings {
  niche: string;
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
  nextRunAt: string | null;
  lastRunAt: string | null;
  onboardingCompleted: boolean;
  onboardingCompletedAt: string | null;
  updatedAt: string;
}

export interface XAccount {
  xUserId: string;
  username: string;
  name: string;
  profileImageUrl: string | null;
  isSimulated: boolean;
  needsReconnect: boolean;
  scopes: string;
  connectedAt: string;
  updatedAt: string;
}

export interface PublicConfig {
  demoEnabled: boolean;
  xConfigured: boolean;
  xSimulationAvailable: boolean;
  aiProvider: string;
  aiModel: string | null;
  aiIsDemo: boolean;
}

export type TweetStatus =
  | "pending"
  | "queued"
  | "publishing"
  | "published"
  | "rejected"
  | "failed"
  | "cancelled";

export interface Tweet {
  id: string;
  content: string;
  wordCount: number;
  topic: string;
  angle: string;
  status: TweetStatus;
  queueReason: "auto_schedule" | "manual_approve" | "manual_compose" | null;
  scheduledFor: string | null;
  publishedAt: string | null;
  xTweetId: string | null;
  xUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  attemptCount: number;
  editedByUser: boolean;
  source: "ai" | "manual" | string;
  isSample: boolean;
  simulated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Counts {
  pending: number;
  queued: number;
  published: number;
  failed: number;
  archived: number;
  all: number;
}

export type TweetView = "pending" | "queue" | "published" | "failed" | "archived" | "all";

export interface ActivityItem {
  id: string;
  type: string;
  message: string;
  meta: Record<string, unknown>;
  createdAt: string;
}

export interface WorkerStatus {
  online: boolean;
  lastSeenAt: string | null;
  workerId: string | null;
}

export interface ChartDay {
  date: string;
  label: string;
  generated: number;
  published: number;
}

export interface AiStatus {
  shared: { available: boolean; isDemo: boolean; provider: string };
  freeGenerations: { limit: number; used: number; remaining: number; enforced: boolean };
  ownKey: { provider: string; providerLabel: string; model: string; masked: string; updatedAt: string } | null;
  gateMessage: string | null;
}

export interface DashboardData {
  user: User;
  settings: Settings;
  xAccount: XAccount | null;
  config: PublicConfig;
  ai: AiStatus;
  onboardingCompleted: boolean;
  counts: Counts;
  stats: {
    published: number;
    pending: number;
    queued: number;
    failed: number;
    publishedLast7Days: number;
    generatedLast7Days: number;
  };
  worker: WorkerStatus;
  pendingPreview: Tweet[];
  recentActivity: ActivityItem[];
  chart: ChartDay[];
  serverTime: string;
}

export interface MeResponse {
  user: User;
  settings: Settings;
  onboardingCompleted: boolean;
  xAccount: XAccount | null;
}

export interface TweetListResponse {
  items: Tweet[];
  nextCursor: string | null;
  counts: Counts;
}

export interface AuthResponse extends MeResponse {}
