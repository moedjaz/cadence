import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Inbox,
  Link2,
  Pause,
  PauseCircle,
  Play,
  PlayCircle,
  Plus,
  Repeat2,
  Send,
  Settings2,
  Sparkles,
  TrendingUp,
  Unplug,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { resolveNicheLabel } from "@cadence/core/options";
import { ApiError, api, errorMessage } from "../lib/api";
import { AI_KEY_SETTINGS_PATH, freeGenerationsExhausted, refreshAiCredits } from "../lib/aiCredits";
import {
  countdownTo,
  formatCountdown,
  formatDayAndTime,
  formatIntervalLabel,
  formatLongDate,
  relativeTime,
  shorten,
} from "../lib/format";
import { useServerClock } from "../lib/hooks";
import type { DashboardData, Tweet } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { TweetCard, type TweetAction } from "../components/TweetCard";
import { EmptyState, ErrorNote, Pill, Spinner } from "../components/ui";

const ACTIVITY_ICONS: Record<string, { icon: typeof Sparkles; className: string }> = {
  tweet_published: { icon: CheckCircle2, className: "bg-moss-soft text-moss" },
  tweet_generated: { icon: Sparkles, className: "bg-flame-soft text-flame-ink" },
  tweet_queued: { icon: Clock3, className: "bg-info-soft text-info" },
  tweet_failed: { icon: AlertTriangle, className: "bg-danger-soft text-danger" },
  tweet_rejected: { icon: XCircle, className: "bg-slate-soft text-muted" },
  tweet_cancelled: { icon: XCircle, className: "bg-slate-soft text-muted" },
  tweet_edited: { icon: Settings2, className: "bg-slate-soft text-muted" },
  queue_full: { icon: Inbox, className: "bg-warn-soft text-warn" },
  automation_paused: { icon: PauseCircle, className: "bg-warn-soft text-warn" },
  automation_resumed: { icon: PlayCircle, className: "bg-moss-soft text-moss" },
  mode_changed: { icon: Repeat2, className: "bg-info-soft text-info" },
  settings_updated: { icon: Settings2, className: "bg-slate-soft text-muted" },
  x_connected: { icon: Link2, className: "bg-moss-soft text-moss" },
  x_disconnected: { icon: Unplug, className: "bg-warn-soft text-warn" },
  onboarding_completed: { icon: Sparkles, className: "bg-lime-soft text-ink" },
};

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function OverviewSkeleton() {
  return (
    <div className="animate-fade-in space-y-6" aria-label="Loading dashboard">
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="skeleton h-3 w-36 rounded-full" />
          <div className="skeleton mt-3 h-11 w-64 rounded-2xl" />
          <div className="skeleton mt-2.5 h-3.5 w-72 rounded-full" />
        </div>
        <div className="skeleton h-11 w-36 rounded-full" />
      </div>
      <div className="skeleton h-[236px] rounded-3xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-[128px] rounded-3xl" />)}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1.55fr_0.85fr]">
        <div className="space-y-3">
          <div className="skeleton h-5 w-44 rounded-full" />
          <div className="skeleton h-[170px] rounded-3xl" />
          <div className="skeleton h-[170px] rounded-3xl" />
        </div>
        <div className="skeleton h-[360px] rounded-3xl" />
      </div>
    </div>
  );
}

