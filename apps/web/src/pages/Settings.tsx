import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CheckCircle2,
  FlaskConical,
  Link2,
  LockKeyhole,
  LogOut,
  RefreshCw,
  Save,
  ShieldCheck,
  KeyRound,
  Unplug,
  UserRound,
  X as XIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  DEFAULT_POST_LENGTH,
  EMOJI_LEVELS,
  HASHTAG_LEVELS,
  INTENSITY_LEVELS,
  LANGUAGES,
  MAX_POST_LENGTH,
  MIN_POST_LENGTH,
  NICHES,
  PERSONALITIES,
  STYLES,
  TONES,
  countWords,
  intensityInfo,
  postLengthRange,
  resolveNicheLabel,
  type NicheId,
} from "@cadence/core/options";
import { api, errorMessage } from "../lib/api";
import { formatDateTime, formatLongDate } from "../lib/format";
import { buildVoicePreview } from "../lib/voicePreview";
import type { AiStatus, DashboardData, MeResponse, Settings, User, XAccount } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import {
  Avatar,
  ErrorNote,
  InfoNote,
  Modal,
  Pill,
  Spinner,
  TagInput,
} from "../components/ui";
import { TweetText } from "../components/TweetText";

interface ProfileDraft {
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
}

const FALLBACK_PROFILE: ProfileDraft = {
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
};

const AI_PROVIDER_OPTIONS = [
  { id: "gemini", label: "Google Gemini", hint: "gemini-2.5-flash" },
  { id: "openai", label: "OpenAI", hint: "gpt-4.1-mini" },
  { id: "openrouter", label: "OpenRouter", hint: "openai/gpt-4.1-mini" },
  { id: "anthropic", label: "Anthropic", hint: "claude-sonnet-4-5" },
] as const;

const AI_KEY_PLACEHOLDERS: Record<string, string> = {
  gemini: "AIza…",
  openai: "sk-…",
  openrouter: "sk-or-v1-…",
  anthropic: "sk-ant-…",
};

function profileFrom(settings: Settings | null): ProfileDraft {
  if (!settings) return FALLBACK_PROFILE;
  return {
    niche: settings.niche,
    customNiche: settings.customNiche,
    audience: settings.audience,
    keywords: settings.keywords ?? [],
    tone: settings.tone,
    style: settings.style,
    personality: settings.personality,
    intensity: settings.intensity,
    language: settings.language,
    emojiLevel: settings.emojiLevel,
    hashtagLevel: settings.hashtagLevel,
    customInstructions: settings.customInstructions,
    postLength: settings.postLength ?? DEFAULT_POST_LENGTH,
  };
}

