"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clearAuth } from "@/lib/demoAuth";

const SESSION_FLAG_KEY = "bhoomi_session_verified_at";
const LAST_ACTIVITY_KEY = "bhoomi_last_activity";
const SESSION_CACHE_TTL_MS = 5 * 60 * 1000;
const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // Auto-logout after 15 minutes of inactivity

// Client-only module memory flag: stays false on initial SSR/hydration (no mismatch),
// then remains true across client-side route transitions so navigation never flashes a blank screen.
let clientSessionVerifiedAt = 0;

if (typeof window !== "undefined") {
  window.addEventListener("bhoomi-auth-cleared", () => {
    clientSessionVerifiedAt = 0;
  });
}

function isMemorySessionValid(): boolean {
  return clientSessionVerifiedAt > 0 && Date.now() - clientSessionVerifiedAt < SESSION_CACHE_TTL_MS;
}

export function SessionGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ok, setOk] = useState(() => isMemorySessionValid());
  const [checking, setChecking] = useState(() => !isMemorySessionValid());

  useEffect(() => {
    let cancelled = false;

    const performAutoLogout = async () => {
      clientSessionVerifiedAt = 0;
      window.sessionStorage.removeItem(LAST_ACTIVITY_KEY);
      try {
        await fetch("/api/logout", { method: "POST", credentials: "include" });
      } catch {
        // Ignore network errors during auto-logout
      }
      clearAuth();
      if (!cancelled) {
        setOk(false);
        window.location.replace("/login?reason=idle");
      }
    };

    const touchActivity = () => {
      try {
        window.sessionStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
      } catch {
        // Ignore storage errors
      }
    };

    const isIdleTimedOut = (): boolean => {
      try {
        const raw = window.sessionStorage.getItem(LAST_ACTIVITY_KEY);
        if (!raw) return false;
        const ts = Number(raw);
        return Number.isFinite(ts) && Date.now() - ts > IDLE_TIMEOUT_MS;
      } catch {
        return false;
      }
    };

    const verify = async () => {
      if (isIdleTimedOut()) {
        await performAutoLogout();
        return;
      }
      try {
        const res = await fetch("/api/me", { cache: "no-store" });
        if (cancelled) return;
        if (!res.ok) {
          clientSessionVerifiedAt = 0;
          window.sessionStorage.removeItem(SESSION_FLAG_KEY);
          setOk(false);
          router.replace("/login");
        } else {
          const now = Date.now();
          clientSessionVerifiedAt = now;
          window.sessionStorage.setItem(SESSION_FLAG_KEY, String(now));
          touchActivity();
          setOk(true);
        }
      } catch {
        if (cancelled) return;
        clientSessionVerifiedAt = 0;
        window.sessionStorage.removeItem(SESSION_FLAG_KEY);
        setOk(false);
        router.replace("/login");
      } finally {
        if (!cancelled) setChecking(false);
      }
    };

    void verify();

    const activityEvents = ["pointerdown", "keydown", "touchstart", "scroll", "click"] as const;
    for (const ev of activityEvents) {
      window.addEventListener(ev, touchActivity, { passive: true });
    }

    const checkIdle = () => {
      if (isIdleTimedOut()) {
        void performAutoLogout();
      }
    };

    const intervalId = window.setInterval(checkIdle, 15000);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        if (isIdleTimedOut()) {
          void performAutoLogout();
        } else {
          void verify();
        }
      }
    };

    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setOk(false);
        setChecking(true);
        void verify();
      }
    };

    const onAuthCleared = () => {
      clientSessionVerifiedAt = 0;
      setOk(false);
      router.replace("/login");
    };

    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("bhoomi-auth-cleared", onAuthCleared);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      for (const ev of activityEvents) {
        window.removeEventListener(ev, touchActivity);
      }
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("bhoomi-auth-cleared", onAuthCleared);
    };
  }, [router]);

  if (checking || !ok) {
    return <div className="min-h-screen bg-[var(--cream)]" />;
  }
  return <>{children}</>;
}