export function OverviewPage() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<{ id: string; action: TweetAction } | null>(null);

  const dashboardQuery = useQuery<DashboardData>({
    queryKey: ["dashboard"],
    queryFn: () => api<DashboardData>("/dashboard"),
    refetchInterval: (query) => ((query.state.data?.counts.queued ?? 0) > 0 ? 3500 : 15000),
    refetchOnWindowFocus: true,
  });
  const data = dashboardQuery.data;
  const clock = useServerClock(data?.serverTime);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["tweets"] }),
      queryClient.invalidateQueries({ queryKey: ["me"] }),
    ]);
  };

  const generateMutation = useMutation({
    mutationFn: () => api<{ tweet: Tweet }>("/tweets/generate", { method: "POST", body: {} }),
    onSuccess: async ({ tweet }) => {
      await invalidate();
      refresh();
      if (tweet.status === "queued") toast.success("Draft generated and queued to publish");
      else toast.success("A fresh draft is ready for your review");
      if (freeGenerationsExhausted(await refreshAiCredits(queryClient))) {
        toast.warning("That was your last free generation — add your own AI key and Cadence keeps writing without a pause.", {
          id: "ai-credits-empty",
          duration: 14000,
          action: { label: "Add your key", onClick: () => navigate(AI_KEY_SETTINGS_PATH) },
        });
      }
    },
    onError: (error) => {
      if (error instanceof ApiError && (error.code === "FREE_GENERATIONS_EXHAUSTED" || error.code === "AI_KEY_UNREADABLE")) {
        void refreshAiCredits(queryClient);
        toast.error(error.message, { id: "ai-credits-empty", duration: 12000, action: { label: "Add your key", onClick: () => navigate(AI_KEY_SETTINGS_PATH) } });
        return;
      }
      toast.error(errorMessage(error));
    },
  });

  const statusMutation = useMutation({
    mutationFn: (next: "active" | "paused") => api("/settings", { method: "PUT", body: { automationStatus: next } }),
    onSuccess: async (_data, next) => {
      await invalidate();
      refresh();
      toast.success(next === "active" ? "Automation resumed" : "Automation paused");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => api(`/tweets/${id}/approve`, { method: "POST", body: {} }),
    onSuccess: async () => {
      await invalidate();
      toast.success("Approved — publishing shortly");
    },
    onError: (error, id) => {
      if (error instanceof ApiError && error.code === "X_NOT_CONNECTED") {
        toast.error(error.message, { action: { label: "Open settings", onClick: () => { window.location.href = "/app/settings"; } } });
      } else {
        toast.error(errorMessage(error));
      }
      setBusy(null);
      void id;
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (id: string) => api(`/tweets/${id}/reject`, { method: "POST", body: {} }),
    onSuccess: async () => {
      await invalidate();
      toast.success("Draft rejected");
      setBusy(null);
    },
    onError: (error) => {
      toast.error(errorMessage(error));
      setBusy(null);
    },
  });

  if (dashboardQuery.isPending) return <OverviewSkeleton />;
  if (dashboardQuery.isError || !data) {
    return (
      <div className="card p-8">
        <ErrorNote>Couldn't load your dashboard. {errorMessage(dashboardQuery.error)}</ErrorNote>
        <button type="button" className="btn btn-primary btn-md mt-4" onClick={() => dashboardQuery.refetch()}>
          Try again
        </button>
      </div>
    );
  }

  const { settings, xAccount, config, counts, stats, worker, pendingPreview, recentActivity, chart } = data;
  const active = settings.automationStatus === "active";
  const auto = settings.publishingMode === "auto";
  const timezone = settings.timezone || "UTC";
  const nicheLabel = resolveNicheLabel(settings);
  const countdown = countdownTo(settings.nextRunAt, clock);
  const intervalMs = settings.intervalMinutes * 60_000;
  let progress = 0;
  if (settings.nextRunAt && settings.lastRunAt) {
    const start = new Date(settings.lastRunAt).getTime();
    const end = new Date(settings.nextRunAt).getTime();
    if (end > start) progress = Math.min(100, Math.max(0, ((clock - start) / (end - start)) * 100));
  }
  const upcoming: string[] = [];
  if (active && settings.nextRunAt) {
    const base = Math.max(new Date(settings.nextRunAt).getTime(), clock);
    for (let i = 0; i < 3; i += 1) upcoming.push(new Date(base + i * intervalMs).toISOString());
  }
  const chartMax = Math.max(1, ...chart.map((day) => Math.max(day.published, day.generated)));
  const totalChartPublished = chart.reduce((sum, day) => sum + day.published, 0);
  const totalChartGenerated = chart.reduce((sum, day) => sum + day.generated, 0);
  const firstName = user?.name?.split(" ")[0] ?? "there";
  const canApprove = Boolean(xAccount && (!xAccount.needsReconnect || xAccount.isSimulated));

  const handleApprove = (tweet: Tweet) => {
    setBusy({ id: tweet.id, action: "approve" });
    approveMutation.mutate(tweet.id);
  };
  const handleReject = (tweet: Tweet) => {
    setBusy({ id: tweet.id, action: "reject" });
    rejectMutation.mutate(tweet.id);
  };

  return (
    <div className="animate-fade-in space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">{formatLongDate(new Date(), timezone)}</p>
          <h1 className="mt-2 font-display text-[clamp(2.4rem,5vw,3.5rem)] leading-[0.98] tracking-[-0.02em] text-ink">
            {greeting()}, {firstName}.
          </h1>
          <p className="mt-2 text-[14px] text-muted">Here's what's happening with your X presence today.</p>
        </div>
        <button
          type="button"
          className="btn btn-flame btn-md shrink-0 self-start sm:self-auto"
          onClick={() => generateMutation.mutate()}
          disabled={generateMutation.isPending}
        >
          {generateMutation.isPending ? <Spinner /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
          {generateMutation.isPending ? "Writing…" : "Generate now"}
        </button>
      </div>

      {!xAccount ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-warn/20 bg-warn-soft px-4 py-3.5 text-[13px] text-warn sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            You can write and review drafts now, but publishing needs a connected X account.
          </span>
          <Link to="/app/settings" className="btn btn-primary btn-sm shrink-0 self-start sm:self-auto">Connect X</Link>
        </div>
      ) : xAccount.needsReconnect && !xAccount.isSimulated ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-danger/20 bg-danger-soft px-4 py-3.5 text-[13px] text-danger sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            X asked you to reconnect @{xAccount.username}. Publishing and autopilot are paused until you do.
          </span>
          <Link to="/app/settings" className="btn btn-primary btn-sm shrink-0 self-start sm:self-auto">Reconnect X</Link>
        </div>
      ) : null}

      {!worker.online ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-paper px-4 py-3 text-[12.5px] leading-relaxed text-muted">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-medium text-ink">The scheduling worker isn't responding.</span>{" "}
            {worker.lastSeenAt ? `Last checked in ${relativeTime(worker.lastSeenAt)}. ` : "It hasn't checked in yet. "}
            Automatic drafts and publishing may be delayed until it's back online.
          </span>
        </div>
      ) : null}

      {config.aiIsDemo && !user?.isDemo ? (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-line bg-paper px-4 py-3 text-[12.5px] leading-relaxed text-muted sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-flame-ink" aria-hidden="true" />
            <span>
              <span className="font-medium text-ink">Demo writer is active.</span> Drafts come from Cadence's built-in sample writer because no AI provider key is configured on this server.
            </span>
          </span>
          <Link to="/app/settings?ai=1" className="btn btn-lime btn-sm shrink-0 self-start sm:self-auto">
            Add AI key
          </Link>
        </div>
      ) : null}

      <section className="relative overflow-hidden rounded-[2rem] bg-night p-6 text-mist shadow-lift sm:p-8">
        <div className="pointer-events-none absolute inset-0 bg-dots-light opacity-30" />
        <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-flame/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-lime/10 blur-3xl" />
        <div className="relative grid gap-8 lg:grid-cols-[1.35fr_0.65fr] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${active ? "bg-lime text-on-lime" : "bg-white/10 text-mist/70"}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-on-lime animate-pulse-dot" : "bg-mist/50"}`} />
                {active ? "Automation active" : "Automation paused"}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-mist/65">
                {auto ? <Play className="h-3 w-3 text-lime" aria-hidden="true" /> : <CheckCircle2 className="h-3 w-3 text-lime" aria-hidden="true" />}
                {auto ? "Full autopilot" : "Approval required"}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-mist/65">
                {formatIntervalLabel(settings.intervalMinutes)}
              </span>
            </div>

            <h2 className="mt-4 font-display text-[clamp(2rem,4.2vw,3.1rem)] leading-[1.0] tracking-[-0.02em] text-mist">
              {active
                ? auto
                  ? "Autopilot is running."
                  : "Drafts are on their way."
                : "Automation is taking a breather."}
            </h2>
            <p className="mt-2.5 max-w-[520px] text-[13.5px] leading-relaxed text-mist/65">
              {active
                ? auto
                  ? `Cadence will write and publish your next ${nicheLabel} post automatically. Everything stays visible below.`
                  : `Cadence will write your next ${nicheLabel} post and hold it here for approval. Nothing publishes without you.`
                : "Nothing new will be generated until you resume. Your queue, schedule, and history are safe."}
            </p>

            {active && settings.nextRunAt ? (
              <div className="mt-6 max-w-[480px]">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[12px] text-mist/60">Next post</p>
                  <p className="text-[12px] text-mist/60">{formatDayAndTime(settings.nextRunAt, timezone, clock)}</p>
                </div>
                <p className="mt-1 font-display text-[34px] leading-none text-lime sm:text-[40px]">
                  {countdown.due ? "Any moment now" : `in ${formatCountdown(settings.nextRunAt, clock, true)}`}
                </p>
                <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-lime transition-[width] duration-1000" style={{ width: `${Math.min(100, countdown.due ? 100 : Math.max(progress, 2))}%` }} />
                </div>
                <p className="mt-2 text-[11px] text-mist/55">
                  {settings.lastRunAt ? `Last created ${relativeTime(settings.lastRunAt, clock)}` : "First post after setup"} · times shown in {timezone.replace(/_/g, " ")}
                </p>
              </div>
            ) : (
              <p className="mt-5 text-[12.5px] text-mist/60">
                {active
                  ? "The next slot will be scheduled shortly."
                  : `Resume whenever you're ready — your next post will be scheduled on your rhythm (${formatIntervalLabel(settings.intervalMinutes).toLowerCase()}).`}
              </p>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              {active ? (
                <button
                  type="button"
                  className="btn btn-md border border-white/15 bg-white/[0.07] text-mist hover:bg-white/[0.13]"
                  onClick={() => statusMutation.mutate("paused")}
                  disabled={statusMutation.isPending}
                >
                  {statusMutation.isPending ? <Spinner /> : <Pause className="h-4 w-4" aria-hidden="true" />}
                  Pause automation
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-lime btn-md"
                  onClick={() => statusMutation.mutate("active")}
                  disabled={statusMutation.isPending}
                >
                  {statusMutation.isPending ? <Spinner /> : <Play className="h-4 w-4" aria-hidden="true" />}
                  Resume automation
                </button>
              )}
              <Link to="/app/schedule" className="btn btn-md border border-white/15 bg-transparent text-mist/80 hover:bg-white/[0.07] hover:text-mist">
                <CalendarClock className="h-4 w-4" aria-hidden="true" /> Schedule &amp; mode
              </Link>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-5 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-mist/55">Up next</p>
              <CalendarClock className="h-4 w-4 text-mist/35" aria-hidden="true" />
            </div>
            {active && upcoming.length > 0 ? (
              <div className="mt-4 space-y-3">
                {upcoming.map((slot, index) => (
                  <div key={slot} className="flex items-center gap-3">
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${index === 0 ? "bg-lime text-on-lime" : "bg-white/10 text-mist/60"}`}>
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className={`truncate text-[12.5px] font-medium ${index === 0 ? "text-mist" : "text-mist/65"}`}>
                        {formatDayAndTime(slot, timezone, clock)}
                      </p>
                      <p className="text-[10.5px] text-mist/55">
                        {auto ? "Auto-publish" : "Draft for approval"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4">
                <p className="font-display text-[26px] leading-tight text-mist/85">The room is yours.</p>
                <p className="mt-1.5 text-[12px] leading-relaxed text-mist/60">
                  {active ? "Your next slot is being calculated." : "No new drafts or automatic posts while paused. You can still generate one on demand anytime."}
                </p>
              </div>
            )}
            <div className="mt-5 flex items-center gap-2 border-t border-white/10 pt-4 text-[11px] text-mist/55">
              <span className={`h-1.5 w-1.5 rounded-full ${worker.online ? "bg-lime" : "bg-flame"}`} />
              {worker.online ? "Worker online" : "Worker offline"} · {auto ? "Autopilot" : "Approval mode"}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link to="/app/content?view=published" className="card group p-5 transition hover:border-ink/20">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-muted">Published</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-moss-soft text-moss"><Send className="h-3.5 w-3.5" aria-hidden="true" /></span>
          </div>
          <p className="mt-3 text-[34px] font-semibold leading-none tracking-[-0.04em] text-ink">{stats.published}</p>
          <p className="mt-2 text-[11.5px] text-muted">All time · {stats.publishedLast7Days} in last 7 days</p>
        </Link>
        <Link to="/app/content?view=pending" className="card group p-5 transition hover:border-ink/20">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-muted">Awaiting you</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-warn-soft text-warn"><Inbox className="h-3.5 w-3.5" aria-hidden="true" /></span>
          </div>
          <p className="mt-3 text-[34px] font-semibold leading-none tracking-[-0.04em] text-ink">{stats.pending}</p>
          <p className="mt-2 text-[11.5px] text-muted">Drafts waiting for approval</p>
        </Link>
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-muted">In the queue</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-info-soft text-info"><Clock3 className="h-3.5 w-3.5" aria-hidden="true" /></span>
          </div>
          <p className="mt-3 text-[34px] font-semibold leading-none tracking-[-0.04em] text-ink">{stats.queued}</p>
          <p className="mt-2 text-[11.5px] text-muted">{stats.failed > 0 ? `${stats.failed} need${stats.failed === 1 ? "s" : ""} attention` : "Approved or auto-scheduled"}</p>
        </div>
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-muted">Created · 7 days</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-flame-soft text-flame-ink"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" /></span>
          </div>
          <p className="mt-3 text-[34px] font-semibold leading-none tracking-[-0.04em] text-ink">{stats.generatedLast7Days}</p>
          <p className="mt-2 text-[11.5px] text-muted">Drafts and autopilot posts</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.55fr_0.85fr]">
        <section>
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <div className="min-w-0">
              <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">Awaiting your approval</h2>
              <p className="mt-0.5 text-[12.5px] text-muted">A quick look at the newest drafts in your queue.</p>
            </div>
            <Link to="/app/content?view=pending" className="btn btn-secondary btn-sm shrink-0">
              Open queue{counts.pending > 0 ? ` (${counts.pending})` : ""} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {pendingPreview.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={Inbox}
                title="Nothing waiting for you"
                description={active ? "Cadence will drop a fresh draft here on your schedule. Want one sooner? Generate a post now." : "Automation is paused, so no new drafts are arriving. You can still generate one on demand."}
                action={
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => generateMutation.mutate()} disabled={generateMutation.isPending}>
                    {generateMutation.isPending ? <Spinner /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                    Generate a post
                  </button>
                }
              />
            </div>
          ) : (
            <div className="space-y-3">
              {pendingPreview.map((tweet) => (
                <TweetCard
                  key={tweet.id}
                  tweet={tweet}
                  account={xAccount}
                  displayName={user?.name ?? "You"}
                  paused={!active}
                  compact
                  busyAction={busy?.id === tweet.id ? busy.action : null}
                  onApprove={handleApprove}
                  onReject={handleReject}
                  onEdit={() => { window.location.href = `/app/content?view=pending&edit=${tweet.id}`; }}
                />
              ))}
              {!canApprove ? (
                <p className="px-1 text-[12px] text-muted">
                  <Link to="/app/settings" className="link-underline font-medium text-ink">Connect X in Settings</Link> to approve and publish drafts.
                </p>
              ) : null}
              {counts.pending > pendingPreview.length ? (
                <Link to="/app/content?view=pending" className="inline-flex items-center gap-1.5 px-1 text-[12.5px] font-medium text-ink/70 transition hover:text-ink">
                  + {counts.pending - pendingPreview.length} more in the queue <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          )}

          <div className="card mt-6 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">Posting activity</h2>
                <p className="mt-0.5 text-[12px] text-muted">Last 14 days · {totalChartPublished} published · {totalChartGenerated} created</p>
              </div>
              <div className="flex items-center gap-4 text-[11.5px] font-medium text-muted">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-flame" /> Published</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-ink/20" /> Created</span>
              </div>
            </div>
            <div className="mt-6 flex h-[150px] items-end gap-[5px] sm:gap-2.5">
              {chart.map((day, index) => (
                <div key={day.date} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2" title={`${day.date}: ${day.published} published, ${day.generated} created`}>
                  <div className="flex h-full w-full items-end justify-center gap-[3px]">
                    <div
                      className="w-[42%] max-w-[16px] rounded-t-[5px] bg-flame transition-all duration-300 group-hover:opacity-80"
                      style={{ height: `${day.published > 0 ? Math.max(8, (day.published / chartMax) * 100) : 2}%` }}
                    />
                    <div
                      className="w-[42%] max-w-[16px] rounded-t-[5px] bg-ink/15 transition-all duration-300 group-hover:bg-ink/25"
                      style={{ height: `${day.generated > 0 ? Math.max(8, (day.generated / chartMax) * 100) : 2}%` }}
                    />
                  </div>
                  <span className={`text-[10px] ${index === chart.length - 1 ? "font-semibold text-ink" : "text-faint"} ${index % 2 === 1 && index !== chart.length - 1 ? "hidden sm:inline" : ""}`}>
                    {day.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <aside className="space-y-6">
          <div className="card p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">Recent activity</h2>
              <Activity className="h-4 w-4 text-faint" aria-hidden="true" />
            </div>
            {recentActivity.length === 0 ? (
              <p className="mt-4 text-[13px] leading-relaxed text-muted">Nothing here yet. Generate a post or approve a draft and you'll see the story of your workspace unfold here.</p>
            ) : (
              <ol className="mt-5 space-y-4">
                {recentActivity.map((item, index) => {
                  const meta = ACTIVITY_ICONS[item.type] ?? { icon: Activity, className: "bg-slate-soft text-muted" };
                  const Icon = meta.icon;
                  return (
                    <li key={item.id} className="relative flex gap-3">
                      {index < recentActivity.length - 1 ? <span className="absolute left-[13px] top-7 h-[calc(100%-8px)] w-px bg-line" aria-hidden="true" /> : null}
                      <span className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${meta.className}`}>
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 pt-0.5">
                        <p className="text-[12.5px] leading-snug text-ink/80">{shorten(item.message, 110)}</p>
                        <p className="mt-1 text-[11px] text-faint">{relativeTime(item.createdAt, clock)}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          <div className="rounded-3xl border border-line bg-paper p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <p className="eyebrow">Your setup</p>
              <Link to="/app/settings" className="text-[11.5px] font-medium text-muted underline-offset-2 hover:text-ink hover:underline">Edit</Link>
            </div>
            <dl className="mt-4 space-y-3 text-[12.5px]">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted">Niche</dt>
                <dd className="text-right font-medium text-ink">{nicheLabel}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted">Voice</dt>
                <dd className="text-right font-medium text-ink">{settings.tone} · {settings.style}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted">Rhythm</dt>
                <dd className="text-right font-medium text-ink">{formatIntervalLabel(settings.intervalMinutes)}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted">X account</dt>
                <dd className="text-right font-medium text-ink">
                  {xAccount ? (
                    <span className="inline-flex items-center gap-1.5">
                      @{xAccount.username}
                      {xAccount.isSimulated ? <Pill tone="info" className="!px-1.5 !py-0.5 !text-[9.5px]">Demo</Pill> : null}
                    </span>
                  ) : (
                    <Link to="/app/settings" className="text-warn underline underline-offset-2">Not connected</Link>
                  )}
                </dd>
              </div>
            </dl>
            <Link to="/app/schedule" className="btn btn-secondary btn-sm mt-5 w-full">
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> Tune schedule &amp; mode
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
