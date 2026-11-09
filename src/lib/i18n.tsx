"use client";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Lang } from "@/types";
import { storage } from "./storage";
import en from "@/translations/en";
import ml from "@/translations/ml";
import hi from "@/translations/hi";

export type Dict = typeof en;
const dicts: Record<Lang, Dict> = { en, ml, hi };

type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: Dict;
};

const LanguageContext = createContext<Ctx | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ml");

  useEffect(() => {
    const saved = storage.getLang();
    if (saved === "en" || saved === "ml" || saved === "hi") setLangState(saved as Lang);
  }, []);

  useEffect(() => {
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
