import { Moon, Sun } from "lucide-react";
import { cx } from "../lib/format";
import { useTheme } from "../theme";

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === "dark";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      data-theme-toggle
      onClick={toggleTheme}
      className={cx(
        "relative inline-flex h-9 w-[62px] shrink-0 items-center justify-between rounded-full border border-line-strong bg-paper px-2.5 text-muted shadow-soft transition-colors duration-200 hover:border-ink/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30 focus-visible:ring-offset-2 focus-visible:ring-offset-cream",
        className,
      )}
    >
      <Sun className={cx("h-3.5 w-3.5 transition-colors", dark ? "opacity-45" : "opacity-0")} aria-hidden="true" />
      <Moon className={cx("h-3.5 w-3.5 transition-colors", dark ? "opacity-0" : "opacity-45")} aria-hidden="true" />
      <span
        aria-hidden="true"
        className={cx(
          "absolute left-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-fg shadow-sm transition-transform duration-200",
          dark ? "translate-x-[26px]" : "translate-x-0",
        )}
      >
        {dark ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
      </span>
    </button>
  );
}
