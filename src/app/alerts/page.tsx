"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  History,
  Link2,
  Mail,
  RefreshCw,
  Send,
  Sliders,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { FieldReportActions } from "@/components/FieldReportActions";
import { useActiveFarm } from "@/lib/farmContext";
import {
  DeliveryHistoryTable,
  TelegramDeliveryChannelBox,
  TelegramStatusOverviewCard,
} from "@/components/AlertsSmsSections";
import { useI18n } from "@/lib/i18n";
import {
  explainTelegramErrorReason,
  formatDeliveryStatusLabel,
  isNotificationSuccessStatus,
  notificationStatusBadgeClass,
  type TelegramStatusSummary,
} from "@/lib/smsUi";

type AlertSettings = {
  moisture_low_threshold: number;
  moisture_high_threshold: number;
  heat_stress_temp_c: number;
  rain_skip_mm: number;
  ml_confidence_min: number;
  sensor_stale_hours: number;
  push_enabled: boolean;
  telegram_enabled: boolean;
  telegram_chat_id_masked?: string | null;
  email_enabled: boolean;
  supervisor_email: string | null;
};

type PushStatusInfo = {
  configured: boolean;
  state: "working" | "not_configured" | "failed";
  subscriptionCount: number;
  lastHttpStatus: number | null;
  error: string | null;
};

type TelegramStatusInfo = TelegramStatusSummary;

type EmailStatusInfo = {
  configured: boolean;
  state: "connected" | "not_configured" | "failed";
  providerLabel: string;
  fromEmailMasked: string | null;
  error: string | null;
};

type FieldSnapshot = {
  soilMoisture: number | null;
  airTemperature: number | null;
  forecastRainMm: number | null;
  sensorRecordedAt: string | null;
  mlIrrigationRequired: boolean | null;
  mlConfidence: number | null;
  recommendedLitres: number | null;
  recommendedMm: number | null;
  mlPredictedAt: string | null;
};

type DeliveryLog = {
  id: number;
  farm_record_id: number | null;
  channel: string;
  alert_code: string;
  severity: string;
  recipient: string | null;
  message: string;
  status: string;
  delivery_status: string | null;
  twilio_sid?: string | null;
  telegram_message_id?: number | null;
  http_status: number | null;
  provider_response: string | null;
  created_at: string;
};

type ActiveAlertRow = {
  alert_code: string;
  severity: string;
  first_triggered_at: string;
  last_sent_at: string | null;
  last_message: string | null;
};

type ResolvedAlertRow = ActiveAlertRow & {
  resolved_at: string;
};

type PendingTestMode = "test_push" | "test_telegram" | "test_email";

const COPY = {
  en: {
    title: "Alerts & Notifications",
    subtitle: "Monitor field alerts, Telegram connection, channels, and delivery logs per farm.",
    statusTitle: "Notification Channel Status",
    activeTitle: "Active Field Alerts",
    evaluateBtn: "Evaluate Latest Field Data",
    evaluating: "Evaluating…",
    noActiveAlerts: "No active unresolved alerts for this farm.",
    viewResolved: "View Resolved Alerts",
    hideResolved: "Hide Resolved Alerts",
    contactTitle: "Telegram Account Connection",
    thresholdsTitle: "Alert Settings & Thresholds",
    channelsTitle: "Delivery Channel Settings",
    testTitle: "Test Notifications",
    historyTitle: "Recent Delivery History",
    saveBtn: "Save Settings",
    saving: "Saving…",
    savedOk: "Alert thresholds and channel preferences saved.",
    viewAllHistory: "View All History",
    showLatest5: "Show Latest 5",
    noHistory: "No delivery attempts matching these filters.",
    lowMoisture: "Low Soil Moisture (%)",
    highMoisture: "Excess Soil Moisture (%)",
    heatTemp: "Heat Stress Temp (°C)",
    rainSkip: "Rain Delay Threshold (mm)",
    mlConf: "Min ML Confidence (%)",
    sensorStaleHours: "Sensor Stale / Offline Limit (hrs)",
  },
  hi: {
    title: "अलर्ट और सूचनाएँ",
    subtitle: "प्रत्येक खेत के सक्रिय अलर्ट, संपर्क प्राथमिकताएँ, चैनल और डिलीवरी लॉग देखें।",
    statusTitle: "सूचना चैनल स्थिति",
    activeTitle: "सक्रिय खेत अलर्ट",
    evaluateBtn: "ताज़ा डेटा जांचें",
    evaluating: "जांच हो रही है…",
    noActiveAlerts: "इस खेत के लिए कोई सक्रिय अलर्ट नहीं है।",
    viewResolved: "सुलझे हुए अलर्ट देखें",
    hideResolved: "सुलझे हुए अलर्ट छिपाएँ",
    contactTitle: "किसान संपर्क सेटिंग्स",
    thresholdsTitle: "अलर्ट सीमाएँ और नियम",
    channelsTitle: "डिलीवरी चैनल सेटिंग्स",
    testTitle: "टेस्ट सूचना भेजें",
    historyTitle: "हालिया डिलीवरी इतिहास",
    saveBtn: "सेटिंग्स सहेजें",
    saving: "सहेजा जा रहा है…",
    savedOk: "अलर्ट नियम और चैनल सहेजे गए।",
    viewAllHistory: "पूरा इतिहास देखें",
    showLatest5: "केवल 5 दिखाएँ",
    noHistory: "फ़िल्टर से मेल खाने वाला कोई लॉग नहीं मिला।",
    lowMoisture: "कम मिट्टी नमी (%)",
    highMoisture: "अधिक मिट्टी नमी (%)",
    heatTemp: "गर्मी सीमा (°C)",
    rainSkip: "बारिश स्थगन सीमा (mm)",
    mlConf: "न्यूनतम ML विश्वास (%)",
    sensorStaleHours: "सेंसर निष्क्रिय / ऑफ़लाइन सीमा (घंटे)",
  },
  kn: {
    title: "ಎಚ್ಚರಿಕೆಗಳು ಮತ್ತು ಅಧಿಸೂಚನೆಗಳು",
    subtitle: "ಪ್ರತಿ ಕ್ಷೇತ್ರದ ಸಕ್ರಿಯ ಎಚ್ಚರಿಕೆಗಳು, ಸಂಪರ್ಕ ವಿವರಗಳು ಮತ್ತು ವಿತರಣಾ ದಾಖಲೆಗಳನ್ನು ನೋಡಿ.",
    statusTitle: "ಅಧಿಸೂಚನೆ ಚಾನಲ್ ಸ್ಥಿತಿ",
    activeTitle: "ಸಕ್ರಿಯ ಕ್ಷೇತ್ರ ಎಚ್ಚರಿಕೆಗಳು",
    evaluateBtn: "ಇತ್ತೀಚಿನ ಡೇಟಾ ಪರಿಶೀಲಿಸಿ",
    evaluating: "ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ…",
    noActiveAlerts: "ಈ ಕ್ಷೇತ್ರಕ್ಕೆ ಯಾವುದೇ ಸಕ್ರಿಯ ಎಚ್ಚರಿಕೆಗಳಿಲ್ಲ.",
    viewResolved: "ಪರಿಹಾರವಾದ ಎಚ್ಚರಿಕೆಗಳು",
    hideResolved: "ಪರಿಹಾರವಾದವುಗಳನ್ನು ಮರೆಮಾಡಿ",
    contactTitle: "ರೈತ ಸಂಪರ್ಕ ಸೆಟ್ಟಿಂಗ್‌ಗಳು",
    thresholdsTitle: "ಎಚ್ಚರಿಕೆ ಮಿತಿಗಳು",
    channelsTitle: "ವಿತರಣಾ ಚಾನಲ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳು",
    testTitle: "ಪರೀಕ್ಷಾ ಅಧಿಸೂಚನೆಗಳು",
    historyTitle: "ಇತ್ತೀಚಿನ ವಿತರಣಾ ಇತಿಹಾಸ",
    saveBtn: "ಸೆಟ್ಟಿಂಗ್‌ಗಳನ್ನು ಉಳಿಸಿ",
    saving: "ಉಳಿಸಲಾಗುತ್ತಿದೆ…",
    savedOk: "ಎಚ್ಚರಿಕೆ ಮಿತಿಗಳು ಮತ್ತು ಚಾನಲ್‌ಗಳನ್ನು ಉಳಿಸಲಾಗಿದೆ.",
    viewAllHistory: "ಎಲ್ಲಾ ಇತಿಹಾಸ ನೋಡಿ",
    showLatest5: "ಇತ್ತೀಚಿನ 5 ತೋರಿಸಿ",
    noHistory: "ಈ ಫಿಲ್ಟರ್‌ಗಳಿಗೆ ಯಾವುದೇ ದಾಖಲೆಗಳಿಲ್ಲ.",
    lowMoisture: "ಕಡಿಮೆ ಮಣ್ಣಿನ ತೇವಾಂಶ (%)",
    highMoisture: "ಹೆಚ್ಚಿನ ಮಣ್ಣಿನ ತೇವಾಂಶ (%)",
    heatTemp: "ಶಾಖದ ಮಿತಿ (°C)",
    rainSkip: "ಮಳೆ ವಿಳಂಬ ಮಿತಿ (mm)",
    mlConf: "ಕನಿಷ್ಠ ML ವಿಶ್ವಾಸ (%)",
    sensorStaleHours: "ಸೆನ್ಸರ್ ನಿಷ್ಕ್ರಿಯ / ಆಫ್‌ಲೈನ್ ಮಿತಿ (ಗಂಟೆಗಳು)",
  },
} as const;

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

