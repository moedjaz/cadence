import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { AiStatus } from "./types";

export function useAiStatus(enabled = true) {
  return useQuery<{ ai: AiStatus }>({
    queryKey: ["ai"],
    queryFn: () => api<{ ai: AiStatus }>("/ai"),
    staleTime: 20_000,
    refetchOnWindowFocus: true,
    enabled,
  });
}

export function useServerClock(serverTime: string | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const offset = serverTime ? new Date(serverTime).getTime() - Date.now() : 0;
    const tick = () => setNow(Date.now() + offset);
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [serverTime]);
  return now;
}

export function useInterval(callback: () => void, delayMs: number | null): void {
  useEffect(() => {
    if (delayMs === null) return;
    const timer = setInterval(callback, delayMs);
    return () => clearInterval(timer);
  }, [callback, delayMs]);
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => (typeof window !== "undefined" ? window.matchMedia(query).matches : false));
  useEffect(() => {
    const mql = window.matchMedia(query);
    const handler = () => setMatches(mql.matches);
    handler();
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, [query]);
  return matches;
}
