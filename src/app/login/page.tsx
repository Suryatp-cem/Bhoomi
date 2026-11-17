"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { Brand } from "@/components/Brand";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { useI18n } from "@/lib/i18n";
import { isMobile, required } from "@/lib/validation";
import { setAuthUser } from "@/lib/demoAuth";

export default function LoginPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
      router.replace("/dashboard");
    } catch {
      setFormError("Network/server error. Make sure the BHOOMI app server is running.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--cream)]">
      <div className="grid min-h-screen lg:grid-cols-2">
        {/* Left panel - image */}
        <div className="relative hidden overflow-hidden lg:block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/hero-farmer-checking.jpg" alt="" className="absolute inset-0 h-full w-full object-cover scale-105" />
          <div className="absolute inset-0 bg-gradient-to-t from-[var(--forest)]/90 via-[var(--forest)]/45 to-[var(--forest)]/20" />
          <div className="absolute -left-16 -top-16 h-64 w-64 rounded-full bg-[var(--leaf)]/20 blur-3xl animate-float" />
          <div className="relative z-10 flex h-full flex-col justify-between p-10 text-white">
            <div className="animate-fade-in"><Brand light href="/" /></div>
            <div className="animate-fade-up max-w-lg">
              <span className="glass-panel inline-flex rounded-full px-3 py-1 text-xs font-bold tracking-wide">BHOOMI</span>
              <h1 className="mt-4 text-4xl font-black leading-tight xl:text-5xl">{t.login.welcome}</h1>
              <p className="mt-3 max-w-md text-green-50/95 text-base leading-relaxed">
                {(t.login as { dbAuth?: string }).dbAuth || "Login checks your mobile number and password from the BHOOMI database."}
              </p>
            </div>
          </div>
        </div>

        {/* Right panel - form */}
        <div className="relative flex items-center justify-center p-4 sm:p-8">
          <div className="pointer-events-none absolute right-0 top-10 h-48 w-48 rounded-full bg-[var(--leaf)]/10 blur-3xl" />
          <div className="pointer-events-none absolute bottom-10 left-0 h-40 w-40 rounded-full bg-[var(--water)]/10 blur-3xl" />
          <div className="w-full max-w-md animate-fade-up">
            {/* Mobile brand + language */}
            <div className="mb-6 flex items-center justify-between lg:hidden">
              <Brand href="/" />
              <LanguageSwitcher onDark={false} />
            </div>
            <div className="card card-hover p-6 sm:p-8">
              <div className="hidden justify-end lg:flex">
                <LanguageSwitcher onDark={false} />
              </div>
              <h2 className="mt-2 text-2xl font-black text-[var(--forest)] sm:text-3xl">{t.login.title}</h2>
              <p className="mt-1.5 text-sm text-[var(--ink)]/70 leading-relaxed">
                {(t.login as { dbAuth?: string }).dbAuth || "Login uses the password you set during registration."}
              </p>
              <form onSubmit={onSubmit} className="mt-6 space-y-4">
                {/* Mobile */}
                <div>
                  <label className="label" htmlFor="mobile">{t.login.mobile}</label>
                  <input
                    id="mobile"
                    className="field"
                    inputMode="numeric"
                    autoComplete="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="9876543210"
                  />
                  {errors.mobile && <p className="err">{errors.mobile}</p>}
                </div>
                {/* Password */}
                <div>
                  <label className="label" htmlFor="password">{t.login.password}</label>
                  <div className="relative">
                    <input
                      id="password"
                      className="field pr-24"
                      type={show ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShow((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 z-10 inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-bold text-[var(--forest)] hover:bg-[var(--leaf-light)] transition-colors"
                    >
                      {show ? (
                        <><EyeOff size={16} />{t.login.hide}</>
                      ) : (
                        <><Eye size={16} />{t.login.show}</>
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
                  {busy ? "..." : t.login.submit}
                </button>
              </form>
              <p className="mt-5 text-center text-sm">
                <Link href="/register" className="font-bold text-[var(--leaf)] hover:text-[var(--forest)] transition-colors">{t.login.newFarmer}</Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
