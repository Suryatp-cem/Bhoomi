"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function SessionGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ok, setOk] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/me", { cache: "no-store" });
        if (cancelled) return;
        if (!res.ok) {
          router.replace("/login");
        } else {
          setOk(true);
        }
      } catch {
        if (cancelled) return;
        router.replace("/login");
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => { cancelled = true; };
  }, [router]);

  if (checking) {
    return <div className="min-h-screen bg-[var(--cream)]" />;
  }
  if (!ok) return <div className="min-h-screen bg-[var(--cream)]" />;
  return <>{children}</>;
}
