import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CheckCircle2,
  Clock3,
  Globe2,
  Info,
  Pause,
  Play,
  Power,
  ShieldAlert,
  Timer,
} from "lucide-react";
import { toast } from "sonner";
import {
  CADENCE_PRESETS,
  DEFAULT_INTERVAL_MINUTES,
  MAX_INTERVAL_MINUTES,
  MIN_INTERVAL_MINUTES,
  formatInterval,
  intensityInfo,
  resolveNicheLabel,
} from "@cadence/core/options";
import { ApiError, api, errorMessage } from "../lib/api";
import {
  formatCountdown,
  formatDayAndTime,
  formatDateTime,
  formatIntervalLabel,
  formatLongDate,
  listTimezones,
  postsPerDay,
  relativeTime,
} from "../lib/format";
import { useServerClock } from "../lib/hooks";
import type { DashboardData, MeResponse, Settings, XAccount } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { ErrorNote, InfoNote, Spinner, Toggle } from "../components/ui";

const CADENCE_OPTIONS = [{ minutes: DEFAULT_INTERVAL_MINUTES, label: "Every 3.5 hours", hint: "Default" }, ...CADENCE_PRESETS.map((preset) => ({ ...preset, hint: "" }))];

export function SchedulePage() {
  const { settings: authSettings, xAccount: authAccount, refresh } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const dashboardQuery = useQuery<DashboardData>({
    queryKey: ["dashboard"],
    queryFn: () => api<DashboardData>("/dashboard"),
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
  const settings = dashboardQuery.data?.settings ?? authSettings;
  const xAccount = dashboardQuery.data?.xAccount ?? authAccount;
  const worker = dashboardQuery.data?.worker;
  const clock = useServerClock(dashboardQuery.data?.serverTime);

  const [error, setError] = useState<string | null>(null);
  const [customHours, setCustomHours] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);

  useEffect(() => {
    if (dashboardQuery.data) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboardQuery.data?.settings.updatedAt]);

  const updateMutation = useMutation({
    mutationFn: (body: Partial<Settings>) =>
      api<{ settings: Settings; xAccount: XAccount | null }>("/settings", { method: "PUT", body }),
    onSuccess: (data) => {
      queryClient.setQueryData<DashboardData | undefined>(["dashboard"], (old) =>
        old ? { ...old, settings: data.settings, xAccount: data.xAccount } : old,
      );
      queryClient.setQueryData<MeResponse | null>(["me"], (old) =>
        old ? { ...old, settings: data.settings, xAccount: data.xAccount, onboardingCompleted: data.settings.onboardingCompleted } : old,
      );
      queryClient.invalidateQueries({ queryKey: ["tweets"] });
    },
  });

  if (!settings) {
    return (
      <div className="mx-auto max-w-[1080px] animate-fade-in space-y-5">
        <div className="skeleton h-28 rounded-3xl" />
        <div className="grid gap-5 lg:grid-cols-[1.5fr_0.7fr]">
          <div className="space-y-5">
            <div className="skeleton h-64 rounded-3xl" />
            <div className="skeleton h-64 rounded-3xl" />
          </div>
          <div className="skeleton h-96 rounded-3xl" />
        </div>
      </div>
    );
  }

  const active = settings.automationStatus === "active";
  const auto = settings.publishingMode === "auto";
  const timezone = settings.timezone || "UTC";
  const nicheLabel = resolveNicheLabel(settings);
  const pending = updateMutation.isPending;
  const intervalMs = settings.intervalMinutes * 60_000;
  const slots: string[] = [];
  if (active && settings.nextRunAt) {
    const base = Math.max(new Date(settings.nextRunAt).getTime(), clock);
    for (let i = 0; i < 4; i += 1) slots.push(new Date(base + i * intervalMs).toISOString());
  }
  const autoBlocked = !xAccount || (xAccount.needsReconnect && !xAccount.isSimulated);
  const currentPreset = CADENCE_OPTIONS.find((option) => option.minutes === settings.intervalMinutes);

  const applySettings = async (
    body: Partial<Settings>,
    successMessage: string | ((next: Settings) => string),
    after?: (next: Settings) => void,
  ) => {
    setError(null);
    try {
      const result = await updateMutation.mutateAsync(body);
      toast.success(typeof successMessage === "function" ? successMessage(result.settings) : successMessage);
      after?.(result.settings);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        toast.error(errorMessage(err));
      } else if (err instanceof ApiError && (err.code === "X_NOT_CONNECTED" || err.code === "X_RECONNECT_REQUIRED")) {
        toast.error(err.message, { action: { label: "Open settings", onClick: () => navigate("/app/settings") } });
        setError(err.message);
      } else {
        toast.error(errorMessage(err));
        setError(errorMessage(err));
      }
      return false;
    }
  };

  const handleToggle = (next: boolean) => {
    void applySettings(
      { automationStatus: next ? "active" : "paused" },
      (updated) =>
        next && updated.nextRunAt
          ? `Automation resumed — next post in ${formatCountdown(updated.nextRunAt, clock, true)}`
          : next
            ? "Automation resumed — your next post is scheduled on your rhythm"
            : "Automation paused",
    );
  };

  const handleMode = (mode: "manual" | "auto") => {
    if (mode === settings.publishingMode) return;
    if (mode === "auto" && autoBlocked) {
      toast.error("Connect your X account before enabling Autopilot.", {
        action: { label: "Open settings", onClick: () => navigate("/app/settings") },
      });
      return;
    }
    void applySettings(
      { publishingMode: mode },
      mode === "auto"
        ? active
          ? "Autopilot enabled — Cadence will publish on your schedule"
          : "Autopilot selected. Resume automation when you're ready."
        : "Switched to Approval required — autopilot drafts moved to your approval queue",
    );
  };

  const applyPreset = (minutes: number) => {
    if (minutes === settings.intervalMinutes) return;
    setCustomError(null);
    void applySettings({ intervalMinutes: minutes }, `Posting rhythm updated to ${formatIntervalLabel(minutes).toLowerCase()}`);
  };

  const applyCustom = () => {
    const hours = Number(customHours);
    if (customHours.trim() === "" || Number.isNaN(hours)) {
      setCustomError("Enter a number of hours between 1 and 48.");
      return;
    }
    if (hours < MIN_INTERVAL_MINUTES / 60 || hours > MAX_INTERVAL_MINUTES / 60) {
      setCustomError("Choose between 1 and 48 hours.");
      return;
    }
    const minutes = Math.round(hours * 60);
    if (minutes === settings.intervalMinutes) {
      setCustomError(null);
      setCustomHours("");
      return;
    }
    setCustomError(null);
    void applySettings({ intervalMinutes: minutes }, `Posting rhythm updated to ${formatIntervalLabel(minutes).toLowerCase()}`, () => setCustomHours(""));
  };

  return (
    <div className="mx-auto max-w-[1080px] animate-fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Schedule</p>
          <h1 className="mt-2 font-display text-[clamp(2.4rem,5vw,3.5rem)] leading-[0.98] tracking-[-0.02em] text-ink">Set your rhythm.</h1>
          <p className="mt-2 max-w-[540px] text-[14px] leading-relaxed text-muted">Choose how often Cadence writes, whether posts wait for your approval, and when automation runs.</p>
        </div>
      </div>

      {error ? <ErrorNote className="mt-5">{error}</ErrorNote> : null}

      <div className="mt-7 grid gap-5 lg:grid-cols-[1.5fr_0.7fr]">
        <div className="space-y-5">
          <section className="card p-5 sm:p-7">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3.5">
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${active ? "bg-lime text-on-lime" : "bg-cream text-muted"}`}>
                  <Power className="h-5 w-5" aria-hidden="true" strokeWidth={1.9} />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">Automation</h2>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${active ? "bg-moss-soft text-moss" : "bg-slate-soft text-muted"}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-moss animate-pulse-dot" : "bg-muted/50"}`} />
                      {active ? "Running" : "Paused"}
                    </span>
                  </div>
                  <p className="mt-1.5 max-w-[420px] text-[13px] leading-relaxed text-muted">
                    {active
                      ? auto
                        ? "Cadence writes and publishes on your rhythm. Pause whenever you want the room to yourself."
                        : "Cadence writes on your rhythm and holds each post for your approval."
                      : "Nothing new is generated while paused. Your queue, schedule, and history stay safe."}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 self-start sm:flex-col sm:items-end sm:gap-1.5">
                <Toggle checked={active} onChange={handleToggle} disabled={pending} label="Automation active" />
                <span className="text-[11.5px] font-medium text-muted">{active ? "On" : "Off"}</span>
              </div>
            </div>

            <div className="mt-6 grid gap-3 border-t border-line pt-5 sm:grid-cols-3">
              <div className="rounded-2xl bg-cream/50 px-4 py-3">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-faint">Next post</p>
                <p className="mt-1.5 text-[13px] font-medium text-ink">
                  {active
                    ? settings.nextRunAt
                      ? formatDayAndTime(settings.nextRunAt, timezone, clock)
                      : "Scheduling shortly"
                    : "Paused"}
                </p>
                {active && settings.nextRunAt ? (
                  <p className="mt-0.5 text-[11px] text-muted">in {formatCountdown(settings.nextRunAt, clock, true)} · {timezone.replace(/_/g, " ")}</p>
                ) : null}
              </div>
              <div className="rounded-2xl bg-cream/50 px-4 py-3">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-faint">Current rhythm</p>
                <p className="mt-1.5 text-[13px] font-medium text-ink">{formatIntervalLabel(settings.intervalMinutes)}</p>
                <p className="mt-0.5 text-[11px] text-muted">{postsPerDay(settings.intervalMinutes)}</p>
              </div>
              <div className="rounded-2xl bg-cream/50 px-4 py-3">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-faint">Last created</p>
                <p className="mt-1.5 text-[13px] font-medium text-ink">{settings.lastRunAt ? relativeTime(settings.lastRunAt, clock) : "Not yet"}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                  <span className={`h-1.5 w-1.5 rounded-full ${worker?.online === false ? "bg-danger" : "bg-moss"}`} />
                  {worker ? (worker.online ? "Worker online" : "Worker offline") : "Worker status unknown"}
                </p>
              </div>
            </div>
          </section>

          <section className="card p-5 sm:p-7">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">Publishing mode</h2>
                <p className="mt-1 text-[13px] text-muted">Who presses the publish button?</p>
              </div>
              {xAccount?.isSimulated ? (
                <span className="rounded-full bg-info-soft px-2.5 py-1 text-[11px] font-medium text-info">Publishing to simulated X</span>
              ) : null}
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleMode("manual")}
                disabled={pending}
                aria-pressed={!auto}
                className={`relative flex flex-col rounded-2xl border p-4 text-left transition disabled:opacity-60 ${
                  !auto ? "border-primary bg-lime-soft/60 shadow-selected" : "border-line bg-surface-2/55 hover:border-ink/25 hover:bg-surface-2"
                }`}
              >
                <div className="flex w-full items-start justify-between">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${!auto ? "bg-night text-lime" : "bg-cream text-ink/65"}`}>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  </span>
                  {!auto ? <span className="rounded-full bg-primary px-2.5 py-1 text-[10px] font-semibold text-primary-fg">Active</span> : null}
                </div>
                <p className="mt-3 text-[14px] font-semibold tracking-[-0.01em] text-ink">Approval required</p>
                <p className="mt-1 text-[12px] leading-relaxed text-muted">Cadence writes to your queue; nothing publishes until you approve it. You can edit drafts first.</p>
              </button>

              <button
                type="button"
                onClick={() => handleMode("auto")}
                disabled={pending}
                aria-pressed={auto}
                className={`relative flex flex-col rounded-2xl border p-4 text-left transition disabled:opacity-60 ${
                  auto ? "border-primary bg-night text-mist shadow-card" : "border-line bg-surface-2/55 hover:border-ink/25 hover:bg-surface-2"
                } ${autoBlocked && !auto ? "opacity-70" : ""}`}
              >
                <div className="flex w-full items-start justify-between">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${auto ? "bg-lime text-on-lime" : "bg-cream text-ink/65"}`}>
                    <Play className="h-4 w-4" aria-hidden="true" />
                  </span>
                  {auto ? <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-mist/75">Active</span> : null}
                </div>
                <p className={`mt-3 text-[14px] font-semibold tracking-[-0.01em] ${auto ? "text-mist" : "text-ink"}`}>Full autopilot</p>
                <p className={`mt-1 text-[12px] leading-relaxed ${auto ? "text-mist/65" : "text-muted"}`}>Cadence writes and publishes on your rhythm by itself. Monitor everything and pause anytime.</p>
              </button>
            </div>

            {autoBlocked ? (
              <InfoNote tone="warn" className="mt-4">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {xAccount?.needsReconnect && !xAccount.isSimulated
                    ? "Reconnect your X account to use Autopilot."
                    : "Connect your X account to use Autopilot."}{" "}
                  <Link to="/app/settings" className="font-semibold underline underline-offset-2">Go to Settings</Link>
                </span>
              </InfoNote>
            ) : auto && !active ? (
              <InfoNote className="mt-4">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Autopilot is selected, but automation is paused. Turn automation on above when you're ready for posts to publish automatically.</span>
              </InfoNote>
            ) : auto ? (
              <InfoNote className="mt-4">
                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Autopilot will publish each new post as soon as it's generated, so it's live for everyone the moment it goes out. Switch back to Approval required whenever you want a safety net.</span>
              </InfoNote>
            ) : (
              <InfoNote className="mt-4">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Nothing goes live without your approval. Approved posts publish within seconds, even while automation is paused.</span>
              </InfoNote>
            )}
          </section>

          <section className="card p-5 sm:p-7">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">Posting rhythm</h2>
                <p className="mt-1 text-[13px] text-muted">How much time between posts? The default is every 3.5 hours.</p>
              </div>
              <span className="rounded-full border border-line bg-cream/60 px-3 py-1 text-[11.5px] font-medium text-ink/75">{postsPerDay(settings.intervalMinutes)}</span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {CADENCE_OPTIONS.map((option) => {
                const selected = settings.intervalMinutes === option.minutes;
                return (
                  <button
                    key={option.minutes}
                    type="button"
                    onClick={() => applyPreset(option.minutes)}
                    disabled={pending}
                    aria-pressed={selected}
                    className={`relative rounded-xl border px-3 py-3 text-[12.5px] font-medium transition disabled:opacity-60 ${
                      selected ? "border-primary bg-night text-mist" : "border-line bg-surface-2/55 text-ink/70 hover:border-ink/30 hover:text-ink"
                    }`}
                  >
                    {option.label}
                    {option.hint ? (
                      <span className={`mt-0.5 block text-[10px] font-normal ${selected ? "text-lime" : "text-faint"}`}>{option.hint}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-line bg-cream/40 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[13px] font-medium text-ink">Custom interval</p>
                <p className="mt-0.5 text-[11.5px] text-muted">Between 1 and 48 hours. Half-hours are fine — try 2.5 or 5.</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={48}
                  step={0.5}
                  value={customHours}
                  onChange={(event) => { setCustomHours(event.target.value); setCustomError(null); }}
                  onKeyDown={(event) => { if (event.key === "Enter") applyCustom(); }}
                  placeholder="e.g. 2.5"
                  className="input !w-[96px] !py-2 text-center"
                  aria-label="Custom interval in hours"
                  disabled={pending}
                />
                <span className="text-[12.5px] text-muted">hrs</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={applyCustom} disabled={pending || !customHours.trim()}>
                  {pending ? <Spinner /> : null}
                  Apply
                </button>
              </div>
            </div>
            {customError ? <p className="mt-2 text-[12px] font-medium text-danger" role="alert">{customError}</p> : null}
            <p className="mt-3 text-[11.5px] leading-relaxed text-faint">
              Changing your rhythm recalculates the next slot from your last post. Cadence stays within X's posting limits and your own patience.
            </p>
          </section>

          <section className="card p-5 sm:p-7">
            <div className="flex items-start gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-cream text-ink/70">
                <Globe2 className="h-5 w-5" aria-hidden="true" strokeWidth={1.8} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">Time zone</h2>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">Cadence posts around the clock, so this only changes how times are displayed to you.</p>
                <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
                  <select
                    value={timezone}
                    onChange={(event) => void applySettings({ timezone: event.target.value }, `Time zone updated to ${event.target.value.replace(/_/g, " ")}`)}
                    disabled={pending}
                    className="input appearance-none"
                    aria-label="Time zone"
                  >
                    {listTimezones().map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, " ")}</option>)}
                  </select>
                  <div className="rounded-xl border border-line bg-cream/50 px-3.5 py-2.5 text-[12px] text-muted">
                    Now: <span className="font-medium text-ink">{formatDateTime(new Date(clock).toISOString(), timezone, { weekday: "short" })}</span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-8 lg:self-start">
          <div className="overflow-hidden rounded-3xl bg-night text-mist shadow-card">
            <div className="relative p-6">
              <div className="pointer-events-none absolute inset-0 bg-dots-light opacity-25" />
              <div className="relative">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.17em] text-lime">Up next</p>
                <p className="mt-2.5 font-display text-[32px] leading-none">{formatInterval(settings.intervalMinutes)}</p>
                <p className="mt-2 text-[12px] text-mist/65">
                  {formatIntervalLabel(settings.intervalMinutes)} · {auto ? "Autopilot" : "Approval required"}
                </p>

                {active && slots.length > 0 ? (
                  <div className="mt-6 space-y-2.5">
                    {slots.map((slot, index) => (
                      <div key={slot} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5">
                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${index === 0 ? "bg-lime text-on-lime" : "bg-white/10 text-mist/65"}`}>
                          {index + 1}
                        </span>
                        <div className="min-w-0">
                          <p className={`truncate text-[12.5px] ${index === 0 ? "font-medium text-mist" : "text-mist/70"}`}>{formatDayAndTime(slot, timezone, clock)}</p>
                          <p className="text-[10px] text-mist/55">{auto ? "Writes & publishes" : "Writes a draft for approval"}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                    <p className="flex items-center gap-2 text-[12.5px] font-medium text-mist/80">
                      <Pause className="h-3.5 w-3.5 text-lime" aria-hidden="true" /> Automation is paused
                    </p>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-mist/60">Turn automation on to see your next slots. You can still generate posts on demand from the dashboard.</p>
                  </div>
                )}

                <div className="mt-5 flex items-center gap-2 border-t border-white/10 pt-4 text-[11px] text-mist/55">
                  <Timer className="h-3.5 w-3.5 text-lime" aria-hidden="true" />
                  {formatLongDate(new Date(clock), timezone)} · times in {timezone.replace(/_/g, " ")}
                </div>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <p className="eyebrow">Current setup</p>
            <dl className="mt-4 space-y-3 text-[12.5px]">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted">Niche</dt>
                <dd className="text-right font-medium text-ink">{nicheLabel}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted">Voice</dt>
                <dd className="text-right font-medium text-ink">{settings.tone} · {settings.personality}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted">Intensity</dt>
                <dd className="text-right font-medium text-ink">{intensityInfo(settings.intensity).label}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted">X account</dt>
                <dd className="text-right font-medium text-ink">{xAccount ? `@${xAccount.username}` : <Link to="/app/settings" className="text-warn underline underline-offset-2">Not connected</Link>}</dd>
              </div>
            </dl>
            <Link to="/app/settings" className="btn btn-secondary btn-sm mt-4 w-full">
              Edit niche &amp; voice
            </Link>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-paper/70 px-4 py-3.5 text-[11.5px] leading-relaxed text-muted">
            <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-ink/60" aria-hidden="true" />
            <span>Schedules are stored in the database and handled by a background worker, so they keep running even when your browser is closed.</span>
          </div>
        </aside>
      </div>
    </div>
  );
}
