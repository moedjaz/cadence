import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  CalendarClock,
  Check,
  ChevronDown,
  CircleCheck,
  Clock3,
  FlaskConical,
  Layers,
  LockKeyhole,
  Menu,
  PauseCircle,
  PencilLine,
  Play,
  Repeat2,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "../lib/api";
import { plausibleTimezone } from "../lib/format";
import type { AuthResponse } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { BrandMark, Logo, Pill, Spinner, XLogo, X_PROFILE_URL } from "../components/ui";
import { ThemeToggle } from "../components/ThemeToggle";

const NAV_LINKS = [
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#modes", label: "Two modes" },
  { href: "#faq", label: "FAQ" },
];

const FEATURES = [
  {
    icon: Bot,
    title: "Your niche, deeply",
    copy: "Pick from a dozen domains or name your own. Add sub-topics and the audience you're writing for, and Cadence stays on beat — no generic filler.",
  },
  {
    icon: ShieldCheck,
    title: "Duplicate shield",
    copy: "Every draft is checked against your recent posts with exact-hash and similarity matching. If an angle is too close to something you've said, it gets rewritten before you ever see it.",
  },
  {
    icon: CalendarClock,
    title: "A scheduler that shows up",
    copy: "Posts are queued in Postgres and claimed atomically by a background worker. Pause, resume, or change cadence anytime — the rhythm survives restarts and refreshes.",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Tell Cadence what you're about",
    copy: "Choose a niche, describe your audience, and add a few sub-topics. Takes about ninety seconds.",
  },
  {
    n: "02",
    title: "Dial in your voice",
    copy: "Tone, style, personality, boldness, emoji and hashtag habits. Add your own instructions if you have strong opinions. We like that.",
  },
  {
    n: "03",
    title: "Pick a rhythm and a mode",
    copy: "Start with every 3–4 hours. Review drafts yourself, or let autopilot publish on schedule. Pause whenever you want the room to yourself.",
  },
];

const FAQS = [
  {
    q: "Will Cadence sound like a bot?",
    a: "That's the thing we obsess over. Cadence gets a detailed brief — niche, audience, tone, style, personality, intensity, and your own instructions — and is told to avoid clichés, engagement bait, invented stats, and forced slang. It also sees your recent posts so it doesn't repeat itself. You can edit every draft before it goes out.",
  },
  {
    q: "Does it publish without asking?",
    a: "Only if you choose Full autopilot. Approval required is the default: Cadence writes posts and holds them until you approve, edit, or reject them. You can switch modes or pause automation at any time from the dashboard.",
  },
  {
    q: "What does connecting my X account involve?",
    a: "You authorize Cadence through X's official OAuth 2.0 flow, and we never see your X password. The site operator needs an X developer app with posting access; X currently charges pay-per-use API credits for posts. If X isn't configured on this server yet, you can explore the live demo with a clearly labelled simulated X account.",
  },
  {
    q: "Which AI model writes the posts?",
    a: "Cadence supports OpenAI, OpenRouter, Anthropic Claude, Google Gemini, and any OpenAI-compatible endpoint. The site operator configures the provider. If no AI key is configured, a clearly labelled demo writer powers the sandbox so you can still try the whole workflow.",
  },
  {
    q: "Can I stop or change things later?",
    a: "Always. Pause automation, switch between manual and autopilot, change your cadence from 1 hour to 2 days, edit your niche or voice, or disconnect X. If you switch from autopilot to approval mode, any autopilot drafts that haven't gone out move into your approval queue.",
  },
  {
    q: "Is this affiliated with X?",
    a: "No. Cadence is an independent tool that uses the official X API. X and Twitter are trademarks of X Corp.",
  },
];

