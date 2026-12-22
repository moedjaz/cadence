import { Link } from "react-router-dom";
import { ArrowRight, KeyRound, Sparkles } from "lucide-react";
import { useAiStatus } from "../lib/hooks";
import { cx } from "../lib/format";

const AI_SETTINGS_LINK = "/app/settings?ai=1";

export function AiCreditsBadge({ className }: { className?: string }) {
  const { data } = useAiStatus();
  const ai = data?.ai;
  if (!ai || ai.ownKey) return null;

  if (!ai.freeGenerations.enforced) {
    return (
      <Link
        to={AI_SETTINGS_LINK}
        aria-label="Demo writer active — add your own AI key in Settings"
        title="Demo writer active — add your AI key for real posts"
        className={cx(
          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-lime px-2.5 text-[11.5px] font-semibold tracking-[-0.01em] text-on-lime shadow-soft transition duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30 focus-visible:ring-offset-2 focus-visible:ring-offset-cream",
          className,
        )}
      >
        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Add AI key</span>
        <span className="sm:hidden">AI key</span>
      </Link>
    );
  }

  const { remaining, limit } = ai.freeGenerations;
  const exhausted = remaining === 0;

  return (
    <Link
      to={AI_SETTINGS_LINK}
      aria-label={
        exhausted
          ? "Free generations used up — add your own AI key in Settings"
          : `${remaining} of ${limit} free generations left — manage your AI key in Settings`
      }
      title={exhausted ? "Free generations used up — add your AI key" : `${remaining} of ${limit} free generations left`}
      className={cx(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-semibold tracking-[-0.01em] transition duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30 focus-visible:ring-offset-2 focus-visible:ring-offset-cream",
        exhausted ? "bg-flame text-ink shadow-soft" : "bg-lime text-on-lime shadow-soft",
        className,
      )}
    >
      {exhausted ? (
        <>
          <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-current" aria-hidden="true" />
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Add AI key</span>
          <span className="sm:hidden">Key</span>
        </>
      ) : (
        <>
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">{remaining} free left</span>
          <span className="sm:hidden">{remaining}</span>
        </>
      )}
    </Link>
  );
}

export function AiCreditsBanner({ className }: { className?: string }) {
  const { data } = useAiStatus();
  const ai = data?.ai;
  if (!ai || ai.ownKey || !ai.freeGenerations.enforced) return null;

  const { remaining, limit, used } = ai.freeGenerations;
  if (remaining > 1) return null;

  if (remaining === 0) {
    return (
      <div
        role="status"
        className={cx(
          "relative mb-5 overflow-hidden rounded-2xl border border-flame/30 bg-night px-4 py-4 text-mist shadow-lift sm:px-5",
          className,
        )}
      >
        <div className="pointer-events-none absolute -right-16 -top-24 h-48 w-48 rounded-full bg-flame/25 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-40 w-40 rounded-full bg-lime/10 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-lime text-on-lime">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[13.5px] font-semibold tracking-[-0.01em] text-mist">
                You've used all {limit} free generations.
              </p>
              <p className="mt-1 max-w-[560px] text-[12.5px] leading-relaxed text-mist/70">
                Cadence needs your own AI key to keep writing. Paste an OpenAI, Gemini, Claude, or OpenRouter key in Settings and generation resumes instantly — your drafts, queue, and history stay exactly as they are.
              </p>
            </div>
          </div>
          <Link to={AI_SETTINGS_LINK} className="btn btn-lime btn-sm shrink-0 self-start sm:self-auto">
            Add your AI key <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className={cx(
        "mb-4 flex flex-col gap-2 rounded-2xl border border-lime/45 bg-lime-soft px-4 py-3 text-[12.5px] leading-relaxed text-ink/80 sm:flex-row sm:items-center sm:gap-3",
        className,
      )}
    >
      <span className="flex items-center gap-2 font-semibold text-ink">
        <Sparkles className="h-4 w-4 shrink-0 text-flame-ink" aria-hidden="true" />
        Last free generation
      </span>
      <p className="min-w-0 flex-1">
        {used} of {limit} used. Connect your own AI key and Cadence keeps writing without a pause.
      </p>
      <Link to={AI_SETTINGS_LINK} className="shrink-0 self-start font-semibold text-ink underline decoration-ink/30 underline-offset-4 transition hover:decoration-ink sm:self-auto">
        Connect a key
      </Link>
    </div>
  );
}
