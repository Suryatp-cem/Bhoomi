"use client";
import { useI18n } from "@/lib/i18n";
import type { Lang } from "@/types";

export function LanguageSwitcher({ className = "", onDark = true }: { className?: string; onDark?: boolean }) {
  const { lang, setLang, t } = useI18n();
  return (
    <label className={`inline-flex items-center gap-2 text-sm font-semibold ${className}`}>
      <span className="sr-only">{t.common.language}</span>
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value as Lang)}
        className={`rounded-lg border px-2.5 py-2 text-sm min-h-11 cursor-pointer ${onDark ? "border-white/30 bg-white text-[var(--forest)]" : "border-[var(--forest)]/20 bg-white text-[var(--forest)]"}`}
        aria-label={t.common.language}
      >
        <option value="ml">മലയാളം</option>
        <option value="en">English</option>
        <option value="hi">हिन्दी</option>
      </select>
    </label>
  );
}
