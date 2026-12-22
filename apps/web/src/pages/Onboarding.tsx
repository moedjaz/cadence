import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock3,
  FlaskConical,
  Info,
  Link2,
  LockKeyhole,
  Play,
  ShieldCheck,
  Sparkles,
  Unplug,
} from "lucide-react";
import { toast } from "sonner";
import {
  CADENCE_PRESETS,
  DEFAULT_INTERVAL_MINUTES,
  DEFAULT_POST_LENGTH,
  EMOJI_LEVELS,
  HASHTAG_LEVELS,
  INTENSITY_LEVELS,
  LANGUAGES,
  MAX_INTERVAL_MINUTES,
  MAX_POST_LENGTH,
  MIN_INTERVAL_MINUTES,
  MIN_POST_LENGTH,
  NICHES,
  PERSONALITIES,
  STYLES,
  TONES,
  countWords,
  formatInterval,
  intensityInfo,
  postLengthRange,
  resolveNicheLabel,
  type NicheId,
} from "@cadence/core/options";
import { api, errorMessage } from "../lib/api";
import {
  formatDayAndTime,
  formatIntervalLabel,
  listTimezones,
  postsPerDay,
} from "../lib/format";
import { nicheIcon } from "../lib/nicheIcons";
import { buildVoicePreview } from "../lib/voicePreview";
import type { Settings } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { Avatar, ErrorNote, InfoNote, Logo, Spinner, TagInput } from "../components/ui";
import { TweetText } from "../components/TweetText";
import { ThemeToggle } from "../components/ThemeToggle";

const STEPS = [
  { n: 1, label: "Niche" },
  { n: 2, label: "Voice" },
  { n: 3, label: "Schedule" },
  { n: 4, label: "Connect X" },
];

const CADENCE_OPTIONS = [{ minutes: DEFAULT_INTERVAL_MINUTES, label: "Every 3.5 hours" }, ...CADENCE_PRESETS];

interface Draft {
  niche: NicheId | string;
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
}

function draftFromSettings(settings: Settings): Draft {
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
    timezone: settings.timezone || "UTC",
    intervalMinutes: settings.intervalMinutes || DEFAULT_INTERVAL_MINUTES,
    publishingMode: settings.publishingMode === "auto" ? "auto" : "manual",
  };
}

