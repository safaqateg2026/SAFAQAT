"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

type MarketplaceSession =
  | { state: "loading" | "guest" | "unavailable"; googleEnabled: boolean; enrollmentEnabled: boolean }
  | { state: "google_only"; email: string; googleEnabled: true; enrollmentEnabled: boolean }
  | { state: "member"; role: string; googleEnabled: boolean; enrollmentEnabled: boolean };

type AuthContextValue = MarketplaceSession & { refresh: () => Promise<void> };
const AuthContext = createContext<AuthContextValue | null>(null);

export function MarketplaceAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<MarketplaceSession>({
    state: "loading", googleEnabled: false, enrollmentEnabled: false,
  });

  const refresh = useCallback(async () => {
    const controller = new AbortController();
    try {
      const [configResponse, googleResponse, accountResponse] = await Promise.all([
        fetch("/api/auth/google/config", { cache: "no-store", credentials: "same-origin", signal: controller.signal }),
        fetch("/api/auth/google/browse/status", { cache: "no-store", credentials: "same-origin", signal: controller.signal }),
        fetch("/api/account/session", { cache: "no-store", credentials: "same-origin", signal: controller.signal }),
      ]);
      if (!configResponse.ok) {
        setSession({ state: "unavailable", googleEnabled: false, enrollmentEnabled: false });
        return;
      }
      const config = await configResponse.json();
      const googleEnabled = config.googleSignInEnabled === true;
      const enrollmentEnabled = config.enrollmentEnabled === true;
      if (accountResponse.ok) {
        const account = await accountResponse.json();
        if (typeof account.role === "string" && Number.isFinite(account.expiresAt) && account.expiresAt * 1000 > Date.now()) {
          setSession({ state: "member", role: account.role, googleEnabled, enrollmentEnabled });
          return;
        }
      }
      if (googleResponse.ok) {
        const google = await googleResponse.json();
        if (google.state === "signed_in" && typeof google.email === "string") {
          setSession({ state: "google_only", email: google.email, googleEnabled: true, enrollmentEnabled });
          return;
        }
        if (google.state === "signed_out") {
          setSession({ state: "guest", googleEnabled, enrollmentEnabled });
          return;
        }
      }
      if (accountResponse.status === 401) {
        setSession({ state: "guest", googleEnabled, enrollmentEnabled });
        return;
      }
      setSession({ state: "unavailable", googleEnabled, enrollmentEnabled });
    } catch {
      if (!controller.signal.aborted) {
        setSession(current => current.state === "loading"
          ? { state: "unavailable", googleEnabled: current.googleEnabled, enrollmentEnabled: current.enrollmentEnabled }
          : current);
      }
    }
  }, []);

  useEffect(() => {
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
