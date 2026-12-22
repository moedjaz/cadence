import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Clock3,
  Copy,
  ExternalLink,
  FlaskConical,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { countWords } from "@cadence/core/options";
import { cx, relativeTime } from "../lib/format";
import type { Tweet, XAccount } from "../lib/types";
import { TweetText } from "./TweetText";
import { Avatar, ErrorNote, Pill, Spinner, StatusPill } from "./ui";

export type TweetAction = "approve" | "reject" | "retry" | "cancel" | "edit";

export interface TweetCardProps {
  tweet: Tweet;
  account?: XAccount | null;
  displayName: string;
  paused?: boolean;
  busyAction?: TweetAction | null;
  compact?: boolean;
  onApprove?: (tweet: Tweet) => void;
  onReject?: (tweet: Tweet) => void;
  onEdit?: (tweet: Tweet) => void;
  onRetry?: (tweet: Tweet) => void;
  onCancel?: (tweet: Tweet) => void;
}

export function TweetCard({
  tweet,
  account,
  displayName,
  paused = false,
  busyAction = null,
  compact = false,
  onApprove,
  onReject,
  onEdit,
  onRetry,
  onCancel,
}: TweetCardProps) {
  const [copied, setCopied] = useState(false);
  const busy = busyAction !== null;
  const heldByPause = paused && tweet.status === "queued" && tweet.queueReason === "auto_schedule";
  const authorName = account?.name ?? displayName;
  const handle = account ? `@${account.username}` : "Draft preview";
  const words = typeof tweet.wordCount === "number" ? tweet.wordCount : countWords(tweet.content);

  const timeLabel =
    tweet.status === "published" && tweet.publishedAt
      ? `Published ${relativeTime(tweet.publishedAt)}`
      : tweet.status === "rejected"
        ? `Rejected ${relativeTime(tweet.updatedAt)}`
        : tweet.status === "failed"
          ? `Attempted ${relativeTime(tweet.updatedAt)}`
          : tweet.status === "pending"
            ? `Added ${relativeTime(tweet.createdAt)}`
            : `Queued ${relativeTime(tweet.updatedAt)}`;

  const copyContent = async () => {
    try {
      await navigator.clipboard.writeText(tweet.content);
      setCopied(true);
      toast.success("Copied to clipboard");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Couldn't copy automatically. Select the text and copy it manually.");
    }
  };

  return (
    <article
      className={cx(
        "group relative flex flex-col rounded-3xl border border-line bg-paper shadow-card transition-shadow duration-200 hover:shadow-[0_16px_40px_-24px_rgba(19,19,17,0.28)]",
        compact ? "p-4 sm:p-5" : "p-5 sm:p-6",
      )}
    >
      <div className="flex items-start gap-3">
        <Avatar account={account} name={authorName} size={compact ? "sm" : "md"} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="min-w-0 truncate text-[14px] font-semibold tracking-[-0.01em] text-ink">{authorName}</span>
            <span className="min-w-0 truncate text-[13px] text-muted">{handle}</span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
            <span>{timeLabel}</span>
            <span className="text-faint">·</span>
            <span>{words} {words === 1 ? "word" : "words"}</span>
            {tweet.editedByUser ? (
              <>
                <span className="text-faint">·</span>
                <span>Edited</span>
              </>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <StatusPill
            status={tweet.status}
            label={tweet.status === "publishing" ? "Publishing…" : undefined}
          />
        </div>
      </div>

      <div className={compact ? "mt-3.5 pl-0 sm:pl-[48px]" : "mt-4 pl-0 sm:pl-[52px]"}>
        <TweetText text={tweet.content} />
      </div>

      {(tweet.topic || tweet.simulated || tweet.isSample) && (
        <div className={cx("mt-3.5 flex flex-wrap items-center gap-1.5", compact ? "sm:pl-[48px]" : "sm:pl-[52px]")}>
          {tweet.topic ? (
            <span className="inline-flex items-center rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">
              {tweet.topic}
            </span>
          ) : null}
          {tweet.isSample ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">
              <FlaskConical className="h-3 w-3" aria-hidden="true" /> Sample post
            </span>
          ) : null}
          {tweet.simulated ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-info-soft px-2.5 py-1 text-[11px] font-medium text-info">
              <FlaskConical className="h-3 w-3" aria-hidden="true" /> Simulated publish
            </span>
          ) : null}
          {tweet.source === "manual" && tweet.status !== "published" ? (
            <span className="inline-flex items-center rounded-full bg-cream px-2.5 py-1 text-[11px] font-medium text-muted">
              Written by you
            </span>
          ) : null}
        </div>
      )}

      {tweet.status === "failed" && tweet.errorMessage ? (
        <div className={cx("mt-4", compact ? "sm:pl-[48px]" : "sm:pl-[52px]")}>
          <ErrorNote>
            <p className="font-medium">{tweet.errorMessage}</p>
            {tweet.errorCode === "publish_uncertain" ? (
              <p className="mt-1 text-[12px] text-danger/80">
                To avoid a duplicate post, Cadence won't retry this by itself.
              </p>
            ) : null}
          </ErrorNote>
        </div>
      ) : null}

      {heldByPause ? (
        <div className={cx("mt-4", compact ? "sm:pl-[48px]" : "sm:pl-[52px]")}>
          <Pill tone="warning" icon={Clock3}>
            Held while automation is paused
          </Pill>
        </div>
      ) : null}

      {tweet.status === "queued" && tweet.queueReason === "manual_approve" && !heldByPause ? (
        <p className={cx("mt-3 text-[12px] text-muted", compact ? "sm:pl-[48px]" : "sm:pl-[52px]")}>
          Approved — publishing {tweet.scheduledFor ? "shortly" : "now"}.
        </p>
      ) : null}

      <div className={cx("mt-4 flex flex-wrap items-center gap-2 border-t border-line/80 pt-4", compact ? "sm:pl-[48px]" : "sm:pl-[52px]")}>
        {tweet.status === "pending" && onApprove && onEdit && onReject ? (
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onApprove(tweet)} disabled={busy}>
              {busyAction === "approve" ? <Spinner /> : <Send className="h-3.5 w-3.5" aria-hidden="true" />}
              Approve &amp; publish
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEdit(tweet)} disabled={busy}>
              {busyAction === "edit" ? <Spinner /> : <Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
              Edit
            </button>
            <button type="button" className="btn btn-danger-ghost btn-sm ml-auto" onClick={() => onReject(tweet)} disabled={busy}>
              {busyAction === "reject" ? <Spinner /> : <X className="h-3.5 w-3.5" aria-hidden="true" />}
              Reject
            </button>
          </>
        ) : null}

        {tweet.status === "failed" && onRetry && onEdit && onReject ? (
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onRetry(tweet)} disabled={busy}>
              {busyAction === "retry" ? <Spinner /> : <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
              Retry publish
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEdit(tweet)} disabled={busy}>
              {busyAction === "edit" ? <Spinner /> : <Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
              Edit
            </button>
            <button type="button" className="btn btn-danger-ghost btn-sm ml-auto" onClick={() => onReject(tweet)} disabled={busy}>
              {busyAction === "reject" ? <Spinner /> : <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
              Dismiss
            </button>
          </>
        ) : null}

        {tweet.status === "published" ? (
          <>
            {tweet.xUrl ? (
              <a href={tweet.xUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                View on X
              </a>
            ) : null}
            <button type="button" className="btn btn-ghost btn-sm" onClick={copyContent}>
              {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {copied ? "Copied" : "Copy text"}
            </button>
            {tweet.isSample ? (
              <span className="ml-auto text-[12px] text-faint">Example from your demo workspace</span>
            ) : tweet.simulated ? (
              <span className="ml-auto text-[12px] text-faint">Published to simulated X — nothing was sent to x.com</span>
            ) : null}
          </>
        ) : null}

        {tweet.status === "queued" && onCancel ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
              {heldByPause ? "Resume automation to publish this post." : "Waiting for the publisher."}
            </span>
            {!heldByPause ? (
              <button type="button" className="btn btn-danger-ghost btn-sm ml-auto" onClick={() => onCancel(tweet)} disabled={busy}>
                {busyAction === "cancel" ? <Spinner /> : <X className="h-3.5 w-3.5" aria-hidden="true" />}
                Cancel
              </button>
            ) : null}
          </>
        ) : null}

        {tweet.status === "publishing" ? (
          <span className="inline-flex items-center gap-2 text-[12px] text-info">
            <Spinner className="h-3.5 w-3.5" />
            Sending to X…
          </span>
        ) : null}

        {(tweet.status === "rejected" || tweet.status === "cancelled") && tweet.errorMessage ? (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            {tweet.errorMessage}
          </span>
        ) : null}
      </div>
    </article>
  );
}
