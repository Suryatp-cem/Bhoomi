"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, WifiOff } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};
const getOnlineSnapshot = () => (typeof navigator !== "undefined" ? navigator.onLine : true);
const getServerSnapshot = () => true;

export function PwaManager() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const isOnline = useSyncExternalStore(subscribeOnline, getOnlineSnapshot, getServerSnapshot);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((reg) => reg.update().catch(() => undefined))
        .catch(() => {
          // Non-fatal in unsupported/dev environments
        });
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice.catch(() => ({ outcome: "dismissed" as const }));
    if (res.outcome === "accepted") setInstallPrompt(null);
  };

  return (
    <>
      {!isOnline && (
        <div
          role="status"
          className="fixed top-2 left-1/2 z-50 -translate-x-1/2 inline-flex items-center gap-2 rounded-full bg-amber-900 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg"
        >
          <WifiOff className="h-3.5 w-3.5" />
          <span>Offline mode — showing cached farm views</span>
        </div>
      )}
      {installPrompt && (
        <button
          type="button"
          onClick={() => void handleInstall()}
          className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-full bg-[var(--forest,#166534)] px-4 py-2.5 text-xs font-bold text-white shadow-lg ring-2 ring-white hover:bg-emerald-800 sm:bottom-6 sm:left-6"
        >
          <Download className="h-4 w-4" />
          <span>Install BHOOMI App</span>
        </button>
      )}
    </>
  );
}
