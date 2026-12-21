export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "C";
}

export function relativeTime(iso: string | null | undefined, nowMs: number = Date.now()): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Math.max(0, nowMs - then);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(then));
}

export function formatDateTime(
  iso: string | null | undefined,
  timeZone = "UTC",
  options: Intl.DateTimeFormatOptions = {},
): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      ...options,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
  }
}

export function formatLongDate(date: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "long",
      month: "long",
      day: "numeric",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(date);
  }
}

export function formatClockTime(iso: string, timeZone = "UTC"): string {
  return formatDateTime(iso, timeZone, { weekday: undefined, month: undefined, day: undefined });
}

export function formatDayAndTime(iso: string, timeZone = "UTC", nowMs: number = Date.now()): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const tz = timeZone || "UTC";
  const dayKey = (d: Date) => {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    } catch {
      return d.toISOString().slice(0, 10);
    }
  };
  const todayKey = dayKey(new Date(nowMs));
  const tomorrowKey = dayKey(new Date(nowMs + 24 * 60 * 60_000));
  const targetKey = dayKey(date);
  const time = formatClockTime(iso, tz);
  if (targetKey === todayKey) return `Today, ${time}`;
  if (targetKey === tomorrowKey) return `Tomorrow, ${time}`;
  return formatDateTime(iso, tz, { weekday: "short" });
}

export function formatShortDate(iso: string, timeZone?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
  }
}

export function formatIntervalLabel(minutes: number): string {
  if (minutes < 60) return `Every ${minutes} min`;
  const hours = minutes / 60;
  const pretty = Number.isInteger(hours) ? String(hours) : hours.toFixed(1).replace(/\.0$/, "");
  return hours === 24 ? "Once a day" : `Every ${pretty} hours`;
}

export function postsPerDay(minutes: number): string {
  const count = 24 / (minutes / 60);
  if (count >= 1) {
    const rounded = Math.round(count * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} posts/day`;
  }
  if (Math.abs(count - 0.5) < 0.05) return "1 post every 2 days";
  return `${Math.round(count * 7 * 10) / 10} posts/week`;
}

export interface CountdownParts {
  totalMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  due: boolean;
}

export function countdownTo(targetIso: string | null | undefined, nowMs: number): CountdownParts {
  if (!targetIso) {
    return { totalMs: 0, days: 0, hours: 0, minutes: 0, seconds: 0, due: true };
  }
  const target = new Date(targetIso).getTime();
  const totalMs = Math.max(0, target - nowMs);
  const totalSeconds = Math.floor(totalMs / 1000);
  return {
    totalMs,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    due: target <= nowMs,
  };
}

export function formatCountdown(targetIso: string | null | undefined, nowMs: number, compact = false): string {
  if (!targetIso) return "Not scheduled";
  const c = countdownTo(targetIso, nowMs);
  if (c.due) return "any moment now";
  if (c.days > 0) return compact ? `${c.days}d ${c.hours}h` : `${c.days}d ${c.hours}h ${c.minutes}m`;
  if (c.hours > 0) return compact ? `${c.hours}h ${c.minutes}m` : `${c.hours}h ${c.minutes}m ${c.seconds}s`;
  if (c.minutes > 0) return compact ? `${c.minutes}m` : `${c.minutes}m ${c.seconds}s`;
  return `${c.seconds}s`;
}

export function plausibleTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function listTimezones(): string[] {
  try {
    const zones = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone");
    if (zones && zones.length) return zones;
  } catch {
    // fall through
  }
  return [
    "UTC", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Europe/London",
    "Europe/Berlin", "Europe/Paris", "America/New_York", "America/Chicago", "America/Denver",
    "America/Los_Angeles", "America/Sao_Paulo", "Australia/Sydney",
  ];
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function shorten(text: string, max = 120): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}
