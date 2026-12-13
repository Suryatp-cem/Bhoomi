"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, Leaf, Sun, Droplet, Sparkles } from "lucide-react";
import { Brand } from "@/components/Brand";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { useI18n } from "@/lib/i18n";
import { isMobile, required } from "@/lib/validation";
import { clearAuth, setAuthUser } from "@/lib/demoAuth";

function RegisteredNotice() {
  const searchParams = useSearchParams();
  const isRegistered = searchParams.get("registered") === "1";
  const reason = searchParams.get("reason");
  if (!isRegistered && reason !== "idle") return null;
  if (reason === "idle") {
    return (
      <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-950/40 p-3 text-sm font-semibold text-amber-200">
        You were logged out automatically after inactivity. Please log in again.
      </p>
    );
  }
  return (
    <p className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-3 text-sm font-semibold text-emerald-200">
      Registration complete! Please log in with your mobile number and password to open your dashboard.
    </p>
  );
}

export default function LoginPage() {
  const { t } = useI18n();
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const mountLogoutAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    clearAuth();
    window.sessionStorage.removeItem("bhoomi_last_activity");
    const controller = new AbortController();
    mountLogoutAbortRef.current = controller;
    fetch("/api/logout", {
      method: "POST",
      credentials: "include",
      signal: controller.signal,
    }).catch(() => undefined);
    return () => {
      controller.abort();
      if (mountLogoutAbortRef.current === controller) {
        mountLogoutAbortRef.current = null;
      }
    };
  }, []);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    mountLogoutAbortRef.current?.abort();
    mountLogoutAbortRef.current = null;
    const err: Record<string, string> = {};
    if (!required(mobile)) err.mobile = t.common.required;
    else if (!isMobile(mobile)) err.mobile = t.common.invalidMobile;
    if (!required(password)) err.password = t.common.required;
    setErrors(err);
    setFormError("");
    if (Object.keys(err).length) return;
    setBusy(true);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile, password }),
      });
      let data: { ok?: boolean; error?: string; farmerId?: number; name?: string; mobile?: string } = {};
      try { data = await res.json(); } catch {}
      if (!res.ok || !data.ok) {
        if (res.status === 429) {
          setFormError(t.login.invalid);
        } else {
          setFormError(
            data.error === "not_found"
              ? t.login.notFound
              : data.error === "invalid"
                ? t.login.invalid
                : "Could not login. Please try again."
          );
        }
        return;
      }
      if (!data.farmerId || !data.name || !data.mobile) {
        setFormError("Could not login. Please try again.");
        return;
      }
      setAuthUser({ farmerId: data.farmerId, name: data.name, mobile: data.mobile });
      window.location.replace("/dashboard");
    } catch {
      setFormError("Network/server error. Make sure the BHOOMI app server is running.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--cream)]">
      <div className="grid min-h-screen lg:grid-cols-2">
        {/* Left panel - hero farm scene */}
        <div className="relative hidden overflow-hidden lg:block">
          <img src="/images/hero-farmer-field.jpg" alt="" className="absolute inset-0 h-full w-full object-cover scale-105" />
          <div className="absolute inset-0 bg-gradient-to-b from-[var(--forest)]/85 via-[var(--forest)]/55 to-[var(--forest)]/40" />
          <div className="absolute inset-0 bg-[url('/images/hero-rural-landscape.jpg')] opacity-10 object-cover w-full h-full" />
          {/* Decorative farm elements */}
          <div className="absolute -top-16 -right-16 h-72 w-72 rounded-full bg-[var(--leaf)]/15 blur-[100px] animate-pulse" />
          <div className="absolute -bottom-16 -left-16 h-64 w-64 rounded-full bg-[var(--water)]/10 blur-[100px] animate-pulse" />
          <div className="absolute top-24 left-1/4 h-48 w-48 rounded-full bg-[var(--leaf)]/10 blur-[60px] animate-float" />
          <div className="relative z-10 flex h-full flex-col justify-between p-12 text-white">
            <div className="animate-fade-in">
              <Brand light href="/" />
            </div>
            <div className="animate-fade-up max-w-lg">
              <div className="inline-flex items-center gap-2 rounded-full bg-[var(--leaf)]/20 px-4 py-2 text-[var(--leaf-light)] font-bold text-xs tracking-wide border border-[var(--leaf)]/30 backdrop-blur-sm">
                <Leaf size={16} />
                <span>Smart Irrigation</span>
              </div>
              <h1 className="mt-5 text-5xl font-black leading-tight xl:text-6xl">{t.login.welcome}</h1>
              <p className="mt-4 max-w-md text-[var(--leaf-light)]/90 text-base leading-relaxed">
                Connect your farm to intelligent irrigation — moisture, weather, and ML-powered recommendations in one place.
              </p>
              <div className="mt-8 flex items-center gap-3">
                <div className="flex items-center gap-2 bg-white/10 px-3 py-2 rounded-lg border border-white/20 backdrop-blur-sm">
                  <Sparkles size={14} className="text-[var(--leaf-light)]" />
                  <span className="text-sm font-semibold">AI-powered predictions</span>
                </div>
                <div className="flex items-center gap-2 bg-white/10 px-3 py-2 rounded-lg border border-white/20 backdrop-blur-sm">
                  <Droplet size={14} className="text-[var(--leaf-light)]" />
                  <span className="text-sm font-semibold">Water-smart scheduling</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right panel - sign-in form */}
        <div className="relative flex items-center justify-center p-4 sm:p-8">
          {/* Decorative background elements */}
          <div className="pointer-events-none absolute top-0 left-1/4 h-72 w-72 rounded-full bg-[var(--leaf)]/8 blur-[120px]" />
          <div className="pointer-events-none absolute top-1/4 left-0 h-80 w-80 rounded-full bg-[var(--forest)]/6 blur-[120px]" />
          <div className="pointer-events-none absolute bottom-0 right-0 h-72 w-72 rounded-full bg-[var(--leaf-light)]/30 blur-[120px]" />
          <div className="pointer-events-none absolute left-0 top-1/3 h-64 w-64 rounded-full bg-[var(--water)]/8 blur-[100px]" />
          <div className="pointer-events-none absolute right-1/3 bottom-1/4 h-56 w-56 rounded-full bg-[var(--soil)]/10 blur-[90px] animate-pulse" />
          {/* Decorative leaf accents in corners */}
          <div className="pointer-events-none absolute top-6 left-6 h-4 w-4 bg-[var(--leaf)] rounded-full opacity-60" />
          <div className="pointer-events-none absolute bottom-6 right-6 h-4 w-4 bg-[var(--leaf)] rounded-full opacity-60" />
          <div className="w-full max-w-md animate-fade-up">
            <div className="mb-6 flex items-center justify-between lg:hidden">
              <Brand href="/" />
              <LanguageSwitcher onDark={false} />
            </div>
            <div className="card p-6 sm:p-8 relative overflow-hidden">
              <div className="absolute top-0 left-0 h-1 w-full bg-gradient-to-r from-[var(--leaf)] via-transparent to-[var(--leaf)]" />
              <div className="absolute top-0 left-0 h-2 w-full bg-[var(--forest)]/40" />
              <div className="pointer-events-none absolute top-0 right-0 h-full w-full bg-gradient-to-br from-transparent via-[var(--leaf)]/5 to-transparent" />
              <div className="relative z-10">
                <div className="hidden justify-end lg:flex">
                  <LanguageSwitcher onDark={false} />
                </div>
              <div className="flex items-center gap-2 mb-2">
                <div className="h-8 w-8 rounded-xl bg-[var(--leaf-light)] flex items-center justify-center">
                  <Leaf size={20} className="text-[var(--leaf)]" />
                </div>
                <div>
                  <h2 className="text-2xl font-black text-[var(--forest)] sm:text-3xl leading-tight">{t.login.title}</h2>
                  <p className="text-sm text-[var(--ink)]/60 font-medium">Sign in to your BHOOMI farm account</p>
                </div>
              </div>
              <Suspense fallback={null}><RegisteredNotice /></Suspense>
              <form onSubmit={onSubmit} className="mt-6 space-y-5">
                {/* Mobile */}
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <label className="label" htmlFor="mobile">{t.login.mobile}</label>
                    <span className="text-red-600 text-xs font-bold">+91</span>
                  </div>
                  <input
                    id="mobile"
                    className="field"
                    inputMode="numeric"
                    autoComplete="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="9876543210"
                    maxLength={10}
                  />
                  {errors.mobile && <p className="err">{errors.mobile}</p>}
                </div>
                {/* Password */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="label" htmlFor="password">{t.login.password}</label>
                  </div>
                  <div className="field field-wrap flex items-center gap-2 py-1 pr-1.5">
                    <input
                      id="password"
                      className="w-full min-w-0 bg-transparent py-1.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                      type={show ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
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
                {/* Form-level error */}
                {formError && (
                  <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700 animate-scale-in">{formError}</p>
                )}
                <button type="submit" disabled={busy} className="btn-primary w-full text-base disabled:opacity-60">
                  {busy ? <><Sun size={18} className="animate-spin" /></> : t.login.submit}
                </button>
              </form>
              <p className="mt-6 text-center text-sm">
                {t.login.newFarmer}
                <Link href="/register" className="font-bold text-[var(--leaf)] hover:text-[var(--forest)] transition-colors ml-1">Create account</Link>
              </p>
              </div>
              {/* /relative z-10 */}
            </div>
            <p className="mt-6 text-center text-xs text-[var(--ink)]/50">
              © BHOOMI Smart Irrigation — Farmer-first irrigation intelligence
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
