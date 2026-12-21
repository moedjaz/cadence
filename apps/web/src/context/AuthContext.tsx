import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api";
import type { MeResponse, PublicConfig, Settings, User, XAccount } from "../lib/types";

interface AuthContextValue {
  user: User | null;
  settings: Settings | null;
  xAccount: XAccount | null;
  onboardingCompleted: boolean;
  loading: boolean;
  config: PublicConfig | null;
  refresh: () => Promise<MeResponse | null>;
  logout: () => Promise<void>;
  setSession: (data: MeResponse) => void;
  clearSession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const meQuery = useQuery<MeResponse | null>({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api<MeResponse>("/auth/me");
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    retry: false,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });

  const configQuery = useQuery<PublicConfig>({
    queryKey: ["config"],
    queryFn: () => api<PublicConfig>("/config"),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const clearUserQueries = useCallback(() => {
    queryClient.removeQueries({
      predicate: (query) => !["me", "config"].includes(String(query.queryKey[0])),
    });
  }, [queryClient]);

  const setSession = useCallback(
    (data: MeResponse) => {
      clearUserQueries();
      queryClient.setQueryData(["me"], data);
    },
    [clearUserQueries, queryClient],
  );

  const clearSession = useCallback(() => {
    clearUserQueries();
    queryClient.setQueryData(["me"], null);
  }, [clearUserQueries, queryClient]);

  const refresh = useCallback(async () => {
    const result = await meQuery.refetch();
    return result.data ?? null;
  }, [meQuery]);

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      // Clear local state even if the request failed.
    }
    clearSession();
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(() => {
    const data = meQuery.data ?? null;
    return {
      user: data?.user ?? null,
      settings: data?.settings ?? null,
      xAccount: data?.xAccount ?? null,
      onboardingCompleted: Boolean(data?.onboardingCompleted),
      loading: meQuery.isPending,
      config: configQuery.data ?? null,
      refresh,
      logout,
      setSession,
      clearSession,
    };
  }, [meQuery.data, meQuery.isPending, configQuery.data, refresh, logout, setSession, clearSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
