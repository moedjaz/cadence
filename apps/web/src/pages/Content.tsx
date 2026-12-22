import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock3,
  Inbox,
  PenLine,
  Send,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { countWords } from "@cadence/core/options";
import { ApiError, api, errorMessage } from "../lib/api";
import { AI_KEY_SETTINGS_PATH, freeGenerationsExhausted, refreshAiCredits } from "../lib/aiCredits";
import { relativeTime } from "../lib/format";
import { estimateTweetLength } from "../lib/tweetLength";
import type { Counts, DashboardData, Tweet, TweetListResponse, TweetView } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { TweetCard, type TweetAction } from "../components/TweetCard";
import { TweetText } from "../components/TweetText";
import { EmptyState, ErrorNote, InfoNote, Modal, Spinner } from "../components/ui";

const TABS: Array<{ id: TweetView; label: string; countKey: keyof Counts }> = [
  { id: "pending", label: "Pending approval", countKey: "pending" },
  { id: "queue", label: "Queue", countKey: "queued" },
  { id: "published", label: "Published", countKey: "published" },
  { id: "failed", label: "Needs attention", countKey: "failed" },
  { id: "archived", label: "Archived", countKey: "archived" },
];

const VIEW_IDS = TABS.map((tab) => tab.id) as string[];

