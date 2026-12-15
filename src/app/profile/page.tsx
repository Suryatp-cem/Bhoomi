"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";

type Me = {
  farmer?: {
    name?: string;
    mobile?: string;
    village?: string;
    district?: string;
    state?: string;
    preferred_language?: string;
  } | null;
};

export default function ProfilePage() {
  return (
    <SessionGuard>
      <Page />
    </SessionGuard>
  );
}

function Page() {
  const [data, setData] = useState<Me | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/me", { cache: "no-store" }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as Me | null;
    setData(j);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const farmer = data?.farmer;
  const address = [farmer?.village, farmer?.district, farmer?.state].filter(Boolean).join(", ");
  const lang =
    farmer?.preferred_language === "hi"
      ? "हिन्दी"
      : farmer?.preferred_language === "kn"
        ? "ಕನ್ನಡ"
        : farmer?.preferred_language === "en"
          ? "English"
          : farmer?.preferred_language || "–";

  return (
    <AppShell>
      <div className="space-y-6 max-w-2xl">
        <div className="card p-6">
          <h2 className="text-xl font-black text-[var(--forest)]">Farmer details</h2>
          {!farmer ? (
            <p className="mt-3 text-sm">Loading...</p>
          ) : (
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              {([
                ["Farmer name", farmer.name || "–"],
                ["Mobile number", farmer.mobile || "–"],
                ["Village", farmer.village || "–"],
                ["District", farmer.district || "–"],
                ["State", farmer.state || "–"],
                ["Address", address || "–"],
                ["Preferred language", lang],
              ] as [string, string][]).map(([k, v]) => (
                <div key={k} className="rounded-xl bg-[var(--cream)] p-4">
                  <dt className="font-bold text-[var(--forest)]">{k}</dt>
                  <dd className="mt-1 text-[var(--ink)]/85">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </AppShell>
  );
}
