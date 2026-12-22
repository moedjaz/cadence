import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { BrandMark } from "../components/ui";
import { ThemeToggle } from "../components/ThemeToggle";

export function NotFoundPage() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-cream px-6 text-center">
      <div className="absolute right-5 top-5">
        <ThemeToggle />
      </div>
      <BrandMark className="h-11 w-11" />
      <p className="eyebrow mt-6">404 · Off beat</p>
      <h1 className="mt-3 font-display text-[clamp(2.8rem,7vw,4.8rem)] leading-[0.96] tracking-[-0.025em] text-ink">
        This page missed its cue.
      </h1>
      <p className="mt-4 max-w-md text-[14px] leading-relaxed text-muted">
        The page you're looking for doesn't exist, moved, or is taking a brief pause. Let's get you back to the rhythm.
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-2.5">
        <Link to="/" className="btn btn-primary btn-md"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back home</Link>
        <Link to="/app" className="btn btn-secondary btn-md">Open dashboard</Link>
      </div>
    </div>
  );
}
