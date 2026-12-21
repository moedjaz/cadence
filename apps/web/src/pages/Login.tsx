import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { ArrowRight, Eye, EyeOff, Play } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "../lib/api";
import { plausibleTimezone } from "../lib/format";
import type { AuthResponse } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { AuthLayout } from "../components/AuthLayout";
import { ErrorNote, Spinner } from "../components/ui";

export function LoginPage() {
  const { setSession, config } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const routeAfterAuth = (data: AuthResponse) => {
    setSession(data);
    navigate(data.onboardingCompleted ? "/app" : "/onboarding", { replace: true });
  };

  const loginMutation = useMutation({
    mutationFn: () => api<AuthResponse>("/auth/login", { method: "POST", body: { email, password } }),
    onSuccess: (data) => {
      toast.success(`Welcome back, ${data.user.name.split(" ")[0]}`);
      routeAfterAuth(data);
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
    if (!email.trim() || !password) {
      setError("Enter your email and password to continue.");
      return;
    }
    loginMutation.mutate();
  };

  return (
    <AuthLayout>
      <p className="eyebrow">Welcome back</p>
      <h1 className="mt-2.5 font-display text-[46px] leading-none tracking-[-0.02em] text-ink">Good to see you.</h1>
      <p className="mt-3 text-[14px] leading-relaxed text-muted">Sign in to review your drafts, check your schedule, or see what published while you were away.</p>

      <form onSubmit={onSubmit} className="mt-7 space-y-4" noValidate>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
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
              autoComplete="current-password"
              placeholder="Your password"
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
        </div>

        <button type="submit" className="btn btn-primary btn-md w-full" disabled={loginMutation.isPending}>
          {loginMutation.isPending ? <Spinner /> : null}
          Sign in
          {!loginMutation.isPending ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : null}
        </button>
      </form>

      {config?.demoEnabled ? (
        <>
          <div className="my-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-line" />
            <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-faint">or</span>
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
            Explore the live demo
          </button>
          <p className="mt-2.5 text-center text-[11.5px] leading-relaxed text-faint">
            A pre-filled workspace with a simulated X account. No sign-up needed.
          </p>
        </>
      ) : null}

      <p className="mt-7 text-center text-[13px] text-muted">
        New to Cadence?{" "}
        <Link to="/signup" className="link-underline font-medium text-ink">Create an account</Link>
      </p>
    </AuthLayout>
  );
}
