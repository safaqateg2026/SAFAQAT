"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

type MarketplaceSession =
  | { state: "loading" | "guest" | "unavailable"; nativeEnabled: boolean; registrationEnabled: boolean }
  | { state: "account_only"; email: string; preferredRole: string; nativeEnabled: true; registrationEnabled: boolean }
  | { state: "member"; role: string; nativeEnabled: true; registrationEnabled: boolean };

type AuthContextValue = MarketplaceSession & { refresh: () => Promise<void> };
const AuthContext = createContext<AuthContextValue | null>(null);

export function MarketplaceAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<MarketplaceSession>({
    state: "loading", nativeEnabled: false, registrationEnabled: false,
  });

  const refresh = useCallback(async () => {
    const controller = new AbortController();
    try {
      const [configResponse, statusResponse] = await Promise.all([
        fetch("/api/auth/supabase/config", { cache: "no-store", credentials: "same-origin", signal: controller.signal }),
        fetch("/api/auth/supabase/status", { cache: "no-store", credentials: "same-origin", signal: controller.signal }),
      ]);
      if (!configResponse.ok || !statusResponse.ok) {
        setSession({ state: "unavailable", nativeEnabled: false, registrationEnabled: false });
        return;
      }
      const config = await configResponse.json();
      const status = await statusResponse.json();
      const nativeEnabled = config.enabled === true;
      const registrationEnabled = config.registrationEnabled === true;
      if (status.state === "member" && typeof status.role === "string") {
        setSession({ state: "member", role: status.role, nativeEnabled: true, registrationEnabled });
        return;
      }
      if (status.state === "account_only" && typeof status.email === "string" && typeof status.preferredRole === "string") {
        setSession({ state: "account_only", email: status.email, preferredRole: status.preferredRole, nativeEnabled: true, registrationEnabled });
        return;
      }
      if (status.state === "signed_out") {
        setSession({ state: "guest", nativeEnabled, registrationEnabled });
        return;
      }
      setSession({ state: "unavailable", nativeEnabled, registrationEnabled });
    } catch {
      if (!controller.signal.aborted) setSession(current => current.state === "loading"
        ? { state: "unavailable", nativeEnabled: current.nativeEnabled, registrationEnabled: current.registrationEnabled }
        : current);
    }
  }, []);

  useEffect(() => {
    // Initial session restoration is asynchronous external synchronization.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const recheck = () => { if (document.visibilityState === "visible") void refresh(); };
    const restore = () => { void refresh(); };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("pageshow", restore);
    return () => {
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("pageshow", restore);
    };
  }, [refresh]);

  const value = useMemo(() => ({ ...session, refresh }), [session, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useMarketplaceAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useMarketplaceAuth must be used inside MarketplaceAuthProvider");
  return context;
}
