import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Check,
  Loader2,
  Plus,
  X,
  type LucideIcon,
} from "lucide-react";
import { cx, getInitials } from "../lib/format";
import type { TweetStatus, XAccount } from "../lib/types";

export const X_PROFILE_URL = "https://x.com/moedjaz";

export function XLogo({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 22.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function BrandMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--color-flame)" />
      <rect x="7.5" y="15.5" width="4" height="9" rx="2" fill="var(--color-ink)" />
      <rect x="14" y="7.5" width="4" height="17" rx="2" fill="var(--color-ink)" />
      <rect x="20.5" y="11.5" width="4" height="13" rx="2" fill="var(--color-ink)" />
    </svg>
  );
}

export function Logo({
  dark = false,
  to = "/",
  className,
  markClassName = "h-8 w-8",
}: {
  dark?: boolean;
  to?: string;
  className?: string;
  markClassName?: string;
}) {
  return (
    <Link to={to} className={cx("inline-flex items-center gap-2.5 outline-none", className)} aria-label="Cadence home">
      <BrandMark className={markClassName} />
      <span className={cx("text-[19px] font-semibold tracking-[-0.03em]", dark ? "text-mist" : "text-ink")}>
        Cadence
      </span>
    </Link>
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return <Loader2 className={cx("animate-spin", className)} aria-hidden="true" />;
}

export type PillTone = "neutral" | "success" | "warning" | "info" | "danger" | "flame" | "lime" | "dark";

const PILL_TONES: Record<PillTone, string> = {
  neutral: "bg-slate-soft text-ink/70 border-ink/5",
  success: "bg-moss-soft text-moss border-moss/10",
  warning: "bg-warn-soft text-warn border-warn/10",
  info: "bg-info-soft text-info border-info/10",
  danger: "bg-danger-soft text-danger border-danger/10",
  flame: "bg-flame-soft text-flame-ink border-flame/15",
  lime: "bg-lime text-on-lime border-on-lime/10",
  dark: "bg-primary text-primary-fg border-primary",
};

export function Pill({
  children,
  tone = "neutral",
  dot = false,
  className,
  icon: Icon,
}: {
  children: ReactNode;
  tone?: PillTone;
  dot?: boolean;
  className?: string;
  icon?: LucideIcon;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none tracking-[-0.01em]",
        PILL_TONES[tone],
        className,
      )}
    >
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" /> : null}
      {Icon ? <Icon className="h-3 w-3" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

const STATUS_META: Record<TweetStatus, { label: string; tone: PillTone; dot?: boolean }> = {
  pending: { label: "Awaiting approval", tone: "warning", dot: true },
  queued: { label: "Queued", tone: "info", dot: true },
  publishing: { label: "Publishing", tone: "info", dot: true },
  published: { label: "Published", tone: "success", dot: true },
  rejected: { label: "Rejected", tone: "neutral" },
  failed: { label: "Needs attention", tone: "danger", dot: true },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export function StatusPill({ status, label, tone }: { status?: TweetStatus; label?: string; tone?: PillTone }) {
  const meta = status ? STATUS_META[status] : { label: label ?? "", tone: tone ?? "neutral", dot: false };
  return (
    <Pill tone={tone ?? meta.tone} dot={meta.dot}>
      {label ?? meta.label}
    </Pill>
  );
}

export function Avatar({
  account,
  name,
  size = "md",
  className,
}: {
  account?: XAccount | null;
  name: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [account?.profileImageUrl]);
  const dims = {
    xs: "h-7 w-7 text-[10px]",
    sm: "h-9 w-9 text-xs",
    md: "h-10 w-10 text-sm",
    lg: "h-14 w-14 text-lg",
  }[size];
  if (account?.profileImageUrl && !broken) {
    return (
      <img
        src={account.profileImageUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className={cx("shrink-0 rounded-full border border-line object-cover", dims, className)}
      />
    );
  }
  return (
    <span
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full border border-ink/10 bg-flame-soft font-semibold text-ink",
        dims,
        className,
      )}
      aria-hidden="true"
    >
      {getInitials(account?.name || name)}
    </span>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled = false,
  label,
  size = "md",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
  size?: "sm" | "md";
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative inline-flex shrink-0 items-center rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-6 w-11" : "h-7 w-[52px]",
        checked ? "border-primary bg-primary" : "border-line-strong bg-cream-deep",
      )}
    >
      <span
        className={cx(
          "inline-block transform rounded-full shadow-sm transition-transform duration-200",
          checked ? "bg-primary-fg" : "bg-mist",
          size === "sm" ? "h-[18px] w-[18px]" : "h-[22px] w-[22px]",
          checked ? (size === "sm" ? "translate-x-[22px]" : "translate-x-[26px]") : "translate-x-[3px]",
        )}
      />
    </button>
  );
}