function ContentSkeleton() {
  return (
    <div className="animate-fade-in space-y-4" aria-label="Loading content">
      {[0, 1, 2].map((index) => (
        <div key={index} className="rounded-3xl border border-line bg-paper p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <div className="skeleton h-10 w-10 rounded-full" />
            <div className="flex-1">
              <div className="skeleton h-3 w-32 rounded-full" />
              <div className="skeleton mt-2 h-2.5 w-24 rounded-full" />
            </div>
            <div className="skeleton h-6 w-28 rounded-full" />
          </div>
          <div className="mt-5 space-y-2 sm:pl-[52px]">
            <div className="skeleton h-3.5 w-full rounded-full" />
            <div className="skeleton h-3.5 w-4/5 rounded-full" />
          </div>
          <div className="mt-5 flex gap-2 border-t border-line pt-4 sm:pl-[52px]">
            <div className="skeleton h-9 w-36 rounded-full" />
            <div className="skeleton h-9 w-20 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ContentPage() {
  const { user, settings: authSettings, xAccount: authAccount, refresh } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawView = searchParams.get("view");
  const view: TweetView = rawView && VIEW_IDS.includes(rawView) ? (rawView as TweetView) : "pending";
  const editParam = searchParams.get("edit");

  const [busy, setBusy] = useState<{ id: string; action: TweetAction } | null>(null);
  const [editTweet, setEditTweet] = useState<Tweet | null>(null);
  const [editText, setEditText] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeText, setComposeText] = useState("");
  const [composeError, setComposeError] = useState<string | null>(null);
  const [uncertainTweet, setUncertainTweet] = useState<Tweet | null>(null);

  const listQuery = useInfiniteQuery<TweetListResponse>({
    queryKey: ["tweets", view],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ view, limit: "20" });
      const cursor = pageParam as string | null;
      if (cursor) params.set("cursor", cursor);
      return api<TweetListResponse>(`/tweets?${params.toString()}`);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    refetchInterval: (query) => {
      const items = query.state.data?.pages.flatMap((page) => page.items) ?? [];
      return items.some((tweet) => tweet.status === "queued" || tweet.status === "publishing") ? 3000 : 15000;
    },
    refetchOnWindowFocus: true,
  });

  const dashboardQuery = useQuery<DashboardData>({
    queryKey: ["dashboard"],
    queryFn: () => api<DashboardData>("/dashboard"),
    staleTime: 15_000,
  });

  const items = useMemo(() => listQuery.data?.pages.flatMap((page) => page.items) ?? [], [listQuery.data]);
  const counts: Counts | undefined = listQuery.data?.pages[0]?.counts ?? dashboardQuery.data?.counts;
  const settings = dashboardQuery.data?.settings ?? authSettings;
  const xAccount = dashboardQuery.data?.xAccount ?? authAccount;
  const paused = settings?.automationStatus !== "active";

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["tweets"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
    refresh();
  };

  const setView = (next: TweetView) => {
    const params = new URLSearchParams();
    params.set("view", next);
    setSearchParams(params, { replace: true });
  };

  useEffect(() => {
    if (!editParam || editTweet) return;
    const found = items.find((tweet) => tweet.id === editParam && (tweet.status === "pending" || tweet.status === "failed"));
    if (found) {
      setEditTweet(found);
      setEditText(found.content);
      setEditError(null);
      const params = new URLSearchParams(searchParams);
      params.delete("edit");
      setSearchParams(params, { replace: true });
    }
  }, [editParam, editTweet, items, searchParams, setSearchParams]);

  const generateMutation = useMutation({
    mutationFn: () => api<{ tweet: Tweet }>("/tweets/generate", { method: "POST", body: {} }),
    onSuccess: async ({ tweet }) => {
      await invalidate();
      toast.success(tweet.status === "queued" ? "Draft generated and queued to publish" : "A fresh draft is ready for your review");
      setView(tweet.status === "queued" ? "queue" : "pending");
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

  const approveMutation = useMutation({
    mutationFn: (id: string) => api(`/tweets/${id}/approve`, { method: "POST", body: {} }),
    onSuccess: async () => {
      setBusy(null);
      await invalidate();
      toast.success("Approved — publishing shortly");
    },
    onError: (error) => {
      setBusy(null);
      if (error instanceof ApiError && (error.code === "X_NOT_CONNECTED" || error.code === "X_RECONNECT_REQUIRED")) {
        toast.error(error.message, { action: { label: "Open settings", onClick: () => navigate("/app/settings") } });
      } else {
        toast.error(errorMessage(error));
      }
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (id: string) => api(`/tweets/${id}/reject`, { method: "POST", body: {} }),
    onSuccess: async () => {
      setBusy(null);
      await invalidate();
      toast.success("Draft rejected");
    },
    onError: (error) => {
      setBusy(null);
      toast.error(errorMessage(error));
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => api(`/tweets/${id}/cancel`, { method: "POST", body: {} }),
    onSuccess: async () => {
      setBusy(null);
      await invalidate();
      toast.success("Queued post cancelled");
    },
    onError: (error) => {
      setBusy(null);
      toast.error(errorMessage(error));
    },
  });

  const retryMutation = useMutation({
    mutationFn: ({ id, confirmUncertain }: { id: string; confirmUncertain: boolean }) =>
      api(`/tweets/${id}/retry`, { method: "POST", body: { confirmUncertain } }),
    onSuccess: async () => {
      setBusy(null);
      setUncertainTweet(null);
      await invalidate();
      toast.success("Retry queued — publishing shortly");
    },
    onError: (error) => {
      setBusy(null);
      toast.error(errorMessage(error));
    },
  });

  const editMutation = useMutation({
    mutationFn: ({ id, content }: { id: string; content: string }) =>
      api(`/tweets/${id}`, { method: "PATCH", body: { content } }),
    onSuccess: async () => {
      setEditTweet(null);
      setEditError(null);
      await invalidate();
      toast.success("Post updated");
    },
    onError: (error) => setEditError(errorMessage(error)),
  });

  const composeMutation = useMutation({
    mutationFn: (content: string) => api<{ tweet: Tweet }>("/tweets", { method: "POST", body: { content } }),
    onSuccess: async () => {
      setComposeOpen(false);
      setComposeText("");
      setComposeError(null);
      await invalidate();
      toast.success("Added to your approval queue");
      setView("pending");
    },
    onError: (error) => setComposeError(errorMessage(error)),
  });

  const handleApprove = (tweet: Tweet) => {
    setBusy({ id: tweet.id, action: "approve" });
    approveMutation.mutate(tweet.id);
  };
  const handleReject = (tweet: Tweet) => {
    setBusy({ id: tweet.id, action: "reject" });
    rejectMutation.mutate(tweet.id);
  };
  const handleCancel = (tweet: Tweet) => {
    setBusy({ id: tweet.id, action: "cancel" });
    cancelMutation.mutate(tweet.id);
  };
  const handleEdit = (tweet: Tweet) => {
    setEditTweet(tweet);
    setEditText(tweet.content);
    setEditError(null);
  };
  const handleRetry = (tweet: Tweet) => {
    if (tweet.errorCode === "publish_uncertain") {
      setUncertainTweet(tweet);
      return;
    }
    setBusy({ id: tweet.id, action: "retry" });
    retryMutation.mutate({ id: tweet.id, confirmUncertain: false });
  };

  const openCompose = () => {
    setComposeText("");
    setComposeError(null);
    setComposeOpen(true);
  };
  const openEdit = (tweet: Tweet) => {
    setEditError(null);
    handleEdit(tweet);
  };

  const editLength = estimateTweetLength(editText);
  const composeLength = estimateTweetLength(composeText);
  const editWords = countWords(editText);
  const composeWords = countWords(composeText);
  const editOver = editLength > 280;
  const composeOver = composeLength > 280;

  const emptyCopy: Record<TweetView, { icon: typeof Inbox; title: string; description: string }> = {
    pending: { icon: Inbox, title: "Your approval queue is clear", description: paused ? "Automation is paused. Generate a post on demand, or resume automation to have drafts arrive on your schedule." : "Nothing needs your attention right now. Cadence will drop a fresh draft here on your schedule — or generate one now." },
    queue: { icon: Clock3, title: "Nothing in the publishing queue", description: "Approved posts and autopilot drafts appear here just before they go out. Approve something from your pending queue to see it in action." },
    published: { icon: Send, title: "Nothing published yet", description: "Once a post goes out, you'll find it here with a link to view it on X (or a note when it's a demo publish)." },
    failed: { icon: CheckCircle2, title: "Nothing needs attention", description: "Publishing hiccups land here with a plain-English explanation and a retry button. Right now, everything is healthy." },
    archived: { icon: Archive, title: "No archived posts", description: "Rejected drafts and cancelled queued posts stay here so you can see what didn't make the cut." },
    all: { icon: Inbox, title: "No posts yet", description: "Generate your first draft to get started." },
  };

  return (
    <div className="animate-fade-in mx-auto max-w-[920px]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Content</p>
          <h1 className="mt-2 font-display text-[clamp(2.4rem,5vw,3.5rem)] leading-[0.98] tracking-[-0.02em] text-ink">Your content queue.</h1>
          <p className="mt-2 max-w-[520px] text-[14px] leading-relaxed text-muted">Review drafts, watch approved posts go out, and browse everything Cadence has written.</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:self-auto">
          <button type="button" className="btn btn-secondary btn-md" onClick={openCompose}>
            <PenLine className="h-4 w-4" aria-hidden="true" /> New post
          </button>
          <button type="button" className="btn btn-flame btn-md" onClick={() => generateMutation.mutate()} disabled={generateMutation.isPending}>
            {generateMutation.isPending ? <Spinner /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
            {generateMutation.isPending ? "Writing…" : "Generate now"}
          </button>
        </div>
      </div>

      <div className="no-scrollbar -mx-4 mt-7 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="tablist" aria-label="Content views">
        {TABS.map((tab) => {
          const selected = view === tab.id;
          const count = counts?.[tab.countKey];
          const alert = tab.id === "failed" && (count ?? 0) > 0;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setView(tab.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-[12.5px] font-medium transition ${
                selected
                  ? "border-primary bg-primary text-primary-fg"
                  : "border-line bg-paper text-ink/65 hover:border-ink/25 hover:text-ink"
              }`}
            >
              {tab.id === "failed" && alert ? <AlertTriangle className="h-3.5 w-3.5 text-flame-ink" aria-hidden="true" /> : null}
              {tab.label}
              {count !== undefined ? (
                <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10.5px] font-semibold ${
                  selected ? "bg-primary-fg/15 text-primary-fg" : alert ? "bg-danger-soft text-danger" : "bg-cream text-muted"
                }`}>
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {view === "queue" && paused ? (
        <InfoNote tone="warn" className="mt-4">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Automation is paused. Autopilot-generated posts in this queue are held until you resume; posts you approved yourself still publish.</span>
        </InfoNote>
      ) : null}

      <div className="mt-5">
        {listQuery.isPending ? (
          <ContentSkeleton />
        ) : listQuery.isError ? (
          <div className="card p-6">
            <ErrorNote>Couldn't load your content. {errorMessage(listQuery.error)}</ErrorNote>
            <button type="button" className="btn btn-primary btn-sm mt-4" onClick={() => listQuery.refetch()}>Try again</button>
          </div>
        ) : items.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={emptyCopy[view].icon}
              title={emptyCopy[view].title}
              description={emptyCopy[view].description}
              action={
                view === "pending" || view === "queue" ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => generateMutation.mutate()} disabled={generateMutation.isPending}>
                      {generateMutation.isPending ? <Spinner /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                      Generate a post
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={openCompose}>
                      <PenLine className="h-3.5 w-3.5" aria-hidden="true" /> Write my own
                    </button>
                  </div>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="space-y-3.5">
            {items.map((tweet) => (
              <TweetCard
                key={tweet.id}
                tweet={tweet}
                account={xAccount}
                displayName={user?.name ?? "You"}
                paused={paused}
                busyAction={busy?.id === tweet.id ? busy.action : null}
                onApprove={handleApprove}
                onReject={handleReject}
                onEdit={openEdit}
                onRetry={handleRetry}
                onCancel={handleCancel}
              />
            ))}
            {listQuery.hasNextPage ? (
              <div className="flex justify-center pt-2">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => listQuery.fetchNextPage()} disabled={listQuery.isFetchingNextPage}>
                  {listQuery.isFetchingNextPage ? <Spinner /> : null}
                  {listQuery.isFetchingNextPage ? "Loading…" : "Load older posts"}
                </button>
              </div>
            ) : (
              <p className="pt-2 text-center text-[11.5px] text-faint">
                {items.length === 1 ? "1 post" : `${items.length} posts`} in this view · refreshes automatically
              </p>
            )}
          </div>
        )}
      </div>

      <Modal
        open={Boolean(editTweet)}
        onClose={() => { if (!editMutation.isPending) { setEditTweet(null); setEditError(null); } }}
        title={editTweet?.status === "failed" ? "Edit post before retrying" : "Edit draft"}
        description="Make it sound more like you. Changes are checked against your recent posts before saving."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-md" onClick={() => { setEditTweet(null); setEditError(null); }} disabled={editMutation.isPending}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-md"
              disabled={!editText.trim() || editOver || editMutation.isPending || editText.trim() === editTweet?.content}
              onClick={() => {
                if (!editTweet) return;
                setEditError(null);
                editMutation.mutate({ id: editTweet.id, content: editText });
              }}
            >
              {editMutation.isPending ? <Spinner /> : null}
              Save changes
            </button>
          </>
        }
      >
        {editTweet ? (
          <div>
            {editError ? <ErrorNote className="mb-4">{editError}</ErrorNote> : null}
            <textarea
              value={editText}
              onChange={(event) => setEditText(event.target.value)}
              rows={6}
              className="input min-h-[150px] resize-y text-[15px] leading-relaxed"
              aria-label="Post text"
              autoFocus
            />
            <div className="mt-2 flex items-center justify-between text-[12px]">
              <span className="text-faint">URLs count as 23 characters; emojis count as 2.</span>
              <span className="inline-flex items-center gap-2">
                <span className="text-muted">{editWords} {editWords === 1 ? "word" : "words"}</span>
                <span className="text-faint">·</span>
                <span className={editOver ? "font-semibold text-danger" : editLength > 260 ? "font-medium text-warn" : "text-muted"}>
                  {editLength} / 280
                </span>
              </span>
            </div>
            <div className="mt-4 rounded-2xl border border-line bg-cream/50 p-4">
              <p className="eyebrow mb-2">Preview</p>
              <TweetText text={editText || "Your post will appear here."} />
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={composeOpen}
        onClose={() => { if (!composeMutation.isPending) { setComposeOpen(false); setComposeError(null); } }}
        title="Write your own post"
        description="It will join your approval queue as a pending draft. Cadence checks it for duplicates before saving."
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-md" onClick={() => { setComposeOpen(false); setComposeError(null); }} disabled={composeMutation.isPending}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-md"
              disabled={!composeText.trim() || composeOver || composeMutation.isPending}
              onClick={() => {
                setComposeError(null);
                composeMutation.mutate(composeText);
              }}
            >
              {composeMutation.isPending ? <Spinner /> : <PenLine className="h-4 w-4" aria-hidden="true" />}
              Add to approval queue
            </button>
          </>
        }
      >
        {composeError ? <ErrorNote className="mb-4">{composeError}</ErrorNote> : null}
        <textarea
          value={composeText}
          onChange={(event) => setComposeText(event.target.value)}
          rows={6}
          placeholder="Say the thing only you would say…"
          className="input min-h-[150px] resize-y text-[15px] leading-relaxed"
          aria-label="New post text"
          autoFocus
        />
        <div className="mt-2 flex items-center justify-between text-[12px]">
          <span className="text-faint">Plain text only for now. You can approve it from the queue afterward.</span>
          <span className="inline-flex items-center gap-2">
            <span className="text-muted">{composeWords} {composeWords === 1 ? "word" : "words"}</span>
            <span className="text-faint">·</span>
            <span className={composeOver ? "font-semibold text-danger" : composeLength > 260 ? "font-medium text-warn" : "text-muted"}>
              {composeLength} / 280
            </span>
          </span>
        </div>
      </Modal>

      <Modal
        open={Boolean(uncertainTweet)}
        onClose={() => { if (!retryMutation.isPending) setUncertainTweet(null); }}
        title="Check X before retrying"
        description="X didn't confirm whether this post went out. Retrying blindly could publish it twice."
        size="md"
        footer={
          <>
            <button type="button" className="btn btn-ghost btn-md" onClick={() => setUncertainTweet(null)} disabled={retryMutation.isPending}>
              Not now
            </button>
            <button
              type="button"
              className="btn btn-primary btn-md"
              disabled={retryMutation.isPending}
              onClick={() => {
                if (!uncertainTweet) return;
                setBusy({ id: uncertainTweet.id, action: "retry" });
                retryMutation.mutate({ id: uncertainTweet.id, confirmUncertain: true });
              }}
            >
              {retryMutation.isPending ? <Spinner /> : null}
              I checked X — retry this post
            </button>
          </>
        }
      >
        {uncertainTweet ? (
          <div>
            <div className="rounded-2xl border border-line bg-cream/50 p-4">
              <TweetText text={uncertainTweet.content} />
            </div>
            <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
              Open your X profile (or the account timeline) and look for this text. If it's already there, choose “Not now” and dismiss this post instead — retrying would create a duplicate.
            </p>
            {uncertainTweet.xUrl ? (
              <a href={uncertainTweet.xUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex text-[12.5px] font-medium text-ink underline underline-offset-4">
                Open the post on X
              </a>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