function HeroPreview() {
  return (
    <div className="relative mx-auto w-full max-w-[580px] lg:max-w-none" aria-hidden="true">
      <div className="absolute -inset-10 -z-10 rounded-[3rem] bg-dots opacity-50 [mask-image:radial-gradient(ellipse_at_center,black,transparent_72%)]" />
      <div className="absolute -right-10 -top-12 -z-10 h-48 w-48 rounded-full bg-flame/20 blur-3xl" />

      <div className="relative rotate-[1.3deg] rounded-[30px] border border-ink/10 bg-night p-2 shadow-lift">
        <div className="overflow-hidden rounded-[23px] bg-paper">
          <div className="flex min-h-[410px]">
            <div className="hidden w-[70px] shrink-0 flex-col items-center gap-2.5 bg-night py-4 sm:flex">
              <BrandMark className="mb-3 h-8 w-8" />
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-lime">
                <Layers className="h-4 w-4" />
              </span>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl text-mist/35">
                <Repeat2 className="h-4 w-4" />
              </span>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl text-mist/35">
                <CalendarClock className="h-4 w-4" />
              </span>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl text-mist/35">
                <PencilLine className="h-4 w-4" />
              </span>
            </div>

            <div className="min-w-0 flex-1 p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.17em] text-muted">Overview</span>
                <Pill tone="success" dot>Autopilot</Pill>
              </div>

              <div className="mt-3 overflow-hidden rounded-2xl bg-night p-4 text-mist">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[9.5px] font-semibold uppercase tracking-[0.18em] text-mist/55">Next post</p>
                    <p className="mt-1.5 font-display text-[36px] leading-none tracking-[-0.01em]">in 2h 14m</p>
                  </div>
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-lime text-on-lime">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="mt-3.5 flex items-center gap-2 text-[10.5px] text-mist/65">
                  <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" /> Every 3.5 hours</span>
                  <span>·</span>
                  <span>AI &amp; Technology</span>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                {[
                  { label: "Published", value: "42" },
                  { label: "Awaiting", value: "2" },
                  { label: "This week", value: "11" },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-xl border border-line bg-surface-2 px-2.5 py-2.5">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-faint">{stat.label}</p>
                    <p className="mt-0.5 text-[19px] font-semibold tracking-[-0.03em] text-ink">{stat.value}</p>
                  </div>
                ))}
              </div>

              <div className="mt-3 rounded-2xl border border-line bg-surface-2 p-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-flame-soft text-[11px] font-bold text-ink">AR</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11.5px] font-semibold leading-tight text-ink">Alex Rivera</p>
                    <p className="text-[10px] text-muted">@alexbuilds · just now</p>
                  </div>
                  <Pill tone="warning" dot>Awaiting approval</Pill>
                </div>
                <p className="mt-2.5 text-[12.5px] leading-[1.55] text-ink">
                  The best AI products won't feel like chat. They'll feel like a colleague who already did the boring part.
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <span className="inline-flex h-7 items-center rounded-full bg-flame px-3 text-[10.5px] font-semibold text-ink">Approve &amp; publish</span>
                  <span className="inline-flex h-7 items-center rounded-full border border-line-strong px-3 text-[10.5px] font-medium text-ink/70">Edit</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="animate-float-slow absolute -right-3 -top-6 hidden rotate-[2.5deg] items-center gap-2.5 rounded-2xl border border-line bg-paper px-3.5 py-2.5 shadow-card sm:flex lg:-right-8">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-moss-soft text-moss">
          <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
        </span>
        <div>
          <p className="text-[11px] font-semibold leading-tight text-ink">Published to X</p>
          <p className="text-[10px] text-muted">@alexbuilds · just now</p>
        </div>
      </div>

      <div className="animate-float-slow delay-2 absolute -bottom-7 -left-3 hidden w-[240px] -rotate-[2deg] rounded-2xl border border-line bg-paper p-3.5 shadow-card md:block lg:-left-9">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            <Sparkles className="h-3 w-3 text-flame-ink" /> Fresh draft
          </span>
          <span className="rounded-full bg-lime px-2 py-0.5 text-[9.5px] font-bold text-on-lime">New</span>
        </div>
        <p className="mt-2 text-[11.5px] leading-[1.5] text-ink">
          The real automation win isn't doing the same work faster. It's deleting the work that only existed because software couldn't talk to itself.
        </p>
      </div>
    </div>
  );
}

