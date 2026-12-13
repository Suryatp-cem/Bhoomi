"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { Brand } from "@/components/Brand";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { useI18n } from "@/lib/i18n";
import { isMobile, normalizeMobileE164, required } from "@/lib/validation";
import { setAuthUser } from "@/lib/demoAuth";
import type { Lang } from "@/types";

export default function RegisterPage() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [f, setF] = useState({ name: "", countryCode: "+91", mobile: "", password: "", village: "", district: "", state: "", preferredLanguage: lang as Lang, smsConsent: true });
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));

  const resolvedMobile = () => {
    const raw = f.mobile.trim();
    if (!raw) return "";
    if (raw.startsWith("+")) return raw;
    return `${f.countryCode}${raw.replace(/\D/g, "")}`;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const err: Record<string, string> = {};
    (["name", "mobile", "password", "village", "district", "state", "preferredLanguage"] as const).forEach((k) => {
      if (!required(f[k])) err[k] = t.common.required;
    });
    const fullMobile = resolvedMobile();
    const normalized = normalizeMobileE164(fullMobile);
    if (!isMobile(fullMobile) || !normalized) err.mobile = t.common.invalidMobile;
    if (f.password.length < 8) err.password = t.common.required;
    setErrors(err);
    if (Object.keys(err).length) return;
    setBusy(true);
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, mobile: normalized }),
      });
      let data: { ok?: boolean; error?: string; farmerId?: number; name?: string } = {};
      try { data = await res.json(); } catch {}
      if (!res.ok || !data.ok) {
        if (data.error === "exists") {
          setErrors({ mobile: (t.register as { exists?: string }).exists || "This mobile number is already registered." });
        } else if (data.error === "mobile") {
          setErrors({ mobile: t.common.invalidMobile });
        } else if (data.error === "password") {
          setErrors({ password: t.common.required });
        } else {
          setFormError(data.error || "Could not save. Please try again.");
        }
        return;
      }
      if (!data.farmerId || !data.name) {
        setFormError("Could not save. Please try again.");
        return;
      }
      sessionStorage.setItem(
        "bhoomi_reg_farmer",
        JSON.stringify({ farmerId: data.farmerId, name: data.name, mobile: f.mobile })
      );
      setAuthUser({ farmerId: data.farmerId, name: data.name, mobile: f.mobile });
      router.push("/farm-registration");
    } catch {
      setFormError("Network/server error. Make sure the BHOOMI app server is running (npm run dev) and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[var(--cream)] px-4 py-8 sm:py-10">
      <div className="pointer-events-none absolute -top-20 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-[var(--leaf)]/10 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 right-0 h-64 w-64 rounded-full bg-[var(--water)]/10 blur-3xl" />
      <div className="relative mx-auto max-w-2xl animate-fade-up">
        <div className="mb-6 flex items-center justify-between">
          <Brand href="/" />
          <LanguageSwitcher onDark={false} />
        </div>
        <div className="card card-hover p-6 sm:p-8">
          <div className="inline-flex items-center rounded-full bg-[var(--leaf-light)] px-3 py-1 text-xs font-extrabold tracking-wide text-[var(--leaf)]">1 / 3</div>
          <h1 className="mt-3 text-2xl font-black text-[var(--forest)] sm:text-3xl">{t.register.title}</h1>
          <p className="mt-1.5 text-sm text-[var(--ink)]/70 leading-relaxed">{t.register.intro}</p>
          <p className="mt-3 rounded-xl border border-[var(--obsidian-border)] bg-[var(--obsidian-card-hi)] p-3 text-xs font-semibold text-[#F2F0E9]">
            {(t.register as { dbNote?: string }).dbNote || "Your details are saved in the BHOOMI database. Password is stored securely (hashed), not as plain text."}
          </p>
          {formError && (
            <p className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700 animate-scale-in">{formError}</p>
          )}
          <form onSubmit={submit} className="mt-6 grid gap-4 sm:grid-cols-2">
            {/* Name */}
            <div className="sm:col-span-2">
              <label className="label">{t.register.name}</label>
              <input className="field" value={f.name} onChange={(e) => set("name", e.target.value)} />
              {errors.name && <p className="err">{errors.name}</p>}
            </div>
            {/* Mobile with country code */}
            <div className="min-w-0 sm:col-span-2 md:col-span-1">
              <label className="label">{t.register.mobile}</label>
              <div className="flex w-full min-w-0 items-center gap-2">
                <select
                  aria-label="Country code"
                  className="field w-24 shrink-0"
                  value={f.countryCode}
                  onChange={(e) => set("countryCode", e.target.value)}
                >
                  <option value="+91">+91</option>
                  <option value="+1">+1</option>
                  <option value="+44">+44</option>
                  <option value="+971">+971</option>
                </select>
                <input
                  className="field min-w-0 flex-1"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="9876543210"
                  value={f.mobile}
                  onChange={(e) => set("mobile", e.target.value)}
                />
              </div>
              {errors.mobile && <p className="err">{errors.mobile}</p>}
            </div>
            {/* Password with show/hide */}
            <div className="min-w-0 sm:col-span-2 md:col-span-1">
              <label className="label">{t.login.password}</label>
              <div className="field field-wrap flex items-center gap-2 py-1 pr-1.5">
                <input
                  className="w-full min-w-0 bg-transparent py-1.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={f.password}
                  onChange={(e) => set("password", e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? t.login.hide : t.login.show}
                  aria-pressed={show}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-bold text-[var(--gold)] hover:bg-[var(--obsidian-card)] transition-colors cursor-pointer"
                >
                  {show ? (
                    <><EyeOff size={16} /><span>{t.login.hide}</span></>
                  ) : (
                    <><Eye size={16} /><span>{t.login.show}</span></>
                  )}
                </button>
              </div>
              {errors.password && <p className="err">{errors.password}</p>}
            </div>
            {/* Village */}
            <div>
              <label className="label">{t.register.village}</label>
              <input className="field" value={f.village} onChange={(e) => set("village", e.target.value)} />
              {errors.village && <p className="err">{errors.village}</p>}
            </div>
            {/* District */}
            <div>
              <label className="label">{t.register.district}</label>
              <input className="field" value={f.district} onChange={(e) => set("district", e.target.value)} />
              {errors.district && <p className="err">{errors.district}</p>}
            </div>
            {/* State */}
            <div>
              <label className="label">{t.register.state}</label>
              <input className="field" value={f.state} onChange={(e) => set("state", e.target.value)} />
              {errors.state && <p className="err">{errors.state}</p>}
            </div>
            {/* Preferred Language */}
            <div>
              <label className="label">{t.register.lang}</label>
              <select className="field" value={f.preferredLanguage} onChange={(e) => set("preferredLanguage", e.target.value as Lang)}>
                <option value="en">English</option>
                <option value="hi">हिन्दी</option>
                <option value="kn">ಕನ್ನಡ</option>
              </select>
            </div>
            {/* SMS Notification Consent */}
            <div className="sm:col-span-2">
              <label className="flex items-start gap-2.5 rounded-xl border border-[var(--forest)]/15 bg-[var(--cream)]/50 p-3 text-xs font-semibold text-[var(--forest)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={f.smsConsent}
                  onChange={(e) => set("smsConsent", e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--forest)]"
                />
                <span>I agree to receive SMS irrigation and soil moisture alerts on my registered mobile number. (You can change this anytime in Profile or Alerts.)</span>
              </label>
            </div>
            {/* Actions */}
            <div className="sm:col-span-2 mt-2 flex flex-wrap gap-3">
              <Link href="/" className="btn-outline">{t.common.back}</Link>
              <button type="submit" disabled={busy} className="btn-primary flex-1 disabled:opacity-60">
                {busy ? "..." : t.common.continue}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
