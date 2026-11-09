"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getAuthUser } from "@/lib/demoAuth";

export function SessionGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (!getAuthUser()?.farmerId) router.replace("/login");
    else setOk(true);
  }, [router]);
  if (!ok) return <div className="min-h-screen grid place-items-center text-[var(--forest)] font-semibold">...</div>;
  return <>{children}</>;
}
