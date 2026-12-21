import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { ArrowRight, Check, Eye, EyeOff, Play } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "../lib/api";
import { plausibleTimezone } from "../lib/format";
import type { AuthResponse } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { AuthLayout } from "../components/AuthLayout";
import { ErrorNote, Spinner } from "../components/ui";

export function SignupPage() {
  const { setSession, config } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checks = useMemo(
    () => [
      { label: "At least 8 characters", ok: password.length >= 8 },
      { label: "One letter and one number", ok: /[A-Za-z]/.test(password) && /[0-9]/.test(password) },
    ],
    [password],
  );

  const signupMutation = useMutation({
    mutationFn: () =>
      api<AuthResponse>("/auth/signup", {
        method: "POST",
        body: { name: name.trim(), email: email.trim(), password, timezone: plausibleTimezone() },
      }),
    onSuccess: (data) => {
      setSession(data);
      toast.success("Account created. Let's set up your voice.");
      navigate("/onboarding", { replace: true });
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const demoMutation = useMutation({
    mutationFn: () => api<AuthResponse>("/auth/demo", { method: "POST", body: { timezone: plausibleTimezone() } }),
    onSuccess: (data) => {
      setSession(data);
      toast.success("Welcome to the live demo");
      navigate("/app", { replace: true });
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Tell us your name so Cadence knows whose voice to write in.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Enter a valid email address.");
    if (!checks.every((check) => check.ok)) return setError("Your password needs at least 8 characters, including a letter and a number.");
    signupMutation.mutate();
  };

  return (
    <AuthLayout>
      <p className="eyebrow">Start free</p>
      <h1 className="mt-2.5 font-display text-[46px] leading-none tracking-[-0.02em] text-ink">Let's find your voice.</h1>
      <p className="mt-3 text-[14px] leading-relaxed text-muted">Create your account, then tell Cadence what you care about and how you sound. It takes about two minutes.</p>

      <form onSubmit={onSubmit} className="mt-7 space-y-4" noValidate>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <div>
          <label htmlFor="name" className="label">Your name</label>
          <input
            id="name"
            name="name"
            type="text"
            autoComplete="name"
            placeholder="Alex Rivera"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="input"
            maxLength={60}
            required
          />
        </div>
        <div>
          <label htmlFor="email" className="label">Email address</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="input"
            aria-invalid={Boolean(error)}
            required
          />
        </div>
        <div>
          <label htmlFor="password" className="label">Password</label>
          <div className="relative">
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Create a strong password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="input pr-12"
              aria-invalid={Boolean(error)}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-2 text-muted transition hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
            {checks.map((check) => (
              <span key={check.label} className={`inline-flex items-center gap-1.5 text-[11.5px] ${check.ok ? "text-moss" : "text-faint"}`}>
                <span className={`flex h-3.5 w-3.5 items-center justify-center rounded-full ${check.ok ? "bg-moss-soft text-moss" : "border border-line-strong"}`}>
                  {check.ok ? <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden="true" /> : null}
                </span>
                {check.label}
              </span>
            ))}
          </div>
        </div>

        <button type="submit" className="btn btn-primary btn-md w-full" disabled={signupMutation.isPending}>
          {signupMutation.isPending ? <Spinner /> : null}
          Create my account
          {!signupMutation.isPending ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : null}
        </button>
        <p className="text-center text-[11.5px] leading-relaxed text-faint">
          No credit card required. You can pause or disconnect at any time.
        </p>
      </form>

      {config?.demoEnabled ? (
        <>
          <div className="my-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-line" />
            <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-faint">just looking?</span>
            <span className="h-px flex-1 bg-line" />
          </div>
          <button
            type="button"
            onClick={() => {
              setError(null);
              demoMutation.mutate();
            }}
            disabled={demoMutation.isPending}
            className="btn btn-secondary btn-md w-full"
          >
            {demoMutation.isPending ? <Spinner /> : <Play className="h-4 w-4" aria-hidden="true" />}
            Explore the live demo instead
          </button>
        </>
      ) : null}

      <p className="mt-7 text-center text-[13px] text-muted">
        Already have an account?{" "}
        <Link to="/login" className="link-underline font-medium text-ink">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
