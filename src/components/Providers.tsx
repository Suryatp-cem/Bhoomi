"use client";
import { LanguageProvider } from "@/lib/i18n";
import { PwaManager } from "@/components/PwaManager";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <LanguageProvider>
      {children}
      <PwaManager />
    </LanguageProvider>
  );
}
