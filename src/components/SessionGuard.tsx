"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getAuthUser, clearAuth } from "@/lib/demoAuth";

export function SessionGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ok, setOk] = useState<boolean | null>(null);

  useEffect(() => {
    // Fast check: localStorage flag set on successful login avoids a blank flash
    const cached = getAuthUser();
    if (cached) {
      setOk(true);
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/me", { cache: "no-store" });
        if (cancelled) return;
        if (!res.ok) {
          clearAuth();
          router.replace("/login");
        } else {
          setOk(true);
        }
      } catch {
        if (cancelled) return;
        clearAuth();
        router.replace("/login");
      }
    })();
    return () => { cancelled = true; };
  }, [router]);

  if (ok === null) {
    return <div className="min-h-screen bg-[var(--cream)]" />;
  }
  if (!ok) return <div className="min-h-screen bg-[var(--cream)]" />;
  return <>{children}</>;
}
