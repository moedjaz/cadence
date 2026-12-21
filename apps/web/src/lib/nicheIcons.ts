import {
  Bot,
  Briefcase,
  Cpu,
  FlaskConical,
  HeartPulse,
  Landmark,
  LineChart,
  Megaphone,
  Palette,
  PenLine,
  Rocket,
  Timer,
  type LucideIcon,
} from "lucide-react";

export const NICHE_ICONS: Record<string, LucideIcon> = {
  ai: Bot,
  technology: Cpu,
  business: Briefcase,
  entrepreneurship: Rocket,
  finance: LineChart,
  politics: Landmark,
  health: HeartPulse,
  marketing: Megaphone,
  productivity: Timer,
  science: FlaskConical,
  culture: Palette,
  custom: PenLine,
};

export function nicheIcon(id: string): LucideIcon {
  return NICHE_ICONS[id] ?? PenLine;
}
