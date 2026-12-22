import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, Sparkles } from "lucide-react";
import { Logo, Pill } from "./ui";
import { ThemeToggle } from "./ThemeToggle";

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-cream">
      <aside className="relative hidden min-h-screen w-[46%] max-w-[640px] flex-col justify-between overflow-hidden bg-night p-10 text-mist lg:flex xl:p-14">
        <div className="pointer-events-none absolute inset-0 bg-dots-light opacity-40" />
        <div className="pointer-events-none absolute -right-24 top-1/4 h-80 w-80 rounded-full bg-flame/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-lime/10 blur-3xl" />

        <div className="relative">
          <Logo dark />
        </div>

        <div className="relative my-10 max-w-[490px]">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-lime">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            For people with something to say
          </p>
          <h1 className="mt-6 font-display text-[clamp(3rem,4.8vw,4.4rem)] leading-[0.96] tracking-[-0.02em] text-mist">
            Post like a person.
            <br />
            Show up like a <span className="italic text-lime">machine.</span>
          </h1>
          <p className="mt-5 max-w-[410px] text-[15.5px] leading-[1.7] text-mist/60">
            Cadence turns your niche and point of view into a steady stream of thoughtful posts — written in your voice, published on your rhythm, reviewed whenever you like.
          </p>

          <div className="mt-8 space-y-3">
            {[
              "A ghostwriter brief built around your niche and voice",
              "Approval mode by default — autopilot when you're ready",
              "A scheduler that keeps going while you're offline",
            ].map((line) => (
              <div key={line} className="flex items-start gap-2.5 text-[13.5px] text-mist/75">
                <span className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-lime text-on-lime">
                  <Check className="h-3 w-3" strokeWidth={2.8} aria-hidden="true" />
                </span>
                {line}
              </div>
            ))}
          </div>
        </div>

        <div className="relative">
          <div className="max-w-[430px] rounded-3xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-flame text-[11px] font-bold text-ink">AR</span>
                <div>
                  <p className="text-[12.5px] font-semibold leading-tight">Alex Rivera</p>
                  <p className="text-[10.5px] text-mist/60">@alexbuilds</p>
                </div>
              </div>
              <Pill tone="success" dot>Published</Pill>
            </div>
            <p className="mt-3 text-[13.5px] leading-[1.6] text-mist/90">
              A model that is 90% right is still a tool. A workflow that catches the other 10% is a product.
            </p>
            <p className="mt-3 flex items-center gap-2 text-[11px] text-mist/55">
              <span className="h-1.5 w-1.5 rounded-full bg-lime" /> Cadence is running while you're not.
            </p>
          </div>
          <p className="mt-5 text-[11px] text-mist/55">Official X API · OAuth 2.0 with PKCE · Encrypted tokens</p>
        </div>
      </aside>

      <div className="relative flex min-h-screen flex-1 flex-col">
        <div className="flex items-center justify-between p-5 lg:hidden">
          <Logo />
          <div className="flex items-center gap-2.5">
            <Link to="/" className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted transition hover:text-ink">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Home
            </Link>
            <ThemeToggle />
          </div>
        </div>
        <div className="absolute right-8 top-7 hidden items-center gap-4 lg:flex">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted transition hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to home
          </Link>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8 lg:py-16">
          <div className="w-full max-w-[400px] animate-fade-up">{children}</div>
        </div>
        <p className="px-6 pb-6 text-center text-[11.5px] text-faint">
          © {new Date().getFullYear()} Cadence · Your account, your voice.
        </p>
      </div>
    </div>
  );
}