export function ErrorNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-start gap-2.5 rounded-xl border border-danger/15 bg-danger-soft px-3.5 py-3 text-[13px] leading-relaxed text-danger", className)} role="alert">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function InfoNote({ children, className, tone = "neutral" }: { children: ReactNode; className?: string; tone?: "neutral" | "info" | "warn" | "lime" }) {
  const tones = {
    neutral: "border-line bg-cream/70 text-muted",
    info: "border-info/15 bg-info-soft text-info",
    warn: "border-warn/15 bg-warn-soft text-warn",
    lime: "border-ink/10 bg-lime-soft text-ink/80",
  } as const;
  return (
    <div className={cx("flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[13px] leading-relaxed", tones[tone], className)}>
      {children}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const timer = window.setTimeout(() => {
      const focusable = panelRef.current?.querySelector<HTMLElement>(
        "textarea, input, select, button:not([data-modal-close])",
      );
      focusable?.focus();
    }, 40);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
    };
  }, [open, onClose]);

  if (!open) return null;
  const maxWidth = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl" }[size];
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6" role="presentation">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-[3px] animate-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cx(
          "relative z-10 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-paper shadow-lift animate-scale-in sm:rounded-3xl",
          maxWidth,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
          <div>
            <h2 id={titleId} className="text-[19px] font-semibold tracking-[-0.02em] text-ink">
              {title}
            </h2>
            {description ? <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p> : null}
          </div>
          <button
            type="button"
            data-modal-close
            onClick={onClose}
            className="-mr-1 -mt-1 rounded-full p-2 text-muted transition hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30"
            aria-label="Close dialog"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-line bg-cream/40 px-6 py-4">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-cream text-ink/70">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function TagInput({
  values,
  onChange,
  placeholder = "Add a keyword and press Enter",
  max = 8,
  disabled = false,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  max?: number;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const candidates = raw
      .split(",")
      .map((value) => value.trim().replace(/\s+/g, " ").slice(0, 40))
      .filter(Boolean);
    if (!candidates.length) return;
    const next = [...values];
    for (const candidate of candidates) {
      if (next.length >= max) break;
      if (!next.some((item) => item.toLowerCase() === candidate.toLowerCase())) next.push(candidate);
    }
    onChange(next);
    setDraft("");
  };
  return (
    <div>
      <div className="flex min-h-[48px] flex-wrap items-center gap-2 rounded-xl border border-line-strong bg-paper px-3 py-2 transition focus-within:border-ink/60 focus-within:ring-4 focus-within:ring-ink/[0.06]">
        {values.map((value) => (
          <span key={value} className="inline-flex items-center gap-1 rounded-full bg-cream px-2.5 py-1 text-[12px] font-medium text-ink/80">
            {value}
            <button
              type="button"
              onClick={() => onChange(values.filter((item) => item !== value))}
              className="rounded-full p-0.5 text-muted transition hover:bg-ink/10 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30"
              aria-label={`Remove ${value}`}
              disabled={disabled}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        {values.length < max ? (
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === ",") {
                event.preventDefault();
                add(draft);
              } else if (event.key === "Backspace" && !draft && values.length > 0) {
                onChange(values.slice(0, -1));
              }
            }}
            onBlur={() => {
              if (draft.trim()) add(draft);
            }}
            placeholder={values.length === 0 ? placeholder : "Add another…"}
            disabled={disabled}
            className="min-w-[140px] flex-1 bg-transparent px-1 py-1 text-sm text-ink outline-none placeholder:text-faint disabled:opacity-50"
            aria-label="Add keyword"
          />
        ) : null}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-faint">
        <span>Press Enter or comma to add</span>
        <span>{values.length}/{max}</span>
      </div>
    </div>
  );
}

export function CheckMark({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return <Check className={className} aria-hidden="true" />;
}

export function AddButtonLabel({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Plus className="h-4 w-4" aria-hidden="true" />
      {children}
    </span>
  );
}