export function LandingPage() {
  const { user, config, setSession } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const demoMutation = useMutation({
    mutationFn: () =>
      api<AuthResponse>("/auth/demo", { method: "POST", body: { timezone: plausibleTimezone() } }),
    onSuccess: (data) => {
      setSession(data);
      toast.success("Welcome to the live demo");
      navigate("/app");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const demoButton = config?.demoEnabled ? (
    <button
      type="button"
      onClick={() => demoMutation.mutate()}
      disabled={demoMutation.isPending}
      className="btn btn-secondary btn-lg"
    >
      {demoMutation.isPending ? <Spinner /> : <Play className="h-4 w-4" aria-hidden="true" />}
      Explore live demo
    </button>
  ) : null;

  return (
    <div className="min-h-screen overflow-x-hidden bg-cream">
      <header className="sticky top-0 z-40 border-b border-line/70 bg-cream/85 backdrop-blur-xl">
        <div className="mx-auto flex h-[68px] max-w-[1200px] items-center justify-between gap-2 px-4 sm:px-7">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Logo />
            <a
              href={X_PROFILE_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Made by moedjaz on X (opens in a new tab)"
              title="Made by moedjaz on X"
              className="group inline-flex shrink-0 items-center gap-1.5 rounded-full bg-night p-1.5 text-[10.5px] font-semibold tracking-[-0.01em] text-mist shadow-soft transition duration-200 hover:-translate-y-0.5 hover:bg-flame hover:text-ink sm:py-1.5 sm:pl-2 sm:pr-2.5 sm:text-[11.5px]"
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/10 text-lime transition group-hover:bg-black/10 group-hover:text-ink">
                <XLogo className="h-2.5 w-2.5" />
              </span>
              <span className="hidden whitespace-nowrap sm:inline">Made by moedjaz</span>
              <ArrowUpRight className="hidden h-3 w-3 text-mist/50 transition group-hover:text-ink sm:block" aria-hidden="true" />
            </a>
          </div>
          <nav className="hidden items-center gap-7 md:flex" aria-label="Main">
            {NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href} className="text-[13.5px] font-medium text-ink/65 transition hover:text-ink">
                {link.label}
              </a>
            ))}
          </nav>
          <div className="hidden items-center gap-2.5 md:flex">
            {user ? (
              <Link to="/app" className="btn btn-primary btn-sm">
                Open dashboard <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn btn-ghost btn-sm">Sign in</Link>
                <Link to="/signup" className="btn btn-primary btn-sm">
                  Start free <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </>
            )}
            <ThemeToggle />
          </div>
          <div className="flex items-center gap-1.5 md:hidden">
            <ThemeToggle />
            <button
              type="button"
              className="rounded-full p-2 text-ink transition hover:bg-ink/5"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {menuOpen ? (
          <div className="border-t border-line bg-paper px-5 pb-5 pt-3 md:hidden">
            <nav className="flex flex-col" aria-label="Mobile">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  className="rounded-xl px-3 py-2.5 text-[14px] font-medium text-ink/75 hover:bg-cream"
                >
                  {link.label}
                </a>
              ))}
            </nav>
            <div className="mt-3 flex flex-col gap-2">
              {user ? (
                <Link to="/app" className="btn btn-primary btn-md w-full">Open dashboard</Link>
              ) : (
                <>
                  <Link to="/signup" className="btn btn-flame btn-md w-full">Start free</Link>
                  <Link to="/login" className="btn btn-secondary btn-md w-full">Sign in</Link>
                </>
              )}
            </div>
          </div>
        ) : null}
      </header>

      <main>
        <section className="relative">
          <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[640px] bg-hero-glow" />
          <div className="mx-auto grid max-w-[1200px] items-center gap-14 px-5 pb-20 pt-14 sm:px-7 sm:pt-20 lg:grid-cols-[1.14fr_0.86fr] lg:gap-10 lg:pb-28 lg:pt-24">
            <div>
              <div className="animate-fade-up inline-flex items-center gap-2 rounded-full border border-line bg-paper/80 py-1.5 pl-2 pr-3.5 text-[12px] font-medium text-ink/75 shadow-soft">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-flame text-ink">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                </span>
                Your AI social media manager for X
              </div>

              <h1 className="animate-fade-up delay-1 mt-6 font-display text-[clamp(2.9rem,6.9vw,5.4rem)] leading-[0.95] tracking-[-0.025em] text-ink">
                Stay visible on X.
                <br />
                Without <span className="italic text-flame-ink">living</span> on X.
              </h1>

              <p className="animate-fade-up delay-2 mt-6 max-w-[500px] text-[17px] leading-[1.65] text-muted sm:text-[18px]">
                Cadence learns your niche and your voice, writes posts that sound like you, and publishes on a rhythm that keeps you top of mind — on autopilot, or with your approval.
              </p>

              <div className="animate-fade-up delay-3 mt-8 flex flex-wrap items-center gap-3">
                {user ? (
                  <Link to="/app" className="btn btn-flame btn-lg">
                    Open your dashboard <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                ) : (
                  <Link to="/signup" className="btn btn-flame btn-lg">
                    Start posting on autopilot <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}
                {!user ? demoButton : null}
              </div>

              <div className="animate-fade-up delay-4 mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] text-muted">
                <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-moss" strokeWidth={2.4} /> No credit card</span>
                <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-moss" strokeWidth={2.4} /> Connect X in under a minute</span>
                <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-moss" strokeWidth={2.4} /> Pause anytime</span>
              </div>
            </div>

            <div className="animate-fade-up delay-2 relative lg:pl-2">
              <HeroPreview />
              <a
                href={X_PROFILE_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Made by moedjaz on X (opens in a new tab)"
                className="group absolute -top-4 left-1 z-20 inline-flex -rotate-[4deg] items-center gap-2 rounded-2xl border border-on-lime/15 bg-lime px-2.5 py-2 text-on-lime shadow-lift transition duration-200 hover:rotate-0 hover:scale-[1.04] sm:left-2 sm:top-12 lg:-left-6"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-night text-lime">
                  <XLogo className="h-3 w-3" />
                </span>
                <span className="leading-none">
                  <span className="block text-[8.5px] font-semibold uppercase tracking-[0.16em] text-on-lime/75">Made by</span>
                  <span className="mt-0.5 block text-[12.5px] font-bold tracking-[-0.01em]">moedjaz</span>
                </span>
                <span className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-night/10 transition group-hover:bg-night group-hover:text-lime">
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </span>
              </a>
            </div>
          </div>
        </section>

        <section className="border-y border-line bg-paper/65">
          <div className="mx-auto grid max-w-[1200px] grid-cols-2 divide-line px-5 sm:px-7 md:grid-cols-4 md:divide-x">
            {[
              { big: "3.5 hrs", small: "Default posting rhythm — tune it from 1 hour to 2 days" },
              { big: "2 modes", small: "Approval required, or full autopilot. Switch whenever" },
              { big: "280", small: "Character guardrails applied to every single draft" },
              { big: "0 dupes", small: "Exact-hash and near-duplicate checks before publishing" },
            ].map((item, index) => (
              <div key={item.big} className={`px-1 py-7 sm:px-6 ${index > 1 ? "border-t border-line md:border-t-0" : ""} ${index % 2 === 1 ? "border-l border-line md:border-l-0" : ""}`}>
                <p className="font-display text-[34px] leading-none tracking-[-0.01em] text-ink">{item.big}</p>
                <p className="mt-2 max-w-[220px] text-[12px] leading-relaxed text-muted">{item.small}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="features" className="scroll-mt-24 py-20 sm:py-28">
          <div className="mx-auto max-w-[1200px] px-5 sm:px-7">
            <div className="max-w-[640px]">
              <p className="eyebrow">Built to sound like you</p>
              <h2 className="mt-3 font-display text-[clamp(2.3rem,5vw,3.7rem)] leading-[1.02] tracking-[-0.02em] text-ink text-balance">
                A ghostwriter that actually knows your beat.
              </h2>
              <p className="mt-4 text-[16px] leading-relaxed text-muted">
                Most AI posting tools spit out the same five templates with your handle attached. Cadence starts with your point of view — then sweats the specifics.
              </p>
            </div>

            <div className="mt-11 grid gap-4 lg:grid-cols-12">
              <div className="card overflow-hidden p-6 sm:p-8 lg:col-span-7">
                <Pill tone="flame" icon={Sparkles}>Voice, not a template</Pill>
                <h3 className="mt-4 font-display text-[31px] leading-tight tracking-[-0.015em] text-ink">
                  The difference is obvious in one sentence.
                </h3>
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-line bg-cream/60 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.13em] text-faint">Generic AI</span>
                      <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-semibold text-danger">Skip</span>
                    </div>
                    <p className="mt-3 text-[13.5px] leading-relaxed text-muted line-through decoration-danger/30">
                      In today's fast-paced world, AI is a game-changer that's revolutionizing the way we work. Let's dive in! 🚀
                    </p>
                  </div>
                  <div className="rounded-2xl border border-ink/15 bg-lime-soft/70 p-4 shadow-soft">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.13em] text-ink/75">Cadence — your voice</span>
                      <span className="rounded-full bg-moss-soft px-2 py-0.5 text-[10px] font-semibold text-moss">On brand</span>
                    </div>
                    <p className="mt-3 text-[13.5px] font-medium leading-relaxed text-ink">
                      A model that is 90% right is still a tool. A workflow that catches the other 10% is a product.
                    </p>
                  </div>
                </div>
                <p className="mt-5 text-[12.5px] leading-relaxed text-muted">
                  Niche, audience, tone, style, personality, intensity and recent posts all shape every draft. Clichés, engagement bait and invented stats are explicitly off-limits.
                </p>
              </div>

              <div className="card flex flex-col justify-between overflow-hidden bg-night p-6 text-mist sm:p-8 lg:col-span-5">
                <div>
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-lime text-on-lime">
                    <Repeat2 className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 font-display text-[31px] leading-tight tracking-[-0.015em]">Two ways to run it.</h3>
                  <p className="mt-3 text-[14px] leading-relaxed text-mist/60">
                    Keep your hands on the wheel, or hand over the keys. Both modes share the same voice, niche and posting rhythm.
                  </p>
                </div>
                <div className="mt-7 space-y-2.5">
                  <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-mist"><Check className="h-4 w-4" /></span>
                    <div>
                      <p className="text-[13px] font-semibold">Approval required</p>
                      <p className="text-[11.5px] text-mist/60">Drafts wait for your nod. Edit first if you like.</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 rounded-2xl bg-lime px-4 py-3 text-on-lime">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-night text-lime"><Sparkles className="h-4 w-4" /></span>
                    <div>
                      <p className="text-[13px] font-semibold">Full autopilot</p>
                      <p className="text-[11.5px] text-on-lime/60">Writes and publishes on schedule. Pause anytime.</p>
                    </div>
                  </div>
                </div>
              </div>

              {FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <div key={feature.title} className="card p-6 sm:p-7 lg:col-span-4">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-flame-soft text-flame-ink">
                      <Icon className="h-[19px] w-[19px]" aria-hidden="true" strokeWidth={1.9} />
                    </span>
                    <h3 className="mt-4 text-[16px] font-semibold tracking-[-0.015em] text-ink">{feature.title}</h3>
                    <p className="mt-2 text-[13.5px] leading-[1.65] text-muted">{feature.copy}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-24 border-y border-line bg-paper/70 py-20 sm:py-28">
          <div className="mx-auto max-w-[1200px] px-5 sm:px-7">
            <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
              <div className="max-w-[560px]">
                <p className="eyebrow">From blank page to posting in minutes</p>
                <h2 className="mt-3 font-display text-[clamp(2.3rem,5vw,3.7rem)] leading-[1.02] tracking-[-0.02em] text-ink">
                  Three steps. Then it just runs.
                </h2>
              </div>
              <p className="max-w-[310px] text-[13.5px] leading-relaxed text-muted">
                No prompts to babysit. No spreadsheets of tweet ideas. Set your brief once and Cadence takes it from there.
              </p>
            </div>

            <div className="mt-12 grid gap-4 md:grid-cols-3">
              {STEPS.map((step, index) => (
                <div key={step.n} className="relative rounded-3xl border border-line bg-cream/60 p-6 sm:p-7">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-[46px] leading-none text-flame-ink">{step.n}</span>
                    {index < STEPS.length - 1 ? (
                      <ArrowRight className="hidden h-4 w-4 text-faint md:block" aria-hidden="true" />
                    ) : (
                      <CircleCheck className="h-5 w-5 text-moss" aria-hidden="true" />
                    )}
                  </div>
                  <h3 className="mt-5 text-[17px] font-semibold tracking-[-0.015em] text-ink">{step.title}</h3>
                  <p className="mt-2 text-[13.5px] leading-[1.65] text-muted">{step.copy}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="modes" className="scroll-mt-24 py-20 sm:py-28">
          <div className="mx-auto max-w-[1200px] px-5 sm:px-7">
            <div className="relative overflow-hidden rounded-[2.5rem] bg-night px-6 py-10 text-mist sm:px-10 sm:py-14 lg:px-14 lg:py-16">
              <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-flame/20 blur-3xl" />
              <div className="pointer-events-none absolute bottom-0 left-1/3 h-56 w-56 rounded-full bg-lime/10 blur-3xl" />
              <div className="relative grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-lime">Your voice. Your rules.</p>
                  <h2 className="mt-4 font-display text-[clamp(2.4rem,5vw,3.9rem)] leading-[0.98] tracking-[-0.02em] text-mist text-balance">
                    You decide how much <span className="italic text-lime">autonomy</span> it gets.
                  </h2>
                  <p className="mt-5 max-w-[420px] text-[15px] leading-[1.7] text-mist/60">
                    Some accounts want a copilot. Some want a ghost. Cadence gives you both, with the same careful writing and the same rhythm underneath.
                  </p>
                  <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-[12.5px] text-mist/55">
                    <span className="inline-flex items-center gap-1.5"><PauseCircle className="h-4 w-4 text-lime" /> Pause in one click</span>
                    <span className="inline-flex items-center gap-1.5"><Clock3 className="h-4 w-4 text-lime" /> 3–4 hour default cadence</span>
                    <span className="inline-flex items-center gap-1.5"><LockKeyhole className="h-4 w-4 text-lime" /> Official X OAuth</span>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-3xl bg-paper p-5 text-ink shadow-lift sm:p-6">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Mode 01</span>
                      <span className="rounded-full bg-warn-soft px-2.5 py-1 text-[10.5px] font-semibold text-warn">Default</span>
                    </div>
                    <h3 className="mt-4 font-display text-[28px] leading-none tracking-[-0.01em]">Approval required</h3>
                    <p className="mt-2.5 text-[13px] leading-relaxed text-muted">For when the words matter — and they're yours.</p>
                    <ul className="mt-5 space-y-3 text-[13px]">
                      {["Cadence writes a fresh draft on schedule", "It waits in your approval queue", "Edit, approve, or reject in a tap", "Approved posts publish right away"].map((line) => (
                        <li key={line} className="flex items-start gap-2.5">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-moss" strokeWidth={2.5} />
                          <span className="text-ink/75">{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-3xl bg-lime p-5 text-on-lime shadow-lift sm:p-6">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-on-lime/75">Mode 02</span>
                      <span className="rounded-full bg-night px-2.5 py-1 text-[10.5px] font-semibold text-lime">Hands-off</span>
                    </div>
                    <h3 className="mt-4 font-display text-[28px] leading-none tracking-[-0.01em]">Full autopilot</h3>
                    <p className="mt-2.5 text-[13px] leading-relaxed text-on-lime/65">For staying consistent without opening the app every day.</p>
                    <ul className="mt-5 space-y-3 text-[13px]">
                      {["Cadence writes a fresh draft on schedule", "Guardrails check length and duplicate risk", "It publishes through the official X API", "You monitor everything and can pause anytime"].map((line) => (
                        <li key={line} className="flex items-start gap-2.5">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-on-lime" strokeWidth={2.5} />
                          <span className="text-on-lime/80">{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="pb-20 sm:pb-28">
          <div className="mx-auto max-w-[1200px] px-5 sm:px-7">
            <div className="grid gap-4 rounded-3xl border border-line bg-paper p-6 sm:grid-cols-3 sm:p-8">
              {[
                { icon: ShieldCheck, title: "Secure by design", copy: "Scrypt-hashed passwords, httpOnly sessions, encrypted X tokens, and one-time OAuth state with PKCE." },
                { icon: FlaskConical, title: "Try before you connect", copy: "When no AI or X keys are configured, a clearly labelled sandbox lets you test the entire loop safely." },
                { icon: Layers, title: "Built to keep running", copy: "Atomic job claiming, retries with backoff, and stale-publish protection mean fewer surprises and no duplicate posts." },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="flex gap-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cream text-ink/75">
                      <Icon className="h-4.5 w-4.5" aria-hidden="true" strokeWidth={1.8} />
                    </span>
                    <div>
                      <h3 className="text-[13.5px] font-semibold text-ink">{item.title}</h3>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{item.copy}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section id="faq" className="scroll-mt-24 border-t border-line bg-paper/60 py-20 sm:py-28">
          <div className="mx-auto grid max-w-[1200px] gap-10 px-5 sm:px-7 lg:grid-cols-[0.75fr_1.25fr]">
            <div>
              <p className="eyebrow">Questions, answered</p>
              <h2 className="mt-3 font-display text-[clamp(2.3rem,4.6vw,3.4rem)] leading-[1.02] tracking-[-0.02em] text-ink">
                The details, before you hand over the keys.
              </h2>
              <p className="mt-4 max-w-[330px] text-[14px] leading-relaxed text-muted">
                Still curious? The live demo is the fastest way to see how Cadence thinks.
              </p>
            </div>
            <div className="space-y-2.5">
              {FAQS.map((faq) => (
                <details key={faq.q} className="group rounded-2xl border border-line bg-paper px-5 py-4 open:shadow-card">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[14.5px] font-semibold tracking-[-0.01em] text-ink [&::-webkit-details-marker]:hidden">
                    {faq.q}
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="mt-3 max-w-[640px] text-[13.5px] leading-[1.7] text-muted">{faq.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="py-20 sm:py-24">
          <div className="mx-auto max-w-[1200px] px-5 sm:px-7">
            <div className="relative overflow-hidden rounded-[2.5rem] border border-line bg-flame px-6 py-12 sm:px-12 sm:py-16">
              <div className="pointer-events-none absolute inset-0 bg-dots opacity-[0.18]" />
              <div className="relative flex flex-col items-start justify-between gap-7 md:flex-row md:items-end">
                <div className="max-w-[640px]">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink">Ready when you are</p>
                  <h2 className="mt-3 font-display text-[clamp(2.5rem,5.5vw,4.4rem)] leading-[0.96] tracking-[-0.025em] text-ink text-balance">
                    Your next post is already half-written.
                  </h2>
                  <p className="mt-4 max-w-[470px] text-[15px] leading-relaxed text-ink">
                    Set your niche and voice in two minutes. Stay visible on X without turning it into a second job.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {user ? (
                    <Link to="/app" className="btn btn-primary btn-lg">
                      Open your dashboard <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  ) : (
                    <>
                      <Link to="/signup" className="btn btn-primary btn-lg">
                        Start free <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                      {config?.demoEnabled ? (
                        <button
                          type="button"
                          onClick={() => demoMutation.mutate()}
                          disabled={demoMutation.isPending}
                          className="btn btn-lg border border-ink/25 bg-transparent text-ink hover:bg-ink/10"
                        >
                          {demoMutation.isPending ? <Spinner /> : <Play className="h-4 w-4" aria-hidden="true" />}
                          Try the demo
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-paper/70">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-5 py-10 sm:px-7 md:flex-row md:items-start md:justify-between">
          <div className="max-w-[280px]">
            <Logo />
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
              An AI content manager for people with something to say — and better things to do than write tweets all day.
            </p>
          </div>
          <div className="flex flex-wrap gap-x-12 gap-y-6 text-[13px]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-faint">Product</p>
              <div className="mt-3 flex flex-col gap-2 text-ink/65">
                <a href="#features" className="hover:text-ink">Features</a>
                <a href="#how-it-works" className="hover:text-ink">How it works</a>
                <a href="#modes" className="hover:text-ink">Two modes</a>
                <a href="#faq" className="hover:text-ink">FAQ</a>
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-faint">Account</p>
              <div className="mt-3 flex flex-col gap-2 text-ink/65">
                <Link to={user ? "/app" : "/login"} className="hover:text-ink">{user ? "Dashboard" : "Sign in"}</Link>
                {!user ? <Link to="/signup" className="hover:text-ink">Create account</Link> : null}
                {!user && config?.demoEnabled ? (
                  <button type="button" onClick={() => demoMutation.mutate()} className="text-left hover:text-ink">Live demo</button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
        <div className="border-t border-line">
          <div className="mx-auto flex max-w-[1200px] flex-col gap-1.5 px-5 py-5 text-[11.5px] text-faint sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <p>© {new Date().getFullYear()} Cadence. Built for people with something to say.</p>
            <p>Independent product. Not affiliated with X Corp.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
