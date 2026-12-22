import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarClock,
  FlaskConical,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api";
import { formatIntervalLabel } from "../lib/format";
import type { DashboardData } from "../lib/types";
import { resolveNicheLabel } from "@cadence/core/options";
import { useAuth } from "../context/AuthContext";
import { Avatar, Logo, Pill } from "./ui";
import { ThemeToggle } from "./ThemeToggle";
import { AiCreditsBadge, AiCreditsBanner } from "./AiCredits";

const NAV = [
  { to: "/app", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/app/content", label: "Content", icon: Inbox, end: false },
  { to: "/app/schedule", label: "Schedule", icon: CalendarClock, end: false },
  { to: "/app/settings", label: "Settings", icon: Settings2, end: false },
];

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user, settings, xAccount, config, logout } = useAuth();
  const navigate = useNavigate();
  const dashboardQuery = useQuery<DashboardData>({
    queryKey: ["dashboard"],
    queryFn: () => api<DashboardData>("/dashboard"),
    staleTime: 15_000,
    refetchInterval: 30_000,
    enabled: Boolean(user),
  });
  const data = dashboardQuery.data;
  const account = data?.xAccount ?? xAccount;
  const currentSettings = data?.settings ?? settings;
  const pendingCount = data?.counts.pending ?? 0;
  const active = currentSettings?.automationStatus === "active";
  const nicheLabel = currentSettings ? resolveNicheLabel(currentSettings) : "";

  const handleLogout = async () => {
    onNavigate?.();
    await logout();
    toast.success("Signed out");
    navigate("/");
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[76px] items-center justify-between px-6">
        <Logo dark to="/app" />
      </div>

      <div className="px-4">
        <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.17em] text-mist/55">Your space</span>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${active ? "bg-lime text-on-lime" : "bg-white/10 text-mist/65"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-on-lime" : "bg-mist/50"}`} />
              {active ? "Active" : "Paused"}
            </span>
          </div>
          <p className="mt-2.5 line-clamp-1 font-display text-[23px] leading-tight text-mist" title={nicheLabel}>
            {nicheLabel || "Your niche"}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-mist/65">
            <span>{currentSettings?.publishingMode === "auto" ? "Autopilot" : "Approval mode"}</span>
            <span>·</span>
            <span>{currentSettings ? formatIntervalLabel(currentSettings.intervalMinutes) : "—"}</span>
            {config?.aiIsDemo ? (
              <>
                <span>·</span>
                <span className="text-lime/90">Demo writer</span>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <nav className="mt-6 flex-1 space-y-1 px-3" aria-label="Workspace">
        <p className="mb-2 px-3.5 text-[10px] font-semibold uppercase tracking-[0.17em] text-mist/55">Workspace</p>
        {NAV.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13.5px] font-medium transition-colors duration-150 ${
                  isActive ? "bg-white/[0.09] text-mist" : "text-mist/70 hover:bg-white/[0.05] hover:text-mist"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive ? <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-lime" /> : null}
                  <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <span className="flex-1">{item.label}</span>
                  {item.to === "/app/content" && pendingCount > 0 ? (
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-flame px-1.5 text-[10.5px] font-bold text-ink">
                      {pendingCount}
                    </span>
                  ) : null}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-4">
        <div className="mb-3 rounded-2xl border border-white/10 bg-white/[0.035] p-3.5">
          <div className="flex items-center gap-3">
            <Avatar account={account} name={user?.name ?? "You"} size="sm" />
            <div className="min-w-0 flex-1">
              {account ? (
                <>
                  <p className="truncate text-[12.5px] font-semibold text-mist">{account.name}</p>
                  <p className="truncate text-[11px] text-mist/60">@{account.username}</p>
                </>
              ) : (
                <>
                  <p className="text-[12.5px] font-semibold text-mist">No X account yet</p>
                  <p className="text-[11px] text-mist/45">Connect one to start publishing</p>
                </>
              )}
            </div>
            {account ? (
              <span className={`h-2 w-2 shrink-0 rounded-full ${account.needsReconnect ? "bg-flame" : "bg-lime"}`} title={account.needsReconnect ? "Needs reconnect" : "Connected"} />
            ) : null}
          </div>
          {account?.isSimulated ? (
            <p className="mt-2.5 flex items-center gap-1.5 text-[10.5px] text-mist/55">
              <FlaskConical className="h-3 w-3" aria-hidden="true" /> Simulated X account
            </p>
          ) : null}
          {!account ? (
            <NavLink
              to="/app/settings"
              onClick={onNavigate}
              className="mt-3 inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-lime transition hover:text-lime-hover"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Connect X in Settings
            </NavLink>
          ) : null}
        </div>

        <div className="flex items-center gap-2.5 px-1">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-medium text-mist/85">{user?.name}</p>
            <p className="truncate text-[10.5px] text-mist/55">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-full p-2 text-mist/50 transition hover:bg-white/10 hover:text-mist focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime/60"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  const { user, xAccount, config } = useAuth();

  useEffect(() => setDrawerOpen(false), [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen]);

  const showDemoStrip = Boolean(user?.isDemo) || Boolean(xAccount?.isSimulated && config?.aiIsDemo && xAccount?.isSimulated);

  return (
    <div className="min-h-screen bg-cream">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] flex-col bg-night lg:flex">
        <SidebarContent />
      </aside>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px] animate-fade-in" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 flex w-[282px] max-w-[86vw] flex-col bg-night shadow-lift animate-fade-in">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-5 z-10 rounded-full p-2 text-mist/60 transition hover:bg-white/10 hover:text-mist focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime/60"
              aria-label="Close navigation"
            >
              <X className="h-4.5 w-4.5" />
            </button>
            <SidebarContent onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-30 flex h-[60px] items-center gap-3 border-b border-line bg-cream/85 px-4 backdrop-blur-md sm:px-6 lg:justify-end lg:px-10">
          <div className="flex flex-1 items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="-ml-1 rounded-full p-2 text-ink/75 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Logo to="/app" markClassName="h-7 w-7" />
          </div>
          <NavLink
            to="/app/settings"
            className="hidden items-center gap-2 rounded-full border border-line bg-paper py-1 pl-1 pr-3 text-[12px] font-medium text-ink/75 shadow-soft sm:flex lg:hidden"
          >
            <Avatar account={xAccount} name={user?.name ?? "You"} size="xs" />
            <span className="max-w-[110px] truncate">{xAccount ? `@${xAccount.username}` : "Connect X"}</span>
          </NavLink>
          <AiCreditsBadge />
          <ThemeToggle />
        </header>

        <main className="mx-auto w-full max-w-[1260px] px-4 pb-16 pt-5 sm:px-7 sm:pt-8 lg:px-10 lg:pb-20 lg:pt-8">
          {user?.isDemo ? (
            <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-ink/10 bg-lime-soft px-4 py-3 text-[12.5px] leading-relaxed text-ink/80">
              <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                <span className="font-semibold text-ink">Live demo.</span> Posts publish to a simulated X account — nothing is sent to x.com.{" "}
                {config?.aiIsDemo ? (
                  <>
                    The demo writer is on;{" "}
                    <Link to="/app/settings?ai=1" className="font-semibold text-ink underline decoration-ink/30 underline-offset-4 transition hover:decoration-ink">
                      add your own AI key
                    </Link>{" "}
                    for real AI drafts.
                  </>
                ) : (
                  "Generate, approve, and watch the worker publish for real inside this sandbox."
                )}
              </p>
            </div>
          ) : null}
          <AiCreditsBanner />
          {children}
        </main>
      </div>
    </div>
  );
}
