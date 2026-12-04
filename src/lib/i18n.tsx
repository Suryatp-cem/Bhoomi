"use client";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Lang } from "@/types";
import { storage } from "./storage";
import en from "@/translations/en";
import hi from "@/translations/hi";
import kn from "@/translations/kn";

export type Dict = typeof en;
const dicts: Record<Lang, Dict> = { en, hi, kn };

type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: Dict;
};

const LanguageContext = createContext<Ctx | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");

  useEffect(() => {
    const saved = storage.getLang();
    if ((saved === "en" || saved === "hi" || saved === "kn") && saved !== "en") {
      const t = setTimeout(() => setLangState(saved as Lang), 0);
      return () => clearTimeout(t);
    }
  }, []);

  React.useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    storage.setLang(l);
  }, []);

  const value = useMemo(() => ({ lang, setLang, t: dicts[lang] }), [lang, setLang]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useI18n outside provider");
  return ctx;
}