export function SettingsPage() {
  const { settings, xAccount: authAccount, user, config, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const dashboardQuery = useQuery<DashboardData>({
    queryKey: ["dashboard"],
    queryFn: () => api<DashboardData>("/dashboard"),
    staleTime: 15_000,
  });
  const xAccount = dashboardQuery.data?.xAccount ?? authAccount;
  const ai = dashboardQuery.data?.ai ?? null;

  const [draft, setDraft] = useState<ProfileDraft>(() => profileFrom(settings));
  const [baseline, setBaseline] = useState<ProfileDraft>(() => profileFrom(settings));
  const initialized = useRef(Boolean(settings));
  const [formError, setFormError] = useState<string | null>(null);

  const [name, setName] = useState(user?.name ?? "");
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [xNotice, setXNotice] = useState<{ kind: "success" | "error"; text: string } | null>(() => {
    const x = searchParams.get("x");
    if (x === "connected") return { kind: "success", text: "X account connected successfully." };
    if (x === "error") return { kind: "error", text: searchParams.get("message") || "X connection didn't complete. Please try again." };
    return null;
  });

  useEffect(() => {
    if (settings && !initialized.current) {
      const next = profileFrom(settings);
      setDraft(next);
      setBaseline(next);
      initialized.current = true;
    }
  }, [settings]);

  useEffect(() => {
    if (user?.name) setName(user.name);
  }, [user?.name]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(baseline), [draft, baseline]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const patch = (partial: Partial<ProfileDraft>) => setDraft((prev) => ({ ...prev, ...partial }));

  const syncCaches = async (nextSettings: Settings, nextAccount?: XAccount | null) => {
    queryClient.setQueryData<DashboardData | undefined>(["dashboard"], (old) =>
      old ? { ...old, settings: nextSettings, xAccount: nextAccount === undefined ? old.xAccount : nextAccount } : old,
    );
    queryClient.setQueryData<MeResponse | null>(["me"], (old) =>
      old
        ? { ...old, settings: nextSettings, xAccount: nextAccount === undefined ? old.xAccount : nextAccount, onboardingCompleted: nextSettings.onboardingCompleted }
        : old,
    );
    await refresh();
    queryClient.invalidateQueries({ queryKey: ["tweets"] });
  };

  const saveMutation = useMutation({
    mutationFn: (body: ProfileDraft) =>
      api<{ settings: Settings; xAccount: XAccount | null }>("/settings", { method: "PUT", body }),
    onSuccess: async (data) => {
      const next = profileFrom(data.settings);
      setDraft(next);
      setBaseline(next);
      setFormError(null);
      await syncCaches(data.settings, data.xAccount);
      toast.success("Settings saved — new posts will use your updated brief");
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const nameMutation = useMutation({
    mutationFn: (nextName: string) => api<{ user: User }>("/auth/me", { method: "PATCH", body: { name: nextName } }),
    onSuccess: async () => {
      await refresh();
      toast.success("Name updated");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const connectMutation = useMutation({
    mutationFn: () => api<{ url: string }>("/x/connect"),
    onSuccess: (data) => {
      window.location.href = data.url;
    },
    onError: (error) => setXNotice({ kind: "error", text: errorMessage(error) }),
  });

  const simulateMutation = useMutation({
    mutationFn: () => api<{ xAccount: XAccount }>("/x/simulate", { method: "POST" }),
    onSuccess: async () => {
      setXNotice({ kind: "success", text: "Simulated X account connected. Publishing now runs in demo mode." });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      await refresh();
      toast.success("Simulated X connected");
    },
    onError: (error) => setXNotice({ kind: "error", text: errorMessage(error) }),
  });

  const disconnectMutation = useMutation({
    mutationFn: () => api<{ ok: boolean }>("/x/disconnect", { method: "POST" }),
    onSuccess: async () => {
      setDisconnectOpen(false);
      setXNotice(null);
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["tweets"] });
      await refresh();
      toast.success("X disconnected — automation is paused and queued posts were cancelled");
    },
    onError: (error) => {
      toast.error(errorMessage(error));
    },
  });

  const [aiProvider, setAiProvider] = useState<"openai" | "gemini" | "openrouter" | "anthropic">("gemini");
  const [aiKey, setAiKey] = useState("");
  const [aiModel, setAiModel] = useState("");
  const [aiFormOpen, setAiFormOpen] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const syncAi = (next: AiStatus) => {
    queryClient.setQueryData<DashboardData | undefined>(["dashboard"], (old) => (old ? { ...old, ai: next } : old));
    queryClient.setQueryData(["ai"], { ai: next });
  };

  const aiKeyMutation = useMutation({
    mutationFn: () =>
      api<{ ok: boolean; ai: AiStatus }>("/ai/key", {
        method: "PUT",
        body: { provider: aiProvider, apiKey: aiKey.trim(), model: aiModel.trim() || undefined },
      }),
    onSuccess: ({ ai: next }) => {
      syncAi(next);
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setAiKey("");
      setAiModel("");
      setAiError(null);
      setAiFormOpen(false);
      toast.success("Your AI key is connected — generation now runs on your account");
    },
    onError: (error) => {
      setAiError(errorMessage(error));
    },
  });

  const aiRemoveMutation = useMutation({
    mutationFn: () => api<{ ok: boolean; ai: AiStatus }>("/ai/key", { method: "DELETE" }),
    onSuccess: ({ ai: next }) => {
      syncAi(next);
      setAiFormOpen(false);
      toast.success("AI key removed");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  useEffect(() => {
    if (!searchParams.get("ai")) return;
    setAiFormOpen(true);
    const timer = window.setTimeout(() => {
      document.getElementById("ai-access")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 140);
    return () => window.clearTimeout(timer);
  }, [searchParams]);

  const handleSave = () => {
    setFormError(null);
    if (draft.niche === "custom" && !draft.customNiche.trim()) {
      setFormError("Name your custom niche so Cadence knows what to write about.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (!draft.audience.trim()) {
      setFormError("Add a short description of who you're writing for.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    saveMutation.mutate({ ...draft, customNiche: draft.customNiche.trim(), audience: draft.audience.trim(), customInstructions: draft.customInstructions.trim() });
  };

  const handleLogout = async () => {
    await logout();
    toast.success("Signed out");
    navigate("/");
  };

  if (!settings) {
    return (
      <div className="mx-auto max-w-[1080px] animate-fade-in space-y-5">
        <div className="skeleton h-28 rounded-3xl" />
        <div className="skeleton h-[420px] rounded-3xl" />
      </div>
    );
  }

  const nicheLabel = resolveNicheLabel({ niche: draft.niche as NicheId, customNiche: draft.customNiche });
  const selectedNichePreset = NICHES.find((item) => item.id === draft.niche) ?? NICHES[0];
  const intensity = intensityInfo(draft.intensity);
  const lengthRange = postLengthRange(draft.postLength);
  const previewText = buildVoicePreview(draft.tone, nicheLabel);
  const timezone = settings.timezone || "UTC";
  const xNeedsReconnect = Boolean(xAccount?.needsReconnect && !xAccount.isSimulated);
  const showSimulation = Boolean(config?.xSimulationAvailable && (!config?.xConfigured || user?.isDemo));
  const nameDirty = name.trim() !== (user?.name ?? "") && name.trim().length > 0;

  return (
    <div className="mx-auto max-w-[1120px] animate-fade-in">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Settings</p>
          <h1 className="mt-2 font-display text-[clamp(2.4rem,5vw,3.5rem)] leading-[0.98] tracking-[-0.02em] text-ink">Make it yours.</h1>
          <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-muted">Tune what Cadence writes about, how it sounds, and which X account it publishes to.</p>
        </div>
        <div className="flex shrink-0 items-center gap-3 self-start sm:self-auto">
          {dirty ? <span className="hidden text-[12px] text-warn sm:inline">Unsaved changes</span> : null}
          <button
            type="button"
            className="btn btn-primary btn-md"
            onClick={handleSave}
            disabled={!dirty || saveMutation.isPending}
          >
            {saveMutation.isPending ? <Spinner /> : dirty ? <Save className="h-4 w-4" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
            {saveMutation.isPending ? "Saving…" : dirty ? "Save changes" : "All saved"}
          </button>
        </div>
      </div>

      {formError ? <ErrorNote className="mt-5">{formError}</ErrorNote> : null}

      <div className="mt-7 grid gap-5 lg:grid-cols-[1fr_350px]">
        <div className="space-y-5">
          <section className="card p-5 sm:p-7">
            <div className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-lime-soft text-ink">
                <UserRound className="h-4.5 w-4.5" aria-hidden="true" strokeWidth={1.9} />
              </span>
              <div>
                <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">Content focus</h2>
                <p className="mt-1 text-[13px] text-muted">What Cadence writes about, and who it's writing for.</p>
              </div>
            </div>

            <div className="mt-6">
              <label htmlFor="niche" className="label">Niche</label>
              <div className="grid gap-3 sm:grid-cols-[240px_1fr] sm:items-center">
                <select
                  id="niche"
                  value={draft.niche}
                  onChange={(event) => patch({ niche: event.target.value, customNiche: event.target.value === "custom" ? draft.customNiche : "" })}
                  className="input appearance-none"
                >
                  {NICHES.map((niche) => <option key={niche.id} value={niche.id}>{niche.label}</option>)}
                </select>
                <p className="text-[12.5px] leading-relaxed text-muted">{selectedNichePreset.description}</p>
              </div>
              {draft.niche === "custom" ? (
                <div className="mt-4">
                  <label htmlFor="customNiche" className="label">Name your custom niche</label>
                  <input
                    id="customNiche"
                    type="text"
                    value={draft.customNiche}
                    onChange={(event) => patch({ customNiche: event.target.value })}
                    maxLength={60}
                    placeholder="e.g. Urban design and public space"
                    className="input"
                  />
                </div>
              ) : null}
            </div>

            <div className="mt-5">
              <label htmlFor="audience" className="label">Who are you writing for?</label>
              <input
                id="audience"
                type="text"
                value={draft.audience}
                onChange={(event) => patch({ audience: event.target.value })}
                maxLength={160}
                placeholder="e.g. Founders and operators who want practical AI, not hype"
                className="input"
              />
            </div>

            <div className="mt-5">
              <label className="label">Sub-topics and keywords <span className="font-normal text-faint">(optional)</span></label>
              <TagInput values={draft.keywords} onChange={(keywords) => patch({ keywords })} max={8} />
              {draft.niche !== "custom" && selectedNichePreset.keywords.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11.5px] text-faint">Suggested:</span>
                  {selectedNichePreset.keywords.map((keyword) => {
                    const added = draft.keywords.some((item) => item.toLowerCase() === keyword.toLowerCase());
                    return (
                      <button
                        key={keyword}
                        type="button"
                        disabled={added || draft.keywords.length >= 8}
                        onClick={() => patch({ keywords: [...draft.keywords, keyword] })}
                        className={`rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition ${
                          added ? "border-transparent bg-cream text-faint" : "border-line-strong bg-paper text-ink/70 hover:border-ink/40 hover:text-ink disabled:opacity-40"
                        }`}
                      >
                        {added ? "✓ " : "+ "}{keyword}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </section>

          <section className="card p-5 sm:p-7">
            <div className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-flame-soft text-flame-ink">
                <Save className="h-4.5 w-4.5" aria-hidden="true" strokeWidth={1.9} />
              </span>
              <div>
                <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">Voice &amp; personality</h2>
                <p className="mt-1 text-[13px] text-muted">The difference between "an AI wrote this" and "you wrote this".</p>
              </div>
            </div>

            <div className="mt-6">
              <p className="label">Tone</p>
              <div className="flex flex-wrap gap-2">
                {TONES.map((tone) => (
                  <button key={tone.id} type="button" title={tone.description} onClick={() => patch({ tone: tone.id })} aria-pressed={draft.tone === tone.id} className={`chip ${draft.tone === tone.id ? "chip-selected" : ""}`}>
                    {tone.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[12px] text-muted">{TONES.find((tone) => tone.id === draft.tone)?.description}</p>
            </div>

            <div className="mt-6 border-t border-line pt-6">
              <p className="label">Writing style</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {STYLES.map((style) => {
                  const selected = draft.style === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => patch({ style: style.id })}
                      aria-pressed={selected}
                      className={`rounded-2xl border p-3 text-left transition ${selected ? "border-primary bg-lime-soft/60" : "border-line bg-surface-2/50 hover:border-ink/25 hover:bg-surface-2"}`}
                    >
                      <span className="flex items-center justify-between gap-2 text-[13px] font-semibold text-ink">
                        {style.label}
                        {selected ? <Check className="h-3.5 w-3.5" strokeWidth={2.6} aria-hidden="true" /> : null}
                      </span>
                      <span className="mt-0.5 block text-[11.5px] leading-snug text-muted">{style.description}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 border-t border-line pt-6">
              <p className="label">Personality</p>
              <div className="flex flex-wrap gap-2">
                {PERSONALITIES.map((personality) => (
                  <button key={personality.id} type="button" title={personality.description} onClick={() => patch({ personality: personality.id })} aria-pressed={draft.personality === personality.id} className={`chip ${draft.personality === personality.id ? "chip-selected" : ""}`}>
                    {personality.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[12px] text-muted">{PERSONALITIES.find((item) => item.id === draft.personality)?.description}</p>
            </div>

            <div className="mt-6 border-t border-line pt-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="label mb-0">Intensity</p>
                  <p className="mt-1 text-[12px] text-muted">How strongly should Cadence push its opinions?</p>
                </div>
                <span className="rounded-full bg-primary px-3 py-1 text-[11.5px] font-semibold text-primary-fg">{intensity.level} · {intensity.label}</span>
              </div>
              <input
                type="range"
                min={1}
                max={5}
                step={1}
                value={draft.intensity}
                onChange={(event) => patch({ intensity: Number(event.target.value) })}
                className="mt-5 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-line-strong accent-ink"
                aria-label="Writing intensity"
              />
              <div className="mt-2 flex justify-between text-[11px] font-medium text-faint">
                {INTENSITY_LEVELS.map((level) => (
                  <button key={level.level} type="button" onClick={() => patch({ intensity: level.level })} className="rounded px-1 transition hover:text-ink">
                    {level.label}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-[12.5px] text-muted">{intensity.description}</p>
            </div>

            <div className="mt-6 border-t border-line pt-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <label htmlFor="postLength" className="label mb-0">Post length</label>
                  <p className="mt-1 text-[12px] text-muted">How long should each post be? Cadence aims for a range around your target — no need to hit an exact count.</p>
                </div>
                <span className="whitespace-nowrap rounded-full bg-primary px-3 py-1 text-[11.5px] font-semibold text-primary-fg">
                  {draft.postLength} chars · ~{lengthRange.estimatedWords} words
                </span>
              </div>
              <input
                id="postLength"
                type="range"
                min={MIN_POST_LENGTH}
                max={MAX_POST_LENGTH}
                step={1}
                value={draft.postLength}
                onChange={(event) => patch({ postLength: Number(event.target.value) })}
                className="mt-5 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-line-strong accent-ink"
                aria-label="Post length in characters"
                aria-valuetext={`${draft.postLength} characters, about ${lengthRange.estimatedWords} words`}
              />
              <div className="mt-2 flex justify-between text-[11px] font-medium text-faint">
                <span>{MIN_POST_LENGTH} chars</span>
                <span>{MAX_POST_LENGTH} chars</span>
              </div>
              <p className="mt-3 text-[12.5px] text-muted">
                Ideal range: <span className="font-medium text-ink/80">{lengthRange.min}–{lengthRange.max} characters</span> (about {lengthRange.estimatedWords} words). X allows up to 280 characters per post, so the slider stops at {MAX_POST_LENGTH}.
              </p>
            </div>

            <div className="mt-6 grid gap-5 border-t border-line pt-6 sm:grid-cols-2">
              <div>
                <label htmlFor="language" className="label">Language</label>
                <select id="language" value={draft.language} onChange={(event) => patch({ language: event.target.value })} className="input appearance-none">
                  {LANGUAGES.map((language) => <option key={language} value={language}>{language}</option>)}
                </select>
              </div>
              <div>
                <p className="label">Emojis</p>
                <div className="flex flex-wrap gap-1.5">
                  {EMOJI_LEVELS.map((level) => (
                    <button key={level.id} type="button" onClick={() => patch({ emojiLevel: level.id })} className={`chip !px-3 !py-1.5 !text-[12px] ${draft.emojiLevel === level.id ? "chip-selected" : ""}`}>
                      {level.label}
                    </button>
                  ))}
                </div>
                <p className="label mt-3">Hashtags</p>
                <div className="flex flex-wrap gap-1.5">
                  {HASHTAG_LEVELS.map((level) => (
                    <button key={level.id} type="button" onClick={() => patch({ hashtagLevel: level.id })} className={`chip !px-3 !py-1.5 !text-[12px] ${draft.hashtagLevel === level.id ? "chip-selected" : ""}`}>
                      {level.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 border-t border-line pt-6">
              <div className="flex items-center justify-between">
                <label htmlFor="customInstructions" className="label mb-0">Custom instructions <span className="font-normal text-faint">(optional)</span></label>
                <span className="text-[11px] text-faint">{draft.customInstructions.length}/600</span>
              </div>
              <textarea
                id="customInstructions"
                value={draft.customInstructions}
                onChange={(event) => patch({ customInstructions: event.target.value })}
                maxLength={600}
                rows={3}
                placeholder="e.g. Never use the word 'leverage'. Short sentences. No question hooks. Never invent statistics."
                className="input mt-2 min-h-[92px] resize-y"
              />
              <p className="mt-1.5 text-[11.5px] text-faint">These go straight into every writing prompt. Be specific — Cadence follows instructions closely.</p>
            </div>
          </section>
        </div>

        <aside className="space-y-5">
          <section
            id="ai-access"
            className={`card scroll-mt-24 p-5 sm:p-6 ${ai && !ai.ownKey && ai.freeGenerations.enforced && ai.freeGenerations.remaining === 0 ? "border-flame/45 ring-1 ring-flame/25" : ""}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">AI access</p>
                <h2 className="mt-1.5 text-[17px] font-semibold tracking-[-0.015em] text-ink">Generation credits</h2>
              </div>
              <Pill
                tone={ai?.ownKey ? "success" : ai?.freeGenerations.enforced && ai.freeGenerations.remaining === 0 ? "warning" : "neutral"}
                dot
              >
                {ai?.ownKey
                  ? "Your key"
                  : !ai || !ai.freeGenerations.enforced
                    ? "Demo writer"
                    : ai.freeGenerations.remaining === 0
                      ? "Used up"
                      : `${ai.freeGenerations.remaining} left`}
              </Pill>
            </div>

            {ai?.ownKey ? (
              <div className="mt-4">
                <dl className="space-y-2 text-[12.5px]">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted">Provider</dt>
                    <dd className="font-medium text-ink">{ai.ownKey.providerLabel}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted">Key</dt>
                    <dd className="font-mono text-[12px] text-ink">{ai.ownKey.masked}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted">Model</dt>
                    <dd className="truncate font-medium text-ink">{ai.ownKey.model}</dd>
                  </div>
                </dl>
                <p className="mt-3 flex items-start gap-2 text-[11.5px] leading-relaxed text-muted">
                  <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Your generations use your own provider account. Encrypted at rest — never shown in full or logged.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAiFormOpen((open) => !open)}>
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> {aiFormOpen ? "Cancel" : "Replace key"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-sm"
                    onClick={() => aiRemoveMutation.mutate()}
                    disabled={aiRemoveMutation.isPending}
                  >
                    {aiRemoveMutation.isPending ? <Spinner /> : <Unplug className="h-3.5 w-3.5" aria-hidden="true" />}
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4">
                {ai && !ai.freeGenerations.enforced ? (
                  <InfoNote>
                    <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>This server runs the built-in demo writer, so generation is free and unlimited. Add your own key to generate with a real model.</span>
                  </InfoNote>
                ) : (
                  <div>
                    <div className="flex items-center justify-between text-[11.5px] font-medium text-muted">
                      <span>Free generations</span>
                      <span>
                        {ai ? `${ai.freeGenerations.used} of ${ai.freeGenerations.limit} used` : "—"}
                      </span>
                    </div>
                    <div className="mt-2 flex gap-1.5" aria-hidden="true">
                      {Array.from({ length: ai?.freeGenerations.limit ?? 3 }).map((_, index) => (
                        <span
                          key={index}
                          className={`h-1.5 flex-1 rounded-full ${index < (ai?.freeGenerations.used ?? 0) ? "bg-ink/70" : "bg-line-strong"}`}
                        />
                      ))}
                    </div>
                    <p className={`mt-3 text-[12.5px] leading-relaxed ${ai && ai.freeGenerations.enforced && ai.freeGenerations.remaining === 0 ? "font-medium text-flame-ink" : "text-muted"}`}>
                      {ai && ai.freeGenerations.remaining > 0
                        ? `${ai.freeGenerations.remaining} of ${ai.freeGenerations.limit} free generations left on Cadence's key. After that, use your own.`
                        : ai?.gateMessage ?? "Connect your own AI API key to keep generating."}
                    </p>
                  </div>
                )}

                {aiFormOpen || (ai?.freeGenerations.enforced && ai.freeGenerations.remaining === 0) ? null : (
                  <button type="button" className="btn btn-secondary btn-sm mt-4" onClick={() => setAiFormOpen(true)}>
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> Connect your own key
                  </button>
                )}

                {aiFormOpen || (ai?.freeGenerations.enforced && ai.freeGenerations.remaining === 0) ? (
                  <form
                    className="mt-4 space-y-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      setAiError(null);
                      aiKeyMutation.mutate();
                    }}
                  >
                    {aiError ? <ErrorNote>{aiError}</ErrorNote> : null}
                    <div>
                      <label htmlFor="aiProvider" className="label">Provider</label>
                      <select
                        id="aiProvider"
                        className="input appearance-none"
                        value={aiProvider}
                        onChange={(event) => setAiProvider(event.target.value as typeof aiProvider)}
                      >
                        {AI_PROVIDER_OPTIONS.map((option) => (
                          <option key={option.id} value={option.id}>{option.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="aiKey" className="label">API key</label>
                      <input
                        id="aiKey"
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        className="input font-mono text-[12.5px]"
                        placeholder={AI_KEY_PLACEHOLDERS[aiProvider]}
                        value={aiKey}
                        onChange={(event) => setAiKey(event.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="aiModel" className="label">
                        Model <span className="font-normal text-faint">(optional)</span>
                      </label>
                      <input
                        id="aiModel"
                        className="input font-mono text-[12.5px]"
                        placeholder={AI_PROVIDER_OPTIONS.find((option) => option.id === aiProvider)?.hint ?? ""}
                        value={aiModel}
                        onChange={(event) => setAiModel(event.target.value)}
                      />
                    </div>
                    <button type="submit" className="btn btn-primary btn-sm w-full" disabled={aiKeyMutation.isPending || aiKey.trim().length < 20}>
                      {aiKeyMutation.isPending ? <Spinner /> : <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                      {aiKeyMutation.isPending ? "Verifying…" : "Save & verify key"}
                    </button>
                    <p className="flex items-start gap-2 text-[11px] leading-relaxed text-faint">
                      <LockKeyhole className="mt-0.5 h-3 shrink-0" aria-hidden="true" />
                      The key is verified with your provider, encrypted on the server, and never sent back to the browser.
                    </p>
                  </form>
                ) : null}
              </div>
            )}
          </section>

          <section className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Connections</p>
                <h2 className="mt-1.5 text-[17px] font-semibold tracking-[-0.015em] text-ink">X account</h2>
              </div>
              {xAccount ? (
                <Pill tone={xNeedsReconnect ? "danger" : xAccount.isSimulated ? "info" : "success"} dot>
                  {xNeedsReconnect ? "Reconnect" : xAccount.isSimulated ? "Simulated" : "Connected"}
                </Pill>
              ) : (
                <Pill tone="neutral">Not connected</Pill>
              )}
            </div>

            {xNotice ? (
              <div
                role="status"
                className={`mt-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[12.5px] leading-relaxed ${
                  xNotice.kind === "success" ? "border-moss/15 bg-moss-soft text-moss" : "border-danger/15 bg-danger-soft text-danger"
                }`}
              >
                {xNotice.kind === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <XIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                <span>{xNotice.text}</span>
              </div>
            ) : null}

            {xAccount ? (
              <div className="mt-4">
                <div className="flex items-center gap-3 rounded-2xl border border-line bg-cream/40 p-4">
                  <Avatar account={xAccount} name={xAccount.name} size="md" />
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-semibold text-ink">{xAccount.name}</p>
                    <p className="truncate text-[12px] text-muted">@{xAccount.username}</p>
                  </div>
                </div>
                <dl className="mt-3.5 space-y-2 text-[12px]">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Connected</dt>
                    <dd className="text-right font-medium text-ink">{formatDateTime(xAccount.connectedAt, timezone, { weekday: undefined })}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Access</dt>
                    <dd className="text-right font-medium text-ink">Publish posts &amp; read profile</dd>
                  </div>
                </dl>
                {xAccount.isSimulated ? (
                  <InfoNote className="mt-3.5">
                    <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>This is a simulated account. Posts marked “Simulated publish” stay inside Cadence and never reach x.com.</span>
                  </InfoNote>
                ) : null}
                {xNeedsReconnect ? (
                  <ErrorNote className="mt-3.5">X authorization expired or was revoked. Reconnect to keep publishing.</ErrorNote>
                ) : null}
                <div className="mt-4 flex flex-wrap gap-2">
                  {config?.xConfigured ? (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => { setXNotice(null); connectMutation.mutate(); }} disabled={connectMutation.isPending}>
                      {connectMutation.isPending ? <Spinner /> : xAccount.isSimulated ? <Link2 className="h-3.5 w-3.5" aria-hidden="true" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                      {xAccount.isSimulated ? "Connect real X instead" : xAccount.needsReconnect ? "Reconnect X" : "Reconnect"}
                    </button>
                  ) : null}
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => setDisconnectOpen(true)}>
                    <Unplug className="h-3.5 w-3.5" aria-hidden="true" /> Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4">
                <p className="text-[13px] leading-relaxed text-muted">
                  Connect your X account so Cadence can publish approved or autopilot posts on your behalf. You'll approve access on x.com and come right back.
                </p>
                {config?.xConfigured ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-md mt-4 w-full"
                    onClick={() => { setXNotice(null); connectMutation.mutate(); }}
                    disabled={connectMutation.isPending}
                  >
                    {connectMutation.isPending ? <Spinner /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
                    Connect X account
                  </button>
                ) : (
                  <div className="mt-4">
                    <InfoNote tone="warn">
                      <XIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>X API credentials aren't configured on this server yet. Add <code className="rounded bg-ink/10 px-1 py-0.5 text-[11px]">X_CLIENT_ID</code>, <code className="rounded bg-ink/10 px-1 py-0.5 text-[11px]">X_CLIENT_SECRET</code>, and a matching callback URL to connect a real account.</span>
                    </InfoNote>
                    {showSimulation ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-md mt-3 w-full"
                        onClick={() => { setXNotice(null); simulateMutation.mutate(); }}
                        disabled={simulateMutation.isPending}
                      >
                        {simulateMutation.isPending ? <Spinner /> : <FlaskConical className="h-4 w-4" aria-hidden="true" />}
                        Use simulated X (demo)
                      </button>
                    ) : null}
                  </div>
                )}
                <p className="mt-3 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-faint">
                  <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Official OAuth 2.0 with PKCE. Tokens are encrypted at rest and never sent to your browser.
                </p>
              </div>
            )}
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line bg-cream/50 px-5 py-3">
              <span className="eyebrow">Voice preview</span>
              <span className="text-[11px] text-muted">{nicheLabel}</span>
            </div>
            <div className="p-5">
              <div className="flex items-center gap-3">
                <Avatar account={xAccount} name={user?.name ?? "You"} size="sm" />
                <div>
                  <p className="text-[13px] font-semibold leading-tight text-ink">{xAccount?.name ?? user?.name ?? "You"}</p>
                  <p className="text-[11.5px] text-muted">{xAccount ? `@${xAccount.username}` : "your handle"}</p>
                </div>
              </div>
              <div key={draft.tone} className="animate-fade-in mt-3.5">
                <TweetText text={previewText} className="text-[14px]" />
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5">
                <span className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">{draft.tone}</span>
                <span className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">{draft.style}</span>
                <span className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">{draft.personality}</span>
                <span className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">{countWords(previewText)} words</span>
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-faint">Illustrative {countWords(previewText)}-word preview. Real posts follow your niche, keywords, post length, and custom instructions.</p>
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <p className="eyebrow">Account</p>
            <h2 className="mt-1.5 text-[17px] font-semibold tracking-[-0.015em] text-ink">Your profile</h2>
            <div className="mt-4">
              <label htmlFor="accountName" className="label">Name</label>
              <div className="flex gap-2">
                <input
                  id="accountName"
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={60}
                  className="input !py-2.5"
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm shrink-0"
                  disabled={!nameDirty || nameMutation.isPending}
                  onClick={() => nameMutation.mutate(name.trim())}
                >
                  {nameMutation.isPending ? <Spinner /> : "Update"}
                </button>
              </div>
            </div>
            <div className="mt-3.5">
              <p className="label">Email</p>
              <p className="truncate rounded-xl border border-line bg-cream/50 px-3.5 py-2.5 text-[13px] text-muted">{user?.email}</p>
            </div>
            {user?.isDemo ? (
              <p className="mt-3 flex items-center gap-1.5 text-[11.5px] text-muted">
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" /> Demo workspace · expires automatically after 7 days
              </p>
            ) : null}
            <button type="button" className="btn btn-ghost btn-sm mt-4 -ml-2 text-ink/70" onClick={handleLogout}>
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Sign out
            </button>
          </section>

          <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-paper/70 px-4 py-3.5 text-[11.5px] leading-relaxed text-muted">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-moss" aria-hidden="true" />
            <span>Schedule, posting rhythm, and publishing mode live on the <Link to="/app/schedule" className="font-medium text-ink underline underline-offset-2">Schedule</Link> page. Today is {formatLongDate(new Date(), timezone)} for you.</span>
          </div>
        </aside>
      </div>

      <Modal
        open={disconnectOpen}
        onClose={() => { if (!disconnectMutation.isPending) setDisconnectOpen(false); }}
        title="Disconnect X account?"
        description="Cadence will stop publishing until you reconnect."
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-md" onClick={() => setDisconnectOpen(false)} disabled={disconnectMutation.isPending}>
              Keep connected
            </button>
            <button type="button" className="btn btn-danger btn-md" onClick={() => disconnectMutation.mutate()} disabled={disconnectMutation.isPending}>
              {disconnectMutation.isPending ? <Spinner /> : <Unplug className="h-4 w-4" aria-hidden="true" />}
              Disconnect X
            </button>
          </>
        }
      >
        <ul className="space-y-2.5 text-[13px] leading-relaxed text-ink/75">
          <li className="flex items-start gap-2.5">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink/40" />
            Automation will pause immediately.
          </li>
          <li className="flex items-start gap-2.5">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink/40" />
            Any posts waiting in the publishing queue will be cancelled.
          </li>
          <li className="flex items-start gap-2.5">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink/40" />
            Your drafts, history, and settings stay exactly where they are. Reconnect anytime.
          </li>
        </ul>
        {xAccount?.isSimulated ? (
          <p className="mt-4 rounded-xl bg-cream/70 px-3.5 py-3 text-[12px] leading-relaxed text-muted">
            You're disconnecting the simulated demo account (@{xAccount.username}). You can reconnect it later from this page.
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
