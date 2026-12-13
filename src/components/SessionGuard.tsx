"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const SESSION_FLAG_KEY = "bhoomi_session_verified_at";
const SESSION_CACHE_TTL_MS = 5 * 60 * 1000;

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
    const verify = async () => {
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
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void verify();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      cancelled = true;
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [router]);

  if (checking || !ok) {
    return <div className="min-h-screen bg-[var(--cream)]" />;
  }
  return <>{children}</>;
}
