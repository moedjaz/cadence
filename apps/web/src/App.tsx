import { useEffect } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "./context/AuthContext";
import { AppShell } from "./components/AppShell";
import { BrandMark } from "./components/ui";
import { ContentPage } from "./pages/Content";
import { LandingPage } from "./pages/Landing";
import { LoginPage } from "./pages/Login";
import { NotFoundPage } from "./pages/NotFound";
import { OnboardingPage } from "./pages/Onboarding";
import { OverviewPage } from "./pages/Overview";
import { SchedulePage } from "./pages/Schedule";
import { SettingsPage } from "./pages/Settings";
import { SignupPage } from "./pages/Signup";

function FullPageLoader({ label = "Loading your workspace…" }: { label?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-cream">
      <BrandMark className="h-11 w-11 animate-pulse" />
      <div className="flex items-center gap-2 text-[13px] text-muted">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {label}
      </div>
    </div>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [pathname]);
  return null;
}

function PublicOnly({ children }: { children: React.ReactNode }) {
  const { user, onboardingCompleted, loading } = useAuth();
  if (loading) return <FullPageLoader />;
  if (user) return <Navigate to={onboardingCompleted ? "/app" : "/onboarding"} replace />;
  return <>{children}</>;
}

function OnboardingGate() {
  const { user, onboardingCompleted, loading } = useAuth();
  if (loading) return <FullPageLoader label="Loading your setup…" />;
  if (!user) return <Navigate to="/login" replace />;
  if (onboardingCompleted) return <Navigate to="/app" replace />;
  return <OnboardingPage />;
}

function AppGate() {
  const { user, onboardingCompleted, loading } = useAuth();
  if (loading) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (!onboardingCompleted) return <Navigate to="/onboarding" replace />;
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
        <Route path="/signup" element={<PublicOnly><SignupPage /></PublicOnly>} />
        <Route path="/onboarding" element={<OnboardingGate />} />
        <Route path="/app" element={<AppGate />}>
          <Route index element={<OverviewPage />} />
          <Route path="content" element={<ContentPage />} />
          <Route path="schedule" element={<SchedulePage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}