function arrayBufferToBase64Url(buf: ArrayBuffer | null | undefined): string {
  if (!buf) return "";
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return window.btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function formatAlertCodeLabel(code: string) {
  switch (code) {
    case "low_moisture": return "Low Soil Moisture";
    case "high_moisture": return "Excess Soil Moisture";
    case "heat_stress": return "Heat Stress";
    case "rain_skip": return "Rain Forecast Delay";
    case "ml_irrigation_needed": return "ML Irrigation Prediction";
    case "low_water_availability": return "Low Water Availability";
    case "sensor_failure": return "Sensor Failure";
    case "test_push": return "Test Push";
    case "test_telegram": return "Test Telegram";
    case "test_sms": return "Test SMS (Legacy)";
    case "test_email": return "Test Email";
    case "test_alert": return "Test Alert";
    default: return code.replace(/_/g, " ");
  }
}

export default function AlertsPage() {
  return (
    <SessionGuard>
      <AlertsInner />
    </SessionGuard>
  );
}

function AlertsInner() {
  const { lang } = useI18n();
  const c = COPY[lang] ?? COPY.en;
  const { selectedFarmId: rawFarmId, selectedFarm } = useActiveFarm();
  const selectedFarmId: number | "" = rawFarmId ?? "";

  const [settings, setSettings] = useState<AlertSettings>({
    moisture_low_threshold: 25,
    moisture_high_threshold: 80,
    heat_stress_temp_c: 38,
    rain_skip_mm: 5,
    ml_confidence_min: 0.6,
    sensor_stale_hours: 6,
    push_enabled: true,
    telegram_enabled: false,
    telegram_chat_id_masked: null,
    email_enabled: false,
    supervisor_email: "",
  });

  const [pushStatus, setPushStatus] = useState<PushStatusInfo>({
    configured: false,
    state: "not_configured",
    subscriptionCount: 0,
    lastHttpStatus: null,
    error: null,
  });

  const [telegramStatus, setTelegramStatus] = useState<TelegramStatusInfo>({
    configured: false,
    botUsername: "BhoomiFarmAlertsBot",
    botDeepLink: "https://t.me/BhoomiFarmAlertsBot",
    linked: false,
    chatIdMasked: null,
    telegramUsername: null,
    telegramFirstName: null,
    connectedAt: null,
    notificationsEnabled: true,
    state: "not_configured",
    lastDeliveryStatus: null,
    error: null,
  });
  const [tgConnecting, setTgConnecting] = useState(false);
  const [tgCheckingLink, setTgCheckingLink] = useState(false);
  const [tgPendingDeepLink, setTgPendingDeepLink] = useState<string | null>(null);

  const [emailStatus, setEmailStatus] = useState<EmailStatusInfo>({
    configured: false,
    state: "not_configured",
    providerLabel: "Not Configured",
    fromEmailMasked: null,
    error: null,
  });

  const [fieldSnapshot, setFieldSnapshot] = useState<FieldSnapshot | null>(null);
  const [activeAlerts, setActiveAlerts] = useState<ActiveAlertRow[]>([]);
  const [resolvedAlerts, setResolvedAlerts] = useState<ResolvedAlertRow[]>([]);
  const [showResolved, setShowResolved] = useState(false);

  const [logs, setLogs] = useState<DeliveryLog[]>([]);
  const [showAllLogs, setShowAllLogs] = useState(false);
  const [channelFilter, setChannelFilter] = useState<"all" | "push" | "telegram" | "email">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "success" | "failed">("all");
  const [expandedLogId, setExpandedLogId] = useState<number | null>(null);

  const [thresholdsOpen, setThresholdsOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingTestMode | null>(null);
  const [resolvingAlerts, setResolvingAlerts] = useState<Set<string>>(new Set());

  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [needsResubscribe, setNeedsResubscribe] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [vapidError, setVapidError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadFieldData = useCallback(async (farmId: number) => {
    const [setRes, logRes] = await Promise.all([
      fetch(`/api/notifications/settings?farmRecordId=${farmId}`, { cache: "no-store" }),
      fetch(`/api/notifications/dispatch?farmRecordId=${farmId}&limit=50`, { cache: "no-store" }),
    ]);
    const sj = await setRes.json().catch(() => ({}));
    const lj = await logRes.json().catch(() => ({}));
    if (sj?.ok && sj.settings) {
      setSettings({
        ...sj.settings,
        telegram_enabled: Boolean(sj.settings.telegram_enabled),
        supervisor_email: sj.settings.supervisor_email ?? "",
      });
    }
    if (sj?.pushStatus) setPushStatus(sj.pushStatus);
    if (sj?.telegramStatus) {
      setTelegramStatus(sj.telegramStatus);
      if (sj.telegramStatus.linked) setTgPendingDeepLink(null);
    }
    if (sj?.emailStatus) setEmailStatus(sj.emailStatus);
    if (lj?.ok && Array.isArray(lj.logs)) setLogs(lj.logs);
    if (lj?.ok && Array.isArray(lj.activeAlerts)) setActiveAlerts(lj.activeAlerts);
    if (lj?.ok && Array.isArray(lj.resolvedAlerts)) setResolvedAlerts(lj.resolvedAlerts);
    if (lj?.ok) setFieldSnapshot(lj.fieldSnapshot ?? null);
  }, []);

  const loadPushStatus = useCallback(async () => {
    const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window;
    setPushSupported(supported);
    const res = await fetch("/api/notifications/push-subscribe", { cache: "no-store" });
    const j = await res.json().catch(() => ({}));
    if (j?.vapidPublicKey) setVapidPublicKey(j.vapidPublicKey);
    setVapidError(typeof j?.vapidError === "string" ? j.vapidError : null);

    if (supported) {
      const reg =
        (await navigator.serviceWorker.getRegistration("/").catch(() => null)) ??
        (await navigator.serviceWorker.getRegistration().catch(() => null));
      const sub = await reg?.pushManager?.getSubscription().catch(() => null);
      const subKey = sub ? arrayBufferToBase64Url(sub.options?.applicationServerKey) : "";
      const keyMismatch = Boolean(sub && j?.vapidPublicKey && subKey && subKey !== j.vapidPublicKey);
      setNeedsResubscribe(keyMismatch);
      setPushSubscribed(Boolean(sub));

      // If browser holds a valid matching subscription that isn't saved for the current farmer yet, sync it cleanly.
      if (sub && !keyMismatch && (j?.subscriptionCount ?? 0) === 0) {
        const syncRes = await fetch("/api/notifications/push-subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sub.toJSON()),
        }).catch(() => null);
        if (syncRes?.ok && selectedFarmId !== "") {
          void loadFieldData(Number(selectedFarmId));
        }
      }
    }
  }, [loadFieldData, selectedFarmId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadPushStatus();
    }, 0);
    return () => clearTimeout(t);
  }, [loadPushStatus]);

  useEffect(() => {
    if (rawFarmId == null) return;
    const t = setTimeout(() => {
      setStatusMsg(null);
      setErrorMsg(null);
      setPendingConfirm(null);
      setExpandedLogId(null);
      setTestFeedback(null);
      void loadFieldData(rawFarmId);
    }, 0);
    return () => clearTimeout(t);
  }, [rawFarmId, loadFieldData]);

  const subscribePush = async (forceResubscribe = false): Promise<{ ok: boolean; error?: string }> => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      let activeVapidKey = vapidPublicKey;
      let activeVapidError = vapidError;
      if (!activeVapidKey) {
        const keyRes = await fetch("/api/notifications/push-subscribe", { cache: "no-store" });
        const keyJson = await keyRes.json().catch(() => ({}));
        if (keyJson?.vapidPublicKey) {
          activeVapidKey = keyJson.vapidPublicKey;
          setVapidPublicKey(keyJson.vapidPublicKey);
        }
        if (typeof keyJson?.vapidError === "string") {
          activeVapidError = keyJson.vapidError;
          setVapidError(keyJson.vapidError);
        }
      }
      if (!activeVapidKey) {
        const err = activeVapidError || "Server VAPID public key is not configured.";
        setErrorMsg(err);
        return { ok: false, error: err };
      }
      if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        const err = "Web Push is not supported in this browser tab. On iPhone/iPad, use Share → Add to Home Screen first, or use Chrome/Edge/macOS Safari.";
        setErrorMsg(err);
        return { ok: false, error: err };
      }
      if (Notification.permission === "denied") {
        const err = "Notifications are blocked for this site in Chrome. Click the tune/lock icon to the left of the URL bar → set Notifications to Allow, then try again.";
        setErrorMsg(err);
        return { ok: false, error: err };
      }
      const perm = await Promise.race([
        Notification.requestPermission(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Notification permission prompt timed out. Check Chrome's address bar for the notification prompt.")), 15000)),
      ]);
      if (perm !== "granted") {
        const err = "Browser notification permission was not granted. Allow notifications in Chrome site settings (not Incognito) and try again.";
        setErrorMsg(err);
        return { ok: false, error: err };
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const readyReg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Service worker activation timed out. Reload the page and try again.")), 10000)),
      ]);
      const swReg = reg.active ? reg : readyReg;

      const existing = await swReg.pushManager.getSubscription();
      if (existing) {
        const existingKey = arrayBufferToBase64Url(existing.options?.applicationServerKey);
        if (forceResubscribe || (existingKey && existingKey !== activeVapidKey)) {
          await existing.unsubscribe();
        }
      }

      const fresh = await swReg.pushManager.getSubscription();
      const sub =
        fresh ??
        (await Promise.race([
          swReg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(activeVapidKey),
          }),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Browser push registration timed out. Ensure Chrome is not blocking Google Push Service (FCM).")), 12000)),
        ]));

      const res = await fetch("/api/notifications/push-subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        const err = j?.error || "Could not save browser push subscription.";
        setErrorMsg(err);
        return { ok: false, error: err };
      }
      setPushSubscribed(true);
      setNeedsResubscribe(false);
      setStatusMsg(forceResubscribe ? "Browser push subscription refreshed." : "Browser push notifications enabled.");
      if (selectedFarmId !== "") await loadFieldData(Number(selectedFarmId));
      return { ok: true };
    } catch (e) {
      const err = e instanceof Error ? e.message : "Failed to subscribe to push notifications.";
      setErrorMsg(err);
      return { ok: false, error: err };
    }
  };

  const unsubscribePush = async () => {
    setErrorMsg(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager?.getSubscription();
      const endpoint = sub?.endpoint;
      await sub?.unsubscribe();
      await fetch("/api/notifications/push-subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
      setPushSubscribed(false);
      setNeedsResubscribe(false);
      setStatusMsg("Push notifications disabled for this browser.");
      if (selectedFarmId !== "") await loadFieldData(Number(selectedFarmId));
    } catch {
      setErrorMsg("Failed to unsubscribe from browser push.");
    }
  };

  const connectTelegram = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setTgConnecting(true);
    try {
      const res = await fetch("/api/notifications/telegram/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ farmRecordId: selectedFarmId === "" ? null : Number(selectedFarmId) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok || typeof j.deepLink !== "string") {
        setErrorMsg(j?.error || "Could not generate Telegram connection link.");
        return;
      }
      setTgPendingDeepLink(j.deepLink);
      setStatusMsg(`Telegram link generated for @${j.botUsername}. Tap "Open Telegram Bot", press Start, then click "Check Connection".`);
    } catch {
      setErrorMsg("Failed to connect to Telegram linking API.");
    } finally {
      setTgConnecting(false);
    }
  };

  const checkTelegramConnection = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setTgCheckingLink(true);
    try {
      const res = await fetch("/api/notifications/telegram/link?sync=1&verify=1", { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (j?.linked) {
        setTgPendingDeepLink(null);
        setStatusMsg(`Telegram connected${j.telegramUsername ? ` (${j.telegramUsername})` : ""}! Notifications are ready.`);
      } else {
        setErrorMsg(j?.error || "Not linked yet. Open the Telegram bot link above, tap Start in Telegram, and click Check Connection again.");
      }
      if (selectedFarmId !== "") await loadFieldData(Number(selectedFarmId));
    } catch {
      setErrorMsg("Could not verify Telegram link status.");
    } finally {
      setTgCheckingLink(false);
    }
  };

  const disconnectTelegram = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/notifications/telegram/link", { method: "DELETE" });
      if (res.ok) {
        setTgPendingDeepLink(null);
        setSettings((s) => ({ ...s, telegram_enabled: false, telegram_chat_id_masked: null }));
        setStatusMsg("Telegram account disconnected.");
        if (selectedFarmId !== "") await loadFieldData(Number(selectedFarmId));
      } else {
        setErrorMsg("Failed to disconnect Telegram.");
      }
    } catch {
      setErrorMsg("Failed to disconnect Telegram.");
    }
  };

  const saveSettings = async () => {
    if (selectedFarmId === "") return;
    setSaving(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/notifications/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          farmRecordId: selectedFarmId,
          ...settings,
          telegram_notifications_enabled: telegramStatus.notificationsEnabled,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) {
        setErrorMsg(j?.error || "Failed to save settings.");
      } else {
        setStatusMsg(c.savedOk);
        await loadFieldData(Number(selectedFarmId));
      }
    } finally {
      setSaving(false);
    }
  };

  const runDispatch = async (mode: "evaluate" | PendingTestMode) => {
    if (selectedFarmId === "") return;
    setDispatching(true);
    setPendingConfirm(null);
    setStatusMsg(null);
    setErrorMsg(null);
    if (mode !== "evaluate") setTestFeedback(null);
    try {
      let clientPushError: string | undefined;
      let useInAppFallback = false;
      if (mode === "test_push" && (!pushSubscribed || needsResubscribe || pushStatus.subscriptionCount === 0)) {
        if (!pushSupported) {
          useInAppFallback = true;
        } else {
          const subRes = await subscribePush(needsResubscribe);
          if (!subRes.ok) {
            clientPushError = subRes.error || "Browser push subscription failed.";
          }
        }
      } else if (
        mode === "evaluate" &&
        settings.push_enabled &&
        pushSupported &&
        (!pushSubscribed || needsResubscribe || pushStatus.subscriptionCount === 0) &&
        typeof Notification !== "undefined" &&
        Notification.permission !== "denied"
      ) {
        await subscribePush(needsResubscribe);
      }
      const res = await fetch("/api/notifications/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          farmRecordId: selectedFarmId,
          mode,
          telegramEnabled: settings.telegram_enabled,
          supervisorEmail: settings.supervisor_email ?? "",
          emailEnabled: settings.email_enabled,
          ...(clientPushError ? { clientPushError } : {}),
          ...(useInAppFallback ? { inAppFallback: true } : {}),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) {
        const msg = j?.error || "Alert dispatch failed.";
        setErrorMsg(msg);
        if (mode !== "evaluate") setTestFeedback({ ok: false, text: msg });
      } else {
        const outcomes = Array.isArray(j.outcomes) ? j.outcomes : [];
        const suppressed = Array.isArray(j.suppressedAlerts) ? j.suppressedAlerts : [];
        const hasFailure = outcomes.some((o: { status: string }) => o.status === "failed");
        const hasNotConfigured = outcomes.some((o: { status: string }) => o.status === "not_configured");
        const hasSkipped = outcomes.some((o: { status: string }) => o.status === "skipped");
        const resubNeeded = outcomes.some((o: { requiresResubscribe?: boolean }) => Boolean(o.requiresResubscribe));
        if (resubNeeded) {
          setNeedsResubscribe(true);
          await loadPushStatus();
        }

        if (j.noFieldData && typeof j.message === "string") {
          setErrorMsg(j.message);
        } else if (outcomes.length > 0) {
          const summary = outcomes
            .map(
              (o: { channel: string; alertCode: string; status: string; deliveryStatus?: string | null; detail: string }) => {
                const eff = o.deliveryStatus || o.status;
                const chName = o.channel === "telegram" ? "Telegram Bot" : o.channel.toUpperCase();
                const cleanReason = o.channel === "telegram" && eff === "failed"
                  ? explainTelegramErrorReason(o.detail) || o.detail
                  : o.detail;
                return `${chName} [${formatAlertCodeLabel(o.alertCode)}]: ${formatDeliveryStatusLabel(eff)} — ${cleanReason}`;
              }
            )
            .join(" | ");
          if (hasFailure || hasNotConfigured) {
            setErrorMsg(summary);
            if (mode !== "evaluate") setTestFeedback({ ok: false, text: summary });
          } else {
            setStatusMsg(summary);
            if (mode !== "evaluate") setTestFeedback({ ok: !hasSkipped, text: summary });
          }
          const webOutcome = outcomes.find(
            (o: { channel: string; status: string }) =>
              (o.channel === "push" || o.channel === "in_app") && o.status === "sent"
          );
          if (webOutcome && typeof window !== "undefined") {
            const farmTitle = selectedFarm?.farm_name || `Farm #${selectedFarmId}`;
            window.dispatchEvent(
              new CustomEvent("bhoomi-in-app-alert", {
                detail: {
                  title: `BHOOMI Test Alert — ${farmTitle}`,
                  body: `Test alert delivered for ${farmTitle}${selectedFarm?.crop_name ? ` (${selectedFarm.crop_name})` : ""}.`,
                  url: "/alerts",
                },
              })
            );
          }
        } else if (suppressed.length > 0) {
          setStatusMsg(suppressed.map((s: { code: string; reason: string }) => `${formatAlertCodeLabel(s.code)}: ${s.reason}`).join(" | "));
        } else {
          setStatusMsg("No alert thresholds breached on latest data for this farm.");
        }
        await loadFieldData(Number(selectedFarmId));
      }
    } finally {
      setDispatching(false);
    }
  };

  const resolveAlert = async (alertCode: string) => {
    if (!selectedFarmId || typeof selectedFarmId !== "number") return;
    setResolvingAlerts((prev) => new Set([...prev, alertCode]));
    try {
      const res = await fetch("/api/notifications/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ farmRecordId: selectedFarmId, alertCode }),
      });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        setStatusMsg(`Alert resolved: ${formatAlertCodeLabel(alertCode)}.`);
        await loadFieldData(selectedFarmId);
      } else {
        setErrorMsg(j.error || "Failed to resolve alert.");
      }
    } catch {
      setErrorMsg("Failed to resolve alert.");
    } finally {
      setResolvingAlerts((prev) => {
        const next = new Set(prev);
        next.delete(alertCode);
        return next;
      });
    }
  };

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      const ch = l.channel.toLowerCase();
      if (channelFilter === "push") {
        if (ch !== "push" && ch !== "in_app") return false;
      } else if (channelFilter !== "all" && ch !== channelFilter) {
        return false;
      }
      const eff = (l.delivery_status || l.status || "").toLowerCase();
      if (statusFilter === "success" && !isNotificationSuccessStatus(eff)) return false;
      if (statusFilter === "failed" && eff !== "failed" && eff !== "undelivered") return false;
      return true;
    });
  }, [logs, channelFilter, statusFilter]);

  const visibleLogs = showAllLogs ? filteredLogs : filteredLogs.slice(0, 5);

  const describeConfirmRecipient = (mode: PendingTestMode) => {
    if (mode === "test_push") {
      if (!pushSupported) {
        return "This browser tab (In-App Web Alert; background Push requires Home Screen PWA on iOS or Desktop Chrome/Edge)";
      }
      return pushSubscribed ? `This browser (${pushStatus.subscriptionCount} active subscription)` : "This browser (will ask permission & subscribe)";
    }
    if (mode === "test_telegram") {
      return telegramStatus.linked
        ? `${telegramStatus.telegramUsername || "Telegram Chat"} (${telegramStatus.chatIdMasked || "linked"})`
        : "Not linked yet — connect your Telegram account first";
    }
    return settings.supervisor_email?.trim() || "No supervisor email entered";
  };

  // Status Card Summaries
  const pushBadgeLabel = !pushStatus.configured
    ? "Not Configured"
    : pushStatus.state === "failed"
      ? "Failed"
      : "Working";
  const pushSummary = !pushStatus.configured
    ? (pushStatus.error || "Server VAPID keys missing.")
    : pushSubscribed
      ? `Active (${pushStatus.subscriptionCount} device${pushStatus.subscriptionCount === 1 ? "" : "s"}).`
      : "Ready — enable Push on this browser.";

  const emailBadgeLabel = !emailStatus.configured
    ? "Not Configured"
    : emailStatus.state === "failed"
      ? "Failed"
      : "Connected";
  const emailSummary = emailStatus.configured
    ? `${emailStatus.providerLabel} (${emailStatus.fromEmailMasked || "ready"})`
    : "No transactional email provider connected.";

  return (
    <AppShell title={c.title}>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-[var(--forest)]">{c.title}</h1>
            <p className="mt-0.5 text-xs sm:text-sm text-[var(--ink)]/70">{c.subtitle}</p>
          </div>
          {selectedFarm && (
            <div className="rounded-xl border border-[var(--gold)]/40 bg-[var(--obsidian-card-hi)] px-3.5 py-2 text-xs text-[#F2F0E9]">
              <span className="font-bold text-[var(--gold)]">Active Farm:</span>{" "}
              <span className="font-black text-[#F2F0E9]">{selectedFarm.farm_name || `Farm #${selectedFarm.id}`}</span>
              {selectedFarm.crop_name ? ` · ${selectedFarm.crop_name}` : ""}
              {selectedFarm.location ? ` · ${selectedFarm.location}` : ""}
            </div>
          )}
        </div>

        {selectedFarmId !== "" && (
          <FieldReportActions
            farmRecordId={selectedFarmId}
            farmName={selectedFarm?.farm_name || null}
            defaultDays={7}
          />
        )}

        {/* Global Action Feedback */}
        {statusMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-3.5 text-sm font-semibold text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/50 p-3.5 text-sm font-semibold text-red-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* 2. NOTIFICATION CHANNEL STATUS */}
        <section className="space-y-2.5">
          <h2 className="text-sm font-black uppercase tracking-wide text-[var(--forest)]/80">{c.statusTitle}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card p-4 flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-[var(--forest)]">
                <Bell className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-black text-[var(--forest)]">Web Push</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${notificationStatusBadgeClass(pushStatus.configured ? pushStatus.state : "not_configured")}`}>
                    {pushBadgeLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--ink)]/70">{pushSummary}</p>
              </div>
            </div>

            <TelegramStatusOverviewCard telegramStatus={telegramStatus} />

            <div className="card p-4 flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-700">
                <Mail className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-black text-[var(--forest)]">Email</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${notificationStatusBadgeClass(emailStatus.state)}`}>
                    {emailBadgeLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--ink)]/70">{emailSummary}</p>
              </div>
            </div>
          </div>
        </section>

        {/* 3. ACTIVE FIELD ALERTS */}
        <section className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-[var(--forest)]" />
              <h2 className="text-lg font-black text-[var(--forest)]">
                {c.activeTitle} ({activeAlerts.length})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {resolvedAlerts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowResolved((v) => !v)}
                  className="btn-outline inline-flex items-center gap-1.5 px-3 py-2 text-xs"
                >
                  <History className="h-3.5 w-3.5" />
                  <span>{showResolved ? c.hideResolved : `${c.viewResolved} (${resolvedAlerts.length})`}</span>
                </button>
              )}
              <button
                type="button"
                disabled={dispatching || selectedFarmId === ""}
                onClick={() => void runDispatch("evaluate")}
                className="btn-primary inline-flex min-h-10 items-center gap-1.5 px-4 py-2 text-xs sm:text-sm disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${dispatching ? "animate-spin" : ""}`} />
                <span>{dispatching ? c.evaluating : c.evaluateBtn}</span>
              </button>
            </div>
          </div>

          {activeAlerts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--forest)]/20 bg-[var(--cream)]/50 p-4 text-sm text-[var(--ink)]/75">
              {c.noActiveAlerts}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {activeAlerts.map((a) => {
                const isCrit = a.severity === "critical";
                const isWarn = a.severity === "warning";
                const cardCls = isCrit
                  ? "border-red-500/45 bg-red-950/35 text-[#F2F0E9]"
                  : isWarn
                    ? "border-amber-500/45 bg-amber-950/35 text-[#F2F0E9]"
                    : "border-sky-500/45 bg-sky-950/35 text-[#F2F0E9]";
                return (
                  <div key={a.alert_code} className={`rounded-xl border p-4 space-y-2 ${cardCls}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black text-[var(--forest)]">
                        {formatAlertCodeLabel(a.alert_code)}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
                          isCrit ? "bg-red-600 text-white" : isWarn ? "bg-amber-600 text-white" : "bg-sky-700 text-white"
                        }`}
                      >
                        {a.severity}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-[var(--forest)]/80">
                      {selectedFarm?.farm_name || "Selected Farm"}
                      {selectedFarm?.crop_name ? ` · ${selectedFarm.crop_name}` : ""}
                    </div>
                    <p className="text-xs text-[var(--ink)]/85">{a.last_message}</p>

                    {fieldSnapshot && (
                      <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-semibold text-[var(--forest)]">
                        {a.alert_code.includes("moisture") && fieldSnapshot.soilMoisture != null && (
                          <span className="rounded-md bg-[var(--obsidian-card-hi)] px-2 py-0.5">
                            Moisture: {fieldSnapshot.soilMoisture.toFixed(1)}%
                          </span>
                        )}
                        {a.alert_code === "heat_stress" && fieldSnapshot.airTemperature != null && (
                          <span className="rounded-md bg-[var(--obsidian-card-hi)] px-2 py-0.5">
                            Air Temp: {fieldSnapshot.airTemperature.toFixed(1)}°C
                          </span>
                        )}
                        {a.alert_code === "rain_skip" && fieldSnapshot.forecastRainMm != null && (
                          <span className="rounded-md bg-[var(--obsidian-card-hi)] px-2 py-0.5">
                            Forecast Rain: {fieldSnapshot.forecastRainMm.toFixed(1)} mm
                          </span>
                        )}
                        {a.alert_code === "ml_irrigation_needed" && fieldSnapshot.mlConfidence != null && (
                          <span className="rounded-md bg-[var(--obsidian-card-hi)] px-2 py-0.5">
                            ML Confidence: {Math.round(fieldSnapshot.mlConfidence * 100)}%
                          </span>
                        )}
                        {fieldSnapshot.recommendedLitres != null && fieldSnapshot.recommendedLitres > 0 && (
                          <span className="rounded-md bg-[var(--obsidian-card-hi)] px-2 py-0.5">
                            Recommended: {Math.round(fieldSnapshot.recommendedLitres).toLocaleString("en-IN")} L
                            {fieldSnapshot.recommendedMm != null ? ` (${fieldSnapshot.recommendedMm.toFixed(1)} mm)` : ""}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="text-[11px] text-[var(--ink)]/60">
                      Duplicate alerts suppressed until resolved
                      {a.last_sent_at ? ` · Last notified: ${new Date(a.last_sent_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}` : ""}
                    </div>
                    <button
                      type="button"
                      disabled={resolvingAlerts.has(a.alert_code) || selectedFarmId === ""}
                      onClick={() => void resolveAlert(a.alert_code)}
                      className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--obsidian-border)]/50 bg-[var(--obsidian-card-hi)] text-[10px] font-bold text-[var(--gold)] hover:bg-[var(--gold)]/20 disabled:opacity-50"
                    >
                      {resolvingAlerts.has(a.alert_code) ? "Resolving…" : "Mark Resolved"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {showResolved && resolvedAlerts.length > 0 && (
            <div className="border-t pt-3 space-y-2">
              <div className="text-xs font-black uppercase text-[var(--ink)]/65">Resolved Alerts</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {resolvedAlerts.map((r) => (
                  <div key={`${r.alert_code}-${r.resolved_at}`} className="rounded-lg border border-[var(--obsidian-border)] bg-[var(--obsidian-card-hi)] p-3 text-xs text-[#F2F0E9]">
                    <div className="flex items-center justify-between font-bold text-[#F2F0E9]">
                      <span>{formatAlertCodeLabel(r.alert_code)}</span>
                      <span className="text-[11px] font-normal text-[#D0D1CB]">
                        Resolved {new Date(r.resolved_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
                      </span>
                    </div>
                    {r.last_message && <div className="mt-1 text-[#D0D1CB]">{r.last_message}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 4. FARMER CONTACT SETTINGS + 5. ALERT SETTINGS */}
        <section className="grid gap-6 lg:grid-cols-2">
          {/* 4. Telegram Account Connection */}
          <div className="card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Send className="h-5 w-5 text-[var(--forest)]" />
              <h2 className="text-lg font-black text-[var(--forest)]">{c.contactTitle}</h2>
            </div>

            <div className="rounded-xl border border-[var(--obsidian-border)] bg-[var(--obsidian-card-hi)] p-4 space-y-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#D0D1CB]">Bot Username</span>
                <span className="font-mono font-black text-[var(--forest)]">
                  @{telegramStatus.botUsername}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#D0D1CB]">Linked Chat</span>
                <span className="font-mono font-bold text-[#F2F0E9]">
                  {telegramStatus.linked
                    ? [telegramStatus.telegramUsername, telegramStatus.chatIdMasked].filter(Boolean).join(" · ")
                    : "Not connected yet"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${notificationStatusBadgeClass(telegramStatus.state)}`}
                >
                  {telegramStatus.linked ? "Telegram Connected ✓" : "Not Connected"}
                </span>
                {telegramStatus.linked && (
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${notificationStatusBadgeClass(
                      telegramStatus.notificationsEnabled ? "connected" : "paused"
                    )}`}
                  >
                    {telegramStatus.notificationsEnabled ? "Alerts Active" : "Alerts Paused"}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {!telegramStatus.linked && (
                <button
                  type="button"
                  disabled={!telegramStatus.configured || tgConnecting}
                  onClick={() => void connectTelegram()}
                  className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs disabled:opacity-50"
                >
                  <Link2 className="h-4 w-4" />
                  <span>{tgConnecting ? "Generating Link…" : "Connect Telegram"}</span>
                </button>
              )}
              <a
                href={tgPendingDeepLink || telegramStatus.botDeepLink}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-outline inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Open Telegram Bot</span>
              </a>
              {!telegramStatus.linked && telegramStatus.configured && (
                <button
                  type="button"
                  disabled={tgCheckingLink}
                  onClick={() => void checkTelegramConnection()}
                  className="btn-outline inline-flex items-center gap-1.5 px-3.5 py-2 text-xs disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${tgCheckingLink ? "animate-spin" : ""}`} />
                  <span>{tgCheckingLink ? "Checking…" : "Check Connection"}</span>
                </button>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-[var(--forest)] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={telegramStatus.notificationsEnabled}
                onChange={(e) =>
                  setTelegramStatus({ ...telegramStatus, notificationsEnabled: e.target.checked })
                }
                className="h-4 w-4 accent-[var(--forest)]"
              />
              <span>Allow Telegram farm irrigation alerts on this account</span>
            </label>
          </div>

          {/* 5. Collapsible Alert Settings */}
          <div className="card p-5 space-y-3">
            <button
              type="button"
              onClick={() => setThresholdsOpen((v) => !v)}
              aria-expanded={thresholdsOpen}
              className="flex w-full items-center justify-between text-left"
            >
              <span className="flex items-center gap-2">
                <Sliders className="h-5 w-5 text-[var(--forest)]" />
                <span className="text-lg font-black text-[var(--forest)]">{c.thresholdsTitle}</span>
              </span>
              {thresholdsOpen ? <ChevronUp className="h-5 w-5 text-[var(--forest)]" /> : <ChevronDown className="h-5 w-5 text-[var(--forest)]" />}
            </button>

            <p className="text-xs text-[var(--ink)]/65">
              Low ≤ {settings.moisture_low_threshold}% · High ≥ {settings.moisture_high_threshold}% · Heat ≥ {settings.heat_stress_temp_c}°C · Rain ≥ {settings.rain_skip_mm} mm · ML ≥ {Math.round(settings.ml_confidence_min * 100)}% · Sensor Stale ≥ {settings.sensor_stale_hours ?? 6}h
            </p>

            {thresholdsOpen && (
              <div className="grid gap-3 sm:grid-cols-2 pt-2">
                <label className="text-xs font-bold text-[var(--forest)]">
                  {c.lowMoisture}
                  <input
                    type="number"
                    className="field mt-1"
                    value={settings.moisture_low_threshold}
                    onChange={(e) => setSettings({ ...settings, moisture_low_threshold: Number(e.target.value) })}
                  />
                </label>
                <label className="text-xs font-bold text-[var(--forest)]">
                  {c.highMoisture}
                  <input
                    type="number"
                    className="field mt-1"
                    value={settings.moisture_high_threshold}
                    onChange={(e) => setSettings({ ...settings, moisture_high_threshold: Number(e.target.value) })}
                  />
                </label>
                <label className="text-xs font-bold text-[var(--forest)]">
                  {c.heatTemp}
                  <input
                    type="number"
                    className="field mt-1"
                    value={settings.heat_stress_temp_c}
                    onChange={(e) => setSettings({ ...settings, heat_stress_temp_c: Number(e.target.value) })}
                  />
                </label>
                <label className="text-xs font-bold text-[var(--forest)]">
                  {c.rainSkip}
                  <input
                    type="number"
                    step="0.5"
                    className="field mt-1"
                    value={settings.rain_skip_mm}
                    onChange={(e) => setSettings({ ...settings, rain_skip_mm: Number(e.target.value) })}
                  />
                </label>
                <label className="text-xs font-bold text-[var(--forest)]">
                  {c.mlConf}
                  <input
                    type="number"
                    min={10}
                    max={99}
                    className="field mt-1"
                    value={Math.round(settings.ml_confidence_min * 100)}
                    onChange={(e) => setSettings({ ...settings, ml_confidence_min: Number(e.target.value) / 100 })}
                  />
                </label>
                <label className="text-xs font-bold text-[var(--forest)]">
                  {c.sensorStaleHours}
                  <input
                    type="number"
                    min={1}
                    max={168}
                    step={1}
                    className="field mt-1"
                    value={settings.sensor_stale_hours ?? 6}
                    onChange={(e) => setSettings({ ...settings, sensor_stale_hours: Number(e.target.value) })}
                  />
                </label>
              </div>
            )}

            <div className="pt-1">
              <button
                type="button"
                disabled={saving || selectedFarmId === ""}
                onClick={() => void saveSettings()}
                className="btn-primary min-h-11 px-5 py-2 text-sm disabled:opacity-50"
              >
                {saving ? c.saving : c.saveBtn}
              </button>
            </div>
          </div>
        </section>

        {/* 6. DELIVERY CHANNEL SETTINGS & 7. TEST NOTIFICATIONS */}
        <section className="grid gap-6 lg:grid-cols-2">
          {/* 6. Delivery Channel Settings */}
          <div className="card p-5 space-y-4">
            <h2 className="text-lg font-black text-[var(--forest)]">{c.channelsTitle}</h2>

            {/* Web Push Channel */}
            <div className="rounded-xl border border-[var(--forest)]/15 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm text-[var(--forest)]">
                  {pushSubscribed ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
                  <span>Web Push</span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.push_enabled}
                  onChange={(e) => setSettings({ ...settings, push_enabled: e.target.checked })}
                  className="h-5 w-5 accent-[var(--forest)]"
                  aria-label="Enable Web Push alerts"
                />
              </div>
              <div className="text-xs text-[var(--ink)]/70">
                {!pushStatus.configured
                  ? (pushStatus.error || "Server VAPID keys missing (set NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY on the server).")
                  : !pushSupported
                    ? "Push API is not supported on this browser."
                    : pushSubscribed
                      ? needsResubscribe
                        ? "Browser subscription needs refresh."
                        : "This browser is subscribed for background push alerts."
                      : "Browser not subscribed yet."}
              </div>
              {pushSupported && (
                <div className="flex flex-wrap gap-2">
                  {pushSubscribed ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void subscribePush(true)}
                        className="btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Resubscribe</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void unsubscribePush()}
                        className="btn-outline px-3 py-1.5 text-xs"
                      >
                        Disable Browser Push
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void subscribePush(false)}
                      className="btn-primary px-3.5 py-1.5 text-xs"
                    >
                      Enable Push Notifications
                    </button>
                  )}
                </div>
              )}
            </div>

            <TelegramDeliveryChannelBox
              telegramStatus={telegramStatus}
              telegramEnabled={settings.telegram_enabled}
              connecting={tgConnecting}
              checkingLink={tgCheckingLink}
              pendingDeepLink={tgPendingDeepLink}
              onToggleEnabled={(checked) => setSettings({ ...settings, telegram_enabled: checked })}
              onConnectTelegram={() => void connectTelegram()}
              onCheckConnection={() => void checkTelegramConnection()}
              onDisconnect={() => void disconnectTelegram()}
            />

            {/* Modular Email Channel */}
            <div className="rounded-xl border border-[var(--forest)]/15 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm text-[var(--forest)]">
                  <Mail className="h-4 w-4" />
                  <span>Email (Supervisor)</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${notificationStatusBadgeClass(emailStatus.state)}`}>
                    {emailBadgeLabel}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.email_enabled}
                  onChange={(e) => setSettings({ ...settings, email_enabled: e.target.checked })}
                  className="h-5 w-5 accent-[var(--forest)]"
                  aria-label="Enable Supervisor Email alerts"
                />
              </div>
              <input
                type="email"
                placeholder="Enter recipient email address (e.g. name@gmail.com)"
                className="field text-xs sm:text-sm"
                value={settings.supervisor_email ?? ""}
                onChange={(e) => setSettings({ ...settings, supervisor_email: e.target.value })}
              />
              {emailStatus.configured ? (
                <div className="space-y-1 text-[11px]">
                  <p className="text-[var(--ink)]/70">
                    Sends via <b>{emailStatus.providerLabel}</b> ({emailStatus.fromEmailMasked || "ready"}) to whichever email address you enter above.
                  </p>
                  {emailStatus.providerLabel === "Resend" && emailStatus.fromEmailMasked?.startsWith("on***@resend.dev") && (
                    <p className="text-amber-200">
                      Resend sandbox only sends to your own Resend account email. To send to other recipients on Render Free tier, add <b>GMAIL_WEBHOOK_URL</b> (Google Apps Script) in Render Environment.
                    </p>
                  )}
                  {emailStatus.providerLabel === "Gmail SMTP" && (
                    <p className="text-amber-200">
                      Note: Render Free tier blocks SMTP ports (465/587). Use <b>GMAIL_WEBHOOK_URL</b> (HTTPS port 443) for Render Free tier.
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-[var(--ink)]/65">
                  {emailStatus.error || "Email provider is currently Not Configured on the server."}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={saving || selectedFarmId === ""}
              onClick={() => void saveSettings()}
              className="btn-primary min-h-11 px-5 py-2 text-sm disabled:opacity-50"
            >
              {saving ? c.saving : c.saveBtn}
            </button>
          </div>

          {/* 7. Test Notifications */}
          <div className="card p-5 space-y-4">
            <h2 className="text-lg font-black text-[var(--forest)]">{c.testTitle}</h2>

            <div className="rounded-xl border border-[var(--obsidian-border)] bg-[var(--obsidian-card-hi)] p-3.5 space-y-1.5 text-xs">
              <div className="font-bold text-[var(--forest)]">Telegram Recipient</div>
              <div className="text-[#F2F0E9]">
                {telegramStatus.linked
                  ? `Connected: ${telegramStatus.telegramUsername || "Telegram Chat"} (${telegramStatus.chatIdMasked})`
                  : "Not connected yet — tap Connect Telegram first, press Start in Telegram, then run Test Telegram."}
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-3">
              <button
                type="button"
                disabled={dispatching || selectedFarmId === ""}
                onClick={() => setPendingConfirm("test_push")}
                className="btn-outline inline-flex min-h-11 items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-sm disabled:opacity-50"
              >
                <Bell className="h-4 w-4" />
                <span>Send Test Push</span>
              </button>
              <button
                type="button"
                disabled={dispatching || selectedFarmId === ""}
                onClick={() => setPendingConfirm("test_telegram")}
                className="btn-outline inline-flex min-h-11 items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-sm disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span>Send Test Telegram</span>
              </button>
              <button
                type="button"
                disabled={dispatching || selectedFarmId === ""}
                onClick={() => setPendingConfirm("test_email")}
                className="btn-outline inline-flex min-h-11 items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-sm disabled:opacity-50"
              >
                <Mail className="h-4 w-4" />
                <span>Send Test Email</span>
              </button>
            </div>

            {/* Confirmation before sending */}
            {pendingConfirm && (() => {
              const trimmedEmail = (settings.supervisor_email || "").trim();
              const emailReady = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
              const sendBlocked = pendingConfirm === "test_email" && !emailReady;
              return (
              <div className="rounded-xl border border-amber-500/50 bg-amber-950/60 p-4 space-y-2.5 text-xs text-amber-100">
                <div className="font-black text-[#F2F0E9]">
                  Confirm {formatAlertCodeLabel(pendingConfirm)}
                </div>
                <div>
                  <b>Selected Recipient:</b> {describeConfirmRecipient(pendingConfirm)}
                </div>
                {pendingConfirm === "test_push" && (!pushSubscribed || needsResubscribe) && (
                  <p className="text-amber-200">
                    {pushSupported
                      ? "Clicking Confirm & Send will automatically enable browser push notifications and send a live push alert to this browser."
                      : "Background Push API is restricted in this browser tab (on iPhone/iPad, use Safari → Share → Add to Home Screen for lock-screen push). Confirm & Send will deliver an In-App Web Alert directly on this page and log it in Delivery History."}
                  </p>
                )}
                {pendingConfirm === "test_email" && (
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-amber-200">
                      Recipient Email Address (send to any email):
                      <input
                        type="email"
                        placeholder="Enter recipient email (e.g. name@gmail.com)"
                        className="field mt-1 text-xs"
                        value={settings.supervisor_email ?? ""}
                        onChange={(e) => setSettings({ ...settings, supervisor_email: e.target.value })}
                      />
                    </label>
                    {!emailReady && (
                      <p className="text-amber-200">
                        Enter a valid recipient email address above to avoid a Skipped delivery.
                      </p>
                    )}
                  </div>
                )}
                {pendingConfirm === "test_telegram" && !telegramStatus.linked && (
                  <p className="text-amber-200">
                    Your Telegram account is not linked yet. Connecting first ensures the bot knows your chat ID.
                  </p>
                )}
                {pendingConfirm === "test_email" && !emailStatus.configured && (
                  <p className="text-amber-200">
                    Email provider is Not Configured on the server. Set EMAIL_PROVIDER=gmail with SMTP_USER &amp; SMTP_PASS (Gmail App Password), or configure Resend.
                  </p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={dispatching || sendBlocked}
                    onClick={() => void runDispatch(pendingConfirm)}
                    className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{dispatching ? "Sending…" : "Confirm & Send"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={dispatching}
                    onClick={() => setPendingConfirm(null)}
                    className="btn-outline px-4 py-2 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </div>
              );
            })()}

            <div className="text-xs text-[var(--text-secondary)]">
              Each channel reports actual upstream responses only — Web Push, Telegram Bot (@{telegramStatus.botUsername}), and Email operate independently.
            </div>
            {testFeedback && (
              <div
                className={`rounded-xl border p-3 text-xs font-semibold ${
                  testFeedback.ok
                    ? "border-emerald-500/40 bg-emerald-950/50 text-emerald-200"
                    : "border-red-500/40 bg-red-950/50 text-red-200"
                }`}
              >
                {testFeedback.text}
              </div>
            )}
          </div>
        </section>

        {/* 8. RECENT DELIVERY HISTORY */}
        <section className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-black text-[var(--forest)]">{c.historyTitle}</h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {(["all", "push", "telegram", "email"] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannelFilter(ch)}
                  className={`rounded-full border px-3 py-1 font-bold uppercase ${
                    channelFilter === ch
                      ? "border-[var(--gold)] bg-[var(--gold)] text-[#17191B]"
                      : "border-[var(--obsidian-border)] bg-[var(--obsidian-card-hi)] text-[#F2F0E9]"
                  }`}
                >
                  {ch}
                </button>
              ))}
              <select
                aria-label="Filter by delivery status"
                className="field py-1 text-xs"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | "success" | "failed")}
              >
                <option value="all">All Statuses</option>
                <option value="success">Success</option>
                <option value="failed">Failed</option>
              </select>
              {selectedFarmId !== "" && (
                <button
                  type="button"
                  onClick={() => void loadFieldData(Number(selectedFarmId))}
                  className="btn-outline inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Refresh</span>
                </button>
              )}
            </div>
          </div>

          {visibleLogs.length === 0 ? (
            <p className="text-sm text-[var(--ink)]/65">{c.noHistory}</p>
          ) : (
            <DeliveryHistoryTable
              logs={visibleLogs}
              expandedLogId={expandedLogId}
              onToggleExpand={setExpandedLogId}
              formatAlertCodeLabel={formatAlertCodeLabel}
            />
          )}

          {filteredLogs.length > 5 && (
            <div>
              <button
                type="button"
                onClick={() => setShowAllLogs((v) => !v)}
                className="btn-outline px-4 py-1.5 text-xs"
              >
                {showAllLogs ? c.showLatest5 : `${c.viewAllHistory} (${filteredLogs.length})`}
              </button>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
