"use client";
import { LanguageProvider } from "@/lib/i18n";
import { FarmProvider } from "@/lib/farmContext";
import { PwaManager } from "@/components/PwaManager";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <LanguageProvider>
      <FarmProvider>
        {children}
        <PwaManager />
      </FarmProvider>
    </LanguageProvider>
  );
}