function StepDots({ step, onGo }: { step: number; onGo: (next: number) => void }) {
  return (
    <ol className="flex items-center gap-1.5 sm:gap-2.5" aria-label="Onboarding progress">
      {STEPS.map((item, index) => {
        const complete = item.n < step;
        const current = item.n === step;
        return (
          <li key={item.n} className="flex items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={() => (complete ? onGo(item.n) : undefined)}
              disabled={!complete && !current}
              aria-current={current ? "step" : undefined}
              className={`group flex items-center gap-2 rounded-full px-1 py-1 text-left transition ${complete ? "cursor-pointer" : "cursor-default"}`}
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-bold transition ${
                  complete
                    ? "border-primary bg-primary text-primary-fg"
                    : current
                      ? "border-flame bg-flame text-ink"
                      : "border-line-strong bg-paper text-faint"
                }`}
              >
                {complete ? <Check className="h-3.5 w-3.5" strokeWidth={2.6} aria-hidden="true" /> : item.n}
              </span>
              <span className={`hidden text-[12.5px] font-medium sm:inline ${current ? "text-ink" : complete ? "text-ink/70 group-hover:text-ink" : "text-faint"}`}>
                {item.label}
              </span>
            </button>
            {index < STEPS.length - 1 ? <span className={`h-px w-5 sm:w-8 ${item.n < step ? "bg-ink/40" : "bg-line-strong"}`} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

export function OnboardingPage() {
  const { settings, xAccount, config, user, refresh } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const initialStep = Math.min(4, Math.max(1, Number(searchParams.get("step")) || 1));
  const [step, setStep] = useState(initialStep);
  const [draft, setDraft] = useState<Draft>(() => (settings ? draftFromSettings(settings) : {
    niche: "ai", customNiche: "", audience: "", keywords: [], tone: "Analytical", style: "Insight-led",
    personality: "Builder", intensity: 3, language: "English", emojiLevel: "sparing", hashtagLevel: "none",
    customInstructions: "", postLength: DEFAULT_POST_LENGTH, timezone: "UTC", intervalMinutes: DEFAULT_INTERVAL_MINUTES, publishingMode: "manual",
  }));
  const [initialized, setInitialized] = useState(Boolean(settings));
  const [error, setError] = useState<string | null>(null);
  const [xNotice, setXNotice] = useState<{ kind: "success" | "error"; text: string } | null>(() => {
    const x = searchParams.get("x");
    if (x === "connected") return { kind: "success", text: "X account connected. You're ready to finish." };
    if (x === "error") {
      return { kind: "error", text: searchParams.get("message") || "X connection didn't complete. Please try again." };
    }
    return null;
  });
  const [customHours, setCustomHours] = useState("");

  useEffect(() => {
    if (settings && !initialized) {
      setDraft(draftFromSettings(settings));
      setInitialized(true);
    }
  }, [settings, initialized]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  const patch = (partial: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...partial }));

  const saveMutation = useMutation({
    mutationFn: (body: Partial<Draft>) =>
      api<{ settings: Settings }>("/settings", { method: "PUT", body }),
  });

  const simulateMutation = useMutation({
    mutationFn: () => api<{ xAccount: unknown }>("/x/simulate", { method: "POST" }),
    onSuccess: async () => {
      await refresh();
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setXNotice({ kind: "success", text: "Simulated X account connected. You're ready to finish." });
      toast.success("Simulated X account connected");
    },
    onError: (err) => setXNotice({ kind: "error", text: errorMessage(err) }),
  });

  const connectMutation = useMutation({
    mutationFn: () => api<{ url: string }>("/x/connect"),
    onSuccess: (data) => {
      window.location.href = data.url;
    },
    onError: (err) => setXNotice({ kind: "error", text: errorMessage(err) }),
  });

  const completeMutation = useMutation({
    mutationFn: () => api<{ settings: Settings }>("/onboarding/complete", { method: "POST" }),
    onSuccess: async () => {
      await refresh();
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("You're all set — automation is live");
      navigate("/app", { replace: true });
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const updateAndGo = async (nextStep: number, body: Partial<Draft>) => {
    setError(null);
    try {
      await saveMutation.mutateAsync(body);
      setStep(nextStep);
      navigate(`/onboarding?step=${nextStep}`, { replace: true });
      setXNotice(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const selectedNiche = NICHES.find((item) => item.id === draft.niche) ?? NICHES[0];
  const nicheLabel = resolveNicheLabel({ niche: draft.niche as NicheId, customNiche: draft.customNiche });
  const intensity = intensityInfo(draft.intensity);
  const lengthRange = postLengthRange(draft.postLength);
  const previewText = buildVoicePreview(draft.tone, nicheLabel);
  const timezone = draft.timezone || "UTC";
  const nextSlots = useMemo(() => {
    const base = Date.now() + draft.intervalMinutes * 60_000;
    return [0, 1, 2].map((index) => new Date(base + index * draft.intervalMinutes * 60_000).toISOString());
  }, [draft.intervalMinutes]);

  const validateStep1 = (): string | null => {
    if (!draft.niche) return "Pick a niche to continue.";
    if (draft.niche === "custom" && !draft.customNiche.trim()) return "Name your custom niche so Cadence knows what to write about.";
    if (!draft.audience.trim()) return "Describe who you're writing for — even a short phrase helps.";
    return null;
  };

  const handleStep1Continue = () => {
    const problem = validateStep1();
    if (problem) return setError(problem);
    void updateAndGo(2, {
      niche: draft.niche,
      customNiche: draft.customNiche.trim(),
      audience: draft.audience.trim(),
      keywords: draft.keywords,
    });
  };

  const handleStep2Continue = () => {
    void updateAndGo(3, {
      tone: draft.tone,
      style: draft.style,
      personality: draft.personality,
      intensity: draft.intensity,
      language: draft.language,
      emojiLevel: draft.emojiLevel,
      hashtagLevel: draft.hashtagLevel,
      customInstructions: draft.customInstructions.trim(),
      postLength: draft.postLength,
    });
  };

  const handleStep3Continue = () => {
    if (draft.intervalMinutes < MIN_INTERVAL_MINUTES || draft.intervalMinutes > MAX_INTERVAL_MINUTES) {
      return setError("Choose an interval between 1 hour and 48 hours.");
    }
    void updateAndGo(4, {
      publishingMode: draft.publishingMode,
      intervalMinutes: draft.intervalMinutes,
      timezone: draft.timezone,
    });
  };

  const switchToManual = async () => {
    setError(null);
    try {
      await saveMutation.mutateAsync({ publishingMode: "manual" });
      patch({ publishingMode: "manual" });
      toast.success("Switched to Approval required");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const applyCustomHours = (value: string) => {
    setCustomHours(value);
    const hours = Number(value);
    if (value.trim() === "" || Number.isNaN(hours)) return;
    const minutes = Math.round(Math.min(48, Math.max(1, hours)) * 60);
    patch({ intervalMinutes: minutes });
  };

  const stepTitle = {
    1: { eyebrow: "Step 1 · Your beat", title: "What should Cadence sound off about?", copy: "Pick a domain or name your own. The sharper your niche and audience, the less generic every post feels." },
    2: { eyebrow: "Step 2 · Your voice", title: "How should it sound?", copy: "Choose the tone, style, and post length that feel like you. You can change any of this later — Cadence adapts the prompt immediately." },
    3: { eyebrow: "Step 3 · Your rhythm", title: "When should it show up?", copy: "Choose how Cadence publishes and how often. The default is every 3.5 hours — around six thoughtful posts a day." },
    4: { eyebrow: "Step 4 · Connect X", title: "Ready to publish?", copy: "Connect your X account through X's official OAuth flow. Cadence only asks for what it needs to post on your behalf." },
  }[step as 1 | 2 | 3 | 4];

  const canFinish = draft.publishingMode === "manual" || Boolean(xAccount);
  const xNeedsReconnect = Boolean(xAccount?.needsReconnect && !xAccount.isSimulated);
  const showSimulatedOption = Boolean(config?.xSimulationAvailable && (!config?.xConfigured || user?.isDemo));
  const busy = saveMutation.isPending;

  return (
    <div className="min-h-screen bg-cream">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-cream/90 backdrop-blur-xl">
        <div className="mx-auto flex h-[66px] max-w-[1120px] items-center justify-between px-5 sm:px-7">
          <Logo />
          <div className="flex items-center gap-3">
            <span className="hidden text-[12px] text-muted sm:inline">{user?.name}</span>
            <span className="hidden rounded-full border border-line bg-paper px-3 py-1 text-[11.5px] font-medium text-muted sm:inline-block">Step {step} of 4</span>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1120px] px-5 pb-24 pt-7 sm:px-7 sm:pt-10">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <StepDots
            step={step}
            onGo={(next) => {
              setError(null);
              setStep(next);
              navigate(`/onboarding?step=${next}`, { replace: true });
            }}
          />
          <div className="hidden items-center gap-2 text-[12px] text-muted sm:flex">
            <ShieldCheck className="h-4 w-4 text-moss" aria-hidden="true" /> Your drafts, your call — nothing publishes until you say so
          </div>
        </div>

        <div className="mb-7 max-w-[680px]">
          <p className="eyebrow">{stepTitle?.eyebrow}</p>
          <h1 className="mt-2.5 font-display text-[clamp(2.4rem,5.2vw,3.7rem)] leading-[1.0] tracking-[-0.02em] text-ink text-balance">
            {stepTitle?.title}
          </h1>
          <p className="mt-3 text-[14.5px] leading-relaxed text-muted">{stepTitle?.copy}</p>
        </div>

        {error ? <ErrorNote className="mb-5 max-w-[860px]">{error}</ErrorNote> : null}

        {step === 1 ? (
          <div className="animate-fade-up grid gap-5 lg:grid-cols-[1.35fr_0.65fr]">
            <div className="card p-5 sm:p-7">
              <p className="label">Choose your niche</p>
              <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {NICHES.map((niche) => {
                  const Icon = nicheIcon(niche.id);
                  const selected = draft.niche === niche.id;
                  return (
                    <button
                      key={niche.id}
                      type="button"
                      onClick={() => patch({ niche: niche.id, keywords: [] })}
                      aria-pressed={selected}
                      className={`relative flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all duration-150 ${
                        selected
                          ? "border-primary bg-lime-soft/70 shadow-selected"
                          : "border-line bg-surface-2/60 hover:border-ink/25 hover:bg-surface-2"
                      }`}
                    >
                      <div className="flex w-full items-start justify-between">
                        <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${selected ? "bg-night text-lime" : "bg-cream text-ink/65"}`}>
                          <Icon className="h-4 w-4" aria-hidden="true" strokeWidth={1.9} />
                        </span>
                        {selected ? <CheckCircle2 className="h-4.5 w-4.5 text-ink" aria-hidden="true" /> : null}
                      </div>
                      <span className="mt-2.5 text-[13px] font-semibold leading-tight tracking-[-0.01em] text-ink">{niche.label}</span>
                      <span className="mt-1 text-[11.5px] leading-snug text-muted">{niche.description}</span>
                    </button>
                  );
                })}
              </div>

              {draft.niche === "custom" ? (
                <div className="mt-5 animate-fade-in">
                  <label htmlFor="customNiche" className="label">Name your niche</label>
                  <input
                    id="customNiche"
                    type="text"
                    value={draft.customNiche}
                    onChange={(event) => patch({ customNiche: event.target.value })}
                    placeholder="e.g. Urban design and public space"
                    maxLength={60}
                    className="input"
                  />
                </div>
              ) : null}

              <div className="mt-6">
                <label htmlFor="audience" className="label">Who are you writing for?</label>
                <input
                  id="audience"
                  type="text"
                  value={draft.audience}
                  onChange={(event) => patch({ audience: event.target.value })}
                  placeholder="e.g. Founders and operators who want practical AI, not hype"
                  maxLength={160}
                  className="input"
                />
                <p className="mt-1.5 text-[11.5px] text-faint">A specific audience makes the writing sharper. One sentence is plenty.</p>
              </div>

              <div className="mt-5">
                <label className="label">Sub-topics and keywords <span className="font-normal text-faint">(optional)</span></label>
                <TagInput values={draft.keywords} onChange={(keywords) => patch({ keywords })} max={8} />
                {selectedNiche.keywords.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11.5px] text-faint">Suggested:</span>
                    {selectedNiche.keywords.map((keyword) => {
                      const added = draft.keywords.some((item) => item.toLowerCase() === keyword.toLowerCase());
                      return (
                        <button
                          key={keyword}
                          type="button"
                          disabled={added || draft.keywords.length >= 8}
                          onClick={() => patch({ keywords: [...draft.keywords, keyword] })}
                          className={`rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition ${
                            added
                              ? "border-transparent bg-cream text-faint"
                              : "border-line-strong bg-paper text-ink/70 hover:border-ink/40 hover:text-ink disabled:opacity-40"
                          }`}
                        >
                          {added ? "✓ " : "+ "}{keyword}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </div>

            <aside className="hidden flex-col justify-between rounded-3xl bg-night p-6 text-mist lg:flex">
              <div>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-lime text-on-lime">
                  <Sparkles className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <h3 className="mt-5 font-display text-[28px] leading-[1.05] tracking-[-0.01em]">A narrow beat beats a broad vibe.</h3>
                <p className="mt-3 text-[13px] leading-relaxed text-mist/65">
                  "AI for founders" gives Cadence something to argue with. "Tech" gives it a hundred boring directions. Add sub-topics to go deeper.
                </p>
              </div>
              <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.05] p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mist/55">You're building around</p>
                <p className="mt-2 font-display text-[25px] leading-tight text-mist">{nicheLabel}</p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {(draft.keywords.length ? draft.keywords : selectedNiche.keywords.slice(0, 3)).map((keyword) => (
                    <span key={keyword} className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-mist/65">{keyword}</span>
                  ))}
                </div>
              </div>
            </aside>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="animate-fade-up grid gap-5 lg:grid-cols-[1.25fr_0.75fr]">
            <div className="space-y-5">
              <div className="card p-5 sm:p-7">
                <div>
                  <p className="label">Tone</p>
                  <div className="flex flex-wrap gap-2">
                    {TONES.map((tone) => (
                      <button
                        key={tone.id}
                        type="button"
                        title={tone.description}
                        onClick={() => patch({ tone: tone.id })}
                        aria-pressed={draft.tone === tone.id}
                        className={`chip ${draft.tone === tone.id ? "chip-selected" : ""}`}
                      >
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
                          className={`rounded-2xl border p-3 text-left transition ${
                            selected ? "border-primary bg-lime-soft/60" : "border-line bg-surface-2/50 hover:border-ink/25 hover:bg-surface-2"
                          }`}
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
                      <button
                        key={personality.id}
                        type="button"
                        title={personality.description}
                        onClick={() => patch({ personality: personality.id })}
                        aria-pressed={draft.personality === personality.id}
                        className={`chip ${draft.personality === personality.id ? "chip-selected" : ""}`}
                      >
                        {personality.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-[12px] text-muted">{PERSONALITIES.find((item) => item.id === draft.personality)?.description}</p>
                </div>
              </div>

              <div className="card p-5 sm:p-7">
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

                <div className="mt-6 grid gap-4 border-t border-line pt-6 sm:grid-cols-2">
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
                    <label htmlFor="customInstructions" className="label mb-0">Anything else Cadence should know? <span className="font-normal text-faint">(optional)</span></label>
                    <span className="text-[11px] text-faint">{draft.customInstructions.length}/600</span>
                  </div>
                  <textarea
                    id="customInstructions"
                    value={draft.customInstructions}
                    onChange={(event) => patch({ customInstructions: event.target.value })}
                    maxLength={600}
                    rows={3}
                    placeholder="e.g. Never use the word 'leverage'. I'm an operator, not a thought leader. Short sentences. No question hooks."
                    className="input mt-2 min-h-[96px] resize-y"
                  />
                </div>
              </div>
            </div>

            <aside className="lg:sticky lg:top-24 lg:self-start">
              <div className="card overflow-hidden">
                <div className="flex items-center justify-between border-b border-line bg-cream/50 px-5 py-3">
                  <span className="eyebrow">Live voice preview</span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-moss">
                    <span className="h-1.5 w-1.5 rounded-full bg-moss" /> Updates as you choose
                  </span>
                </div>
                <div className="p-5">
                  <div className="flex items-center gap-3">
                    <Avatar name={user?.name ?? "You"} size="md" />
                    <div>
                      <p className="text-[13.5px] font-semibold leading-tight text-ink">{user?.name ?? "You"}</p>
                      <p className="text-[12px] text-muted">{xAccount ? `@${xAccount.username}` : "your handle"}</p>
                    </div>
                  </div>
                  <div key={draft.tone} className="animate-fade-in mt-4">
                    <TweetText text={previewText} />
                  </div>
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">{draft.tone}</span>
                    <span className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">{draft.style}</span>
                    <span className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">{draft.personality}</span>
                    <span className="rounded-full bg-lime-soft px-2.5 py-1 text-[11px] font-medium text-ink/75">{intensity.label}</span>
                    <span className="rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">{countWords(previewText)} words</span>
                  </div>
                </div>
                <div className="border-t border-line bg-cream/35 px-5 py-3.5 text-[11.5px] leading-relaxed text-muted">
                  Writing for <span className="font-medium text-ink/80">{draft.audience.trim() || "your audience"}</span> in {draft.language}. This {countWords(previewText)}-word preview is illustrative — real posts follow your target of {lengthRange.min}–{lengthRange.max} characters.
                </div>
              </div>
            </aside>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="animate-fade-up grid gap-5 lg:grid-cols-[1.25fr_0.75fr]">
            <div className="space-y-5">
              <div className="card p-5 sm:p-7">
                <p className="label">Publishing mode</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    { id: "manual" as const, icon: CheckCircle2, title: "Approval required", tag: "Recommended to start", copy: "Cadence writes each post and waits for your approval. Edit, reject, or approve in one tap." },
                    { id: "auto" as const, icon: Play, title: "Full autopilot", tag: "Hands-off", copy: "Cadence writes and publishes on schedule by itself. Monitor everything and pause anytime." },
                  ].map((mode) => {
                    const Icon = mode.icon;
                    const selected = draft.publishingMode === mode.id;
                    const dark = mode.id === "auto";
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => patch({ publishingMode: mode.id })}
                        aria-pressed={selected}
                        className={`relative flex flex-col rounded-2xl border p-4 text-left transition ${
                          selected
                            ? dark
                              ? "border-primary bg-night text-mist shadow-card"
                              : "border-primary bg-lime-soft/60 shadow-selected"
                            : "border-line bg-surface-2/55 hover:border-ink/25 hover:bg-surface-2"
                        }`}
                      >
                        <div className="flex w-full items-start justify-between">
                          <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${selected && dark ? "bg-lime text-on-lime" : selected ? "bg-night text-lime" : "bg-cream text-ink/65"}`}>
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${selected ? (dark ? "bg-white/10 text-mist/70" : "bg-night/10 text-ink/65") : "bg-cream text-muted"}`}>
                            {mode.tag}
                          </span>
                        </div>
                        <span className="mt-3 text-[14px] font-semibold tracking-[-0.01em]">{mode.title}</span>
                        <span className={`mt-1 text-[12px] leading-relaxed ${selected && dark ? "text-mist/55" : "text-muted"}`}>{mode.copy}</span>
                      </button>
                    );
                  })}
                </div>
                {draft.publishingMode === "auto" && !xAccount ? (
                  <InfoNote tone="warn" className="mt-3">
                    Autopilot needs a connected X account. You'll connect it in the next step — or switch back to Approval required.
                  </InfoNote>
                ) : null}
              </div>

              <div className="card p-5 sm:p-7">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="label mb-0">Posting rhythm</p>
                    <p className="mt-1 text-[12px] text-muted">How often should Cadence create a post?</p>
                  </div>
                  <span className="rounded-full border border-line bg-cream/60 px-3 py-1 text-[11.5px] font-medium text-ink/75">{postsPerDay(draft.intervalMinutes)}</span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {CADENCE_OPTIONS.map((option) => {
                    const selected = draft.intervalMinutes === option.minutes;
                    return (
                      <button
                        key={option.minutes}
                        type="button"
                        onClick={() => {
                          patch({ intervalMinutes: option.minutes });
                          setCustomHours("");
                        }}
                        aria-pressed={selected}
                        className={`rounded-xl border px-3 py-2.5 text-[12.5px] font-medium transition ${
                          selected ? "border-primary bg-night text-mist" : "border-line bg-surface-2/55 text-ink/70 hover:border-ink/30 hover:text-ink"
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-line bg-cream/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-[13px] font-medium text-ink">Or set your own interval</p>
                    <p className="mt-0.5 text-[11.5px] text-muted">Between 1 and 48 hours. Half-hours are fine — 3.5 is the default.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={48}
                      step={0.5}
                      value={customHours}
                      onChange={(event) => applyCustomHours(event.target.value)}
                      placeholder="e.g. 2.5"
                      className="input !w-[96px] !py-2 text-center"
                      aria-label="Custom interval in hours"
                    />
                    <span className="text-[12.5px] text-muted">hours</span>
                  </div>
                </div>

                <div className="mt-5">
                  <label htmlFor="timezone" className="label">Your time zone</label>
                  <select id="timezone" value={draft.timezone} onChange={(event) => patch({ timezone: event.target.value })} className="input appearance-none">
                    {listTimezones().map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, " ")}</option>)}
                  </select>
                  <p className="mt-1.5 text-[11.5px] text-faint">Used for showing publish times and the next few slots. Cadence posts around the clock.</p>
                </div>
              </div>
            </div>

            <aside className="lg:sticky lg:top-24 lg:self-start">
              <div className="rounded-3xl bg-night p-6 text-mist shadow-card">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.17em] text-lime">Your rhythm</p>
                <p className="mt-2.5 font-display text-[36px] leading-none">{formatInterval(draft.intervalMinutes)}</p>
                <p className="mt-2 text-[12.5px] text-mist/50">{postsPerDay(draft.intervalMinutes)} · {draft.publishingMode === "auto" ? "Full autopilot" : "Approval required"}</p>

                <div className="mt-6 border-t border-white/10 pt-5">
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-mist/55">First slots if you finish now</p>
                  <div className="mt-3.5 space-y-2.5">
                    {nextSlots.map((slot, index) => (
                      <div key={slot} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-[10px] font-bold text-mist/65">{index + 1}</span>
                        <span className="text-[12.5px] text-mist/80">{formatDayAndTime(slot, timezone)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-5 flex items-start gap-2.5 rounded-2xl bg-white/[0.05] p-3.5 text-[11.5px] leading-relaxed text-mist/55">
                  <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lime" aria-hidden="true" />
                  The first post is scheduled one interval after you finish. Use “Generate now” on the dashboard whenever you want one sooner.
                </div>
              </div>
            </aside>
          </div>
        ) : null}

        {step === 4 ? (
          <div className="animate-fade-up grid gap-5 lg:grid-cols-[1.25fr_0.75fr]">
            <div className="card p-5 sm:p-7">
              {xNotice ? (
                <div
                  className={`mb-5 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[13px] leading-relaxed ${
                    xNotice.kind === "success" ? "border-moss/15 bg-moss-soft text-moss" : "border-danger/15 bg-danger-soft text-danger"
                  }`}
                  role="status"
                >
                  {xNotice.kind === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                  <span>{xNotice.text}</span>
                </div>
              ) : null}

              {xAccount ? (
                <div>
                  <div className="flex flex-col gap-4 rounded-2xl border border-line bg-cream/40 p-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3.5">
                      <Avatar account={xAccount} name={xAccount.name} size="lg" />
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-[15px] font-semibold text-ink">{xAccount.name}</p>
                          <span className="inline-flex items-center gap-1 rounded-full bg-moss-soft px-2 py-0.5 text-[10.5px] font-semibold text-moss">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Connected
                          </span>
                          {xAccount.isSimulated ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-info-soft px-2 py-0.5 text-[10.5px] font-semibold text-info">
                              <FlaskConical className="h-3 w-3" aria-hidden="true" /> Simulated
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-[13px] text-muted">@{xAccount.username}</p>
                        {xAccount.isSimulated ? (
                          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">This is a sandbox account. Posts are stored in Cadence only — nothing is sent to x.com.</p>
                        ) : null}
                        {xNeedsReconnect ? (
                          <p className="mt-1.5 text-[11.5px] font-medium text-danger">X asked you to reconnect before publishing. Reconnect below.</p>
                        ) : null}
                      </div>
                    </div>
                    {config?.xConfigured ? (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => connectMutation.mutate()} disabled={connectMutation.isPending}>
                        {connectMutation.isPending ? <Spinner /> : <Link2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        {xAccount.isSimulated ? "Connect real X" : "Reconnect"}
                      </button>
                    ) : null}
                  </div>

                  {draft.publishingMode === "manual" ? (
                    <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
                      In Approval required mode, Cadence will start drafting posts on your rhythm. Nothing goes out until you approve it.
                    </p>
                  ) : (
                    <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
                      Autopilot is ready. Cadence will write and publish your first post {formatInterval(draft.intervalMinutes).toLowerCase().replace("every ", "in ")} — you can pause anytime from the dashboard.
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  <div className="flex flex-col gap-4 sm:flex-row">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-night text-[20px] font-bold text-mist">𝕏</span>
                    <div>
                      <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">Connect your X account</h3>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                        You'll be sent to x.com to approve access, then brought right back here. Cadence never sees your X password, and your access tokens are encrypted at rest.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11.5px] text-muted">
                        <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-moss" strokeWidth={2.4} /> Read your profile</span>
                        <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-moss" strokeWidth={2.4} /> Publish posts</span>
                        <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-moss" strokeWidth={2.4} /> Refresh access while offline</span>
                      </div>
                    </div>
                  </div>

                  {config?.xConfigured ? (
                    <div className="mt-6 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setXNotice(null);
                          connectMutation.mutate();
                        }}
                        disabled={connectMutation.isPending}
                        className="btn btn-primary btn-md"
                      >
                        {connectMutation.isPending ? <Spinner /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
                        Connect X account
                      </button>
                      <span className="text-[11.5px] text-faint">Official X OAuth 2.0 · takes about 20 seconds</span>
                    </div>
                  ) : (
                    <div className="mt-6 space-y-3">
                      <InfoNote tone="warn">
                        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>X API credentials aren't configured on this server yet. A real X connection will work as soon as the operator adds <code className="rounded bg-ink/10 px-1 py-0.5 text-[11px]">X_CLIENT_ID</code> and <code className="rounded bg-ink/10 px-1 py-0.5 text-[11px]">X_CLIENT_SECRET</code>.</span>
                      </InfoNote>
                      {showSimulatedOption ? (
                        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-cream/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex items-start gap-2.5">
                            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                            <div>
                              <p className="text-[13px] font-medium text-ink">Want to try the full loop now?</p>
                              <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">Connect a clearly labelled simulated X account. Approving posts will “publish” them inside Cadence only.</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => simulateMutation.mutate()}
                            disabled={simulateMutation.isPending}
                            className="btn btn-secondary btn-sm shrink-0"
                          >
                            {simulateMutation.isPending ? <Spinner /> : <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />}
                            Use simulated X
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {draft.publishingMode === "auto" ? (
                    <InfoNote tone="warn" className="mt-4">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="flex flex-wrap items-center gap-2">
                        Full autopilot needs a connected X account.
                        <button type="button" onClick={switchToManual} disabled={busy} className="font-semibold underline underline-offset-2 hover:text-ink">
                          Switch to Approval required
                        </button>
                      </span>
                    </InfoNote>
                  ) : !xAccount ? (
                    <p className="mt-4 text-[12px] leading-relaxed text-muted">
                      No problem if you'd rather connect later — you can still generate and review drafts now, and connect X in Settings before approving one.
                    </p>
                  ) : null}
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-line pt-6">
                <button type="button" className="btn btn-ghost btn-md" onClick={() => { setError(null); setStep(3); navigate("/onboarding?step=3", { replace: true }); }}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-md ml-auto"
                  disabled={!canFinish || completeMutation.isPending}
                  onClick={() => {
                    setError(null);
                    completeMutation.mutate();
                  }}
                >
                  {completeMutation.isPending ? <Spinner /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
                  Finish setup
                </button>
              </div>
              {!canFinish ? (
                <p className="mt-2 text-right text-[11.5px] text-muted">
                  Connect X, or switch to Approval required, to finish.
                </p>
              ) : null}
            </div>

            <aside className="hidden flex-col justify-between rounded-3xl bg-night p-6 text-mist lg:flex">
              <div>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-lime text-on-lime">
                  <LockKeyhole className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <h3 className="mt-5 font-display text-[28px] leading-[1.05] tracking-[-0.01em]">Secure by default. Yours to pause.</h3>
                <p className="mt-3 text-[13px] leading-relaxed text-mist/65">
                  Access tokens are encrypted with AES-256-GCM and never leave the server. Disconnect X at any time from Settings — queued posts are cancelled and automation pauses immediately.
                </p>
              </div>
              <div className="mt-8 space-y-2.5">
                {[
                  { icon: ShieldCheck, label: "Official X OAuth 2.0 with PKCE" },
                  { icon: LockKeyhole, label: "Encrypted tokens, hashed sessions" },
                  { icon: Unplug, label: "One-click disconnect & pause" },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.label} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-[12px] text-mist/70">
                      <Icon className="h-4 w-4 shrink-0 text-lime" aria-hidden="true" /> {item.label}
                    </div>
                  );
                })}
              </div>
              <p className="mt-6 text-[11px] text-mist/55">Your setup summary: {nicheLabel} · {draft.tone} · {draft.style} · {formatIntervalLabel(draft.intervalMinutes)}</p>
            </aside>
          </div>
        ) : null}

        {step < 4 ? (
          <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
            {step > 1 ? (
              <button
                type="button"
                className="btn btn-ghost btn-md"
                onClick={() => {
                  setError(null);
                  const prev = Math.max(1, step - 1) as 1 | 2 | 3;
                  setStep(prev);
                  navigate(`/onboarding?step=${prev}`, { replace: true });
                }}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
              </button>
            ) : <span />}
            <button
              type="button"
              className="btn btn-primary btn-md"
              disabled={busy}
              onClick={step === 1 ? handleStep1Continue : step === 2 ? handleStep2Continue : handleStep3Continue}
            >
              {busy ? <Spinner /> : null}
              Continue
              {!busy ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : null}
            </button>
          </div>
        ) : null}

        <p className="mt-8 text-center text-[11.5px] text-faint">
          Already set up? <Link to="/app" className="link-underline text-muted">Skip to dashboard</Link> — we'll bring you back here if setup isn't finished.
        </p>
      </main>
    </div>
  );
}
