"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Bell, Download, WifiOff, X } from "lucide-react";

type LivePushBanner = {
  title: string;
  body: string;
  url?: string;
};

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
  const [livePush, setLivePush] = useState<LivePushBanner | null>(null);
  const isOnline = useSyncExternalStore(subscribeOnline, getOnlineSnapshot, getServerSnapshot);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let dismissTimer: number | null = null;
    let lastBannerKey = "";
    let lastBannerAt = 0;

    const showBanner = (p: LivePushBanner) => {
      const title = p.title || "BHOOMI Alert";
      const body = p.body || "";
      const key = `${title}|${body}`;
      const now = Date.now();
      if (key === lastBannerKey && now - lastBannerAt < 5000) return;
      lastBannerKey = key;
      lastBannerAt = now;
      setLivePush({ title, body, url: p.url });
      if (dismissTimer) window.clearTimeout(dismissTimer);
      dismissTimer = window.setTimeout(() => setLivePush(null), 10000);
    };

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type !== "BHOOMI_PUSH_RECEIVED" || !event.data?.payload) return;
      showBanner(event.data.payload as LivePushBanner);
    };

    const onInAppAlert = (event: Event) => {
      const custom = event as CustomEvent<LivePushBanner>;
      if (!custom.detail) return;
      showBanner(custom.detail);
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((reg) => reg.update().catch(() => undefined))
        .catch(() => {
          // Non-fatal in unsupported/dev environments
        });
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("bhoomi-in-app-alert", onInAppAlert);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => {
      if (dismissTimer) window.clearTimeout(dismissTimer);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
      window.removeEventListener("bhoomi-in-app-alert", onInAppAlert);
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
      {livePush && (
        <div
          role="alert"
          className="fixed top-4 right-4 z-[70] max-w-sm rounded-2xl border border-emerald-400/50 bg-[#142a1b] p-4 text-white shadow-2xl"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
              <Bell className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-black text-emerald-200">{livePush.title}</div>
              <p className="mt-1 text-xs text-white/90 break-words">{livePush.body}</p>
            </div>
            <button
              type="button"
              aria-label="Close notification"
              onClick={() => setLivePush(null)}
              className="shrink-0 rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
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
