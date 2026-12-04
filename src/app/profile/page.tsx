"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, AlertTriangle, MessageSquare, ShieldCheck } from "lucide-react";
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
    mobile_verified?: boolean;
    mobile_verified_at?: string | null;
    sms_opt_in?: boolean;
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
  const [mobileInput, setMobileInput] = useState("");
  const [smsOptIn, setSmsOptIn] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/me", { cache: "no-store" }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as Me | null;
    setData(j);
    if (j?.farmer?.mobile) setMobileInput(j.farmer.mobile);
    setSmsOptIn(Boolean(j?.farmer?.sms_opt_in));
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const savePhone = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/profile/phone", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile: mobileInput, smsOptIn }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) {
        setErrorMsg(j?.error || "Could not update phone settings.");
      } else {
        setStatusMsg("Mobile number and SMS consent updated.");
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const sendOtp = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/profile/phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_code" }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) {
        setErrorMsg(j?.error || "Could not send verification SMS.");
      } else {
        setStatusMsg(j?.message || "Verification code sent via SMS.");
      }
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/profile/phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify_code", code: otpCode }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) {
        setErrorMsg(j?.error || "Code verification failed.");
      } else {
        setOtpCode("");
        setStatusMsg("Mobile number verified for SMS alerts!");
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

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

        {farmer && (
          <div className="card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-[var(--forest)]" />
                <h3 className="text-lg font-black text-[var(--forest)]">SMS Mobile Verification &amp; Consent</h3>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                  farmer.mobile_verified ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{farmer.mobile_verified ? "Verified" : "Unverified"}</span>
              </span>
            </div>

            {statusMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{statusMsg}</span>
              </div>
            )}
            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="space-y-3 text-sm">
              <label className="block text-xs font-bold text-[var(--forest)]">
                Mobile Number (with country code, e.g. +919876543210)
                <input
                  type="tel"
                  className="field mt-1"
                  value={mobileInput}
                  onChange={(e) => setMobileInput(e.target.value)}
                  placeholder="+919876543210"
                />
              </label>

              <label className="flex items-start gap-2.5 rounded-xl border border-[var(--forest)]/15 bg-[var(--cream)]/50 p-3 text-xs font-semibold text-[var(--forest)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={smsOptIn}
                  onChange={(e) => setSmsOptIn(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--forest)]"
                />
                <span>I consent to receive SMS irrigation alerts from BHOOMI on my registered mobile number.</span>
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void savePhone()}
                  className="btn-primary min-h-11 px-4 py-2 text-sm disabled:opacity-50"
                >
                  Save Phone &amp; Consent
                </button>
                {!farmer.mobile_verified && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendOtp()}
                    className="btn-outline min-h-11 px-4 py-2 text-sm disabled:opacity-50"
                  >
                    Send Verification Code (SMS)
                  </button>
                )}
                <Link href="/alerts" className="btn-outline min-h-11 inline-flex items-center px-4 py-2 text-sm">
                  Open Alert Settings →
                </Link>
              </div>

              {!farmer.mobile_verified && (
                <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-[var(--forest)]/10">
                  <label className="flex-1 min-w-44 text-xs font-bold text-[var(--forest)]">
                    Enter 6-digit SMS verification code
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      className="field mt-1"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy || otpCode.trim().length < 6}
                    onClick={() => void verifyOtp()}
                    className="btn-primary min-h-11 px-4 py-2 text-sm disabled:opacity-50"
                  >
                    Verify Code
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
