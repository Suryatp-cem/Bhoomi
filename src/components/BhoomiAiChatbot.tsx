"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Loader2, Mic, MicOff, RotateCcw, Send, Trash2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { SARVAM_LANG_OPTIONS, SarvamSpeakButton, type SarvamLang } from "@/components/SarvamVoiceControls";

type JsonObj = Record<string, unknown>;

type ChatMsg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  pending?: boolean;
  error?: boolean;
  retryPrompt?: string;
};

type UiDict = {
  welcome: string;
  open: string;
  close: string;
  title: string;
  subtitle: string;
  language: string;
  you: string;
  thinking: string;
  placeholder: string;
  send: string;
  clear: string;
  retry: string;
  speak: string;
  stop: string;
  note: string;
  notConfigured: string;
  authFailed: string;
  insufficientCredits: string;
  genericError: string;
  networkError: string;
  suggested: string[];
};

const UI_COPY: Record<SarvamLang, UiDict> = {
  en: {
    welcome: "Hi! I’m Bhoomi AI 🌱 Ask me about your farm’s irrigation prediction, water schedule, weather, or soil moisture.",
    open: "Open Bhoomi AI chat",
    close: "Close Bhoomi AI chat",
    title: "Bhoomi AI",
    subtitle: "Smart Irrigation Assistant",
    language: "Language:",
    you: "You",
    thinking: "Thinking...",
    placeholder: "Ask about irrigation, schedule, rain, or soil...",
    send: "Send message",
    clear: "Clear chat",
    retry: "Retry",
    speak: "Listen",
    stop: "Stop",
    note: "Grounded in your farm, sensor, weather, prediction, and schedule data.",
    notConfigured: "AI assistant is not configured yet. Add a free GEMINI_API_KEY (from https://aistudio.google.com/apikey) to .env.local.",
    authFailed: "Server AI key authentication failed. Please check GEMINI_API_KEY / SARVAM_API_KEY in .env.local.",
    insufficientCredits: "Sarvam AI credits are exhausted (HTTP 402). Add GEMINI_API_KEY in .env.local for free AI replies, or top up Sarvam credits.",
    genericError: "Bhoomi AI could not respond right now.",
    networkError: "Network or server error while contacting Bhoomi AI.",
    suggested: [
      "Why is irrigation required or not required right now?",
      "Explain my farm’s latest irrigation prediction.",
      "What is my generated irrigation schedule and water requirement?",
      "Do I have any missed or upcoming sessions, and what should I do next?",
      "How does expected rainfall affect today’s irrigation?",
    ],
  },
  hi: {
    welcome: "नमस्ते! मैं भूमि AI सहायक हूँ 🌱 आप अपने खेत के सिंचाई पूर्वानुमान, शेड्यूल, मौसम या मिट्टी की नमी के बारे में पूछ सकते हैं।",
    open: "भूमि AI चैट खोलें",
    close: "भूमि AI चैट बंद करें",
    title: "भूमि AI",
    subtitle: "स्मार्ट सिंचाई सहायक",
    language: "भाषा:",
    you: "आप",
    thinking: "सोच रहा हूँ...",
    placeholder: "सिंचाई, शेड्यूल, बारिश या मिट्टी के बारे में पूछें...",
    send: "संदेश भेजें",
    clear: "चैट साफ़ करें",
    retry: "पुनः प्रयास करें",
    speak: "सुनें",
    stop: "रोकें",
    note: "आपके खेत, सेंसर, मौसम, पूर्वानुमान और शेड्यूल डेटा पर आधारित।",
    notConfigured: "सर्वर पर वैध AI API कुंजी कॉन्फ़िगर नहीं है। .env.local में मान्य API कुंजी सेट करें।",
    authFailed: "सर्वर AI API कुंजी प्रमाणीकरण विफल रहा। .env.local की जाँच करें।",
    insufficientCredits: "Sarvam AI कुंजी मान्य है, लेकिन इस खाते में क्रेडिट शेष नहीं हैं (HTTP 402)। कृपया Sarvam डैशबोर्ड में क्रेडिट जोड़ें।",
    genericError: "भूमि AI अभी उत्तर नहीं दे सका।",
    networkError: "भूमि AI से संपर्क करते समय नेटवर्क या सर्वर त्रुटि हुई।",
    suggested: [
      "अभी सिंचाई आवश्यक है या नहीं, और क्यों?",
      "मेरे खेत का नवीनतम सिंचाई पूर्वानुमान समझाएँ।",
      "मेरा सिंचाई शेड्यूल और पानी की आवश्यकता क्या है?",
      "क्या कोई छूटा हुआ या आगामी सत्र है, और आगे क्या करें?",
      "संभावित बारिश आज की सिंचाई को कैसे प्रभावित करेगी?",
    ],
  },
  kn: {
    welcome: "ನಮಸ್ಕಾರ! ನಾನು ಭೂಮಿ AI ಸಹಾಯಕ 🌱 ನಿಮ್ಮ ಕೃಷಿ ಮತ್ತು ನೀರಾವರಿ ಯೋಜನೆಯ ಬಗ್ಗೆ ಕೇಳಿ.",
    open: "ಚಾಟ್ ತೆರೆಯಿರಿ",
    close: "ಚಾಟ್ ಮುಚ್ಚಿರಿ",
    title: "ಭೂಮಿ AI",
    subtitle: "ಸ್ಮಾರ್ಟ್ ನೀರಾವರಿ ಸಹಾಯಕ",
    language: "ಭಾಷೆ:",
    you: "ನೀವು",
    thinking: "ಯೋಚಿಸುತ್ತಿದೆ...",
    placeholder: "ನೀರಾವರಿ, ವೇಳಾಪಟ್ಟಿ, ಮಳೆ ಅಥವಾ ಮಣ್ಣಿನ ಬಗ್ಗೆ ಕೇಳಿ...",
    send: "ಸಂದೇಶ ಕಳುಹಿಸಿ",
    clear: "ಚಾಟ್ ತೆರವುಗೊಳಿಸಿ",
    retry: "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ",
    speak: "ಕೇಳಿ",
    stop: "ನಿಲ್ಲಿಸಿ",
    note: "ನಿಮ್ಮ ಫಾರ್ಮ್, ಸೆನ್ಸರ್, ಹವಾಮಾನ ಮತ್ತು ವೇಳಾಪಟ್ಟಿ ಮಾಹಿತಿಯ ಮೇಲೆ ಆಧಾರಿತವಾಗಿದೆ.",
    notConfigured: "ಸರ್ವರ್‌ನಲ್ಲಿ ಮಾನ್ಯ AI API ಕೀ ಕಾನ್ಫಿಗರ್ ಆಗಿಲ್ಲ.",
    authFailed: "ಸರ್ವರ್ AI API ಕೀ ದೃಢೀಕರಣ ವಿಫಲವಾಗಿದೆ.",
    insufficientCredits: "Sarvam AI ಕೀ ಮಾನ್ಯವಾಗಿದೆ, ಆದರೆ ಈ ಖಾತೆಯಲ್ಲಿ ಕ್ರೆಡಿಟ್‌ಗಳು ಉಳಿದಿಲ್ಲ (HTTP 402). ದಯವಿಟ್ಟು Sarvam ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ನಲ್ಲಿ ಕ್ರೆಡಿಟ್ ಸೇರಿಸಿ.",
    genericError: "ಭೂಮಿ AI ಪ್ರತಿಕ್ರಿಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.",
    networkError: "ನೆಟ್‌ವರ್ಕ್ ಅಥವಾ ಸರ್ವರ್ ದೋಷ ಸಂಭವಿಸಿದೆ.",
    suggested: [
      "ಈಗ ನೀರಾವರಿ ಏಕೆ ಅಗತ್ಯವಿದೆ ಅಥವಾ ಅಗತ್ಯವಿಲ್ಲ?",
      "ನನ್ನ ಫಾರ್ಮ್‌ನ ಇತ್ತೀಚಿನ ಮುನ್ಸೂಚನೆಯನ್ನು ವಿವರಿಸಿ.",
      "ನನ್ನ ನೀರಾವರಿ ವೇಳಾಪಟ್ಟಿ ಮತ್ತು ನೀರಿನ ಅಗತ್ಯವೇನು?",
    ],
  },
};

export interface BhoomiAiChatbotProps {
  result?: JsonObj | null;
  features?: Record<string, string | number | null | undefined>;
  soilMoisture?: number | null;
  cropType?: string | null;
  farmName?: string | null;
  farmRecordId?: number | null;
  farm?: JsonObj | null;
  weatherData?: JsonObj | null;
  scheduleResult?: JsonObj | null;
  overdueSchedules?: JsonObj[];
  historyEvents?: JsonObj[];
  waterAvailability?: JsonObj | null;
}

export function BhoomiAiChatbot({
  result = null,
  features = {},
  soilMoisture = null,
  cropType = null,
  farmName = null,
  farmRecordId,
  farm = null,
  weatherData = null,
  scheduleResult = null,
  overdueSchedules = [],
  historyEvents = [],
  waterAvailability = null,
}: BhoomiAiChatbotProps) {
  const { lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [langOverride, setLangOverride] = useState<{ baseLang: SarvamLang; selected: SarvamLang } | null>(null);
  const language: SarvamLang = langOverride && langOverride.baseLang === lang ? langOverride.selected : lang;
  const setLanguage = (next: SarvamLang) => setLangOverride({ baseLang: lang, selected: next });
  const ui = UI_COPY[language] ?? UI_COPY.en;

  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [sessionContextSummary, setSessionContextSummary] = useState<{
    farm_name?: string | null;
    crop_type?: string | null;
    soil_moisture?: number | null;
  } | null>(null);
  const [activeProviderLabel, setActiveProviderLabel] = useState<string | null>(null);
  const [storedFarmId, setStoredFarmId] = useState<number | null>(null);
  const [listening, setListening] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const idRef = useRef(0);

  const toggleVoiceQuery = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    if (typeof window === "undefined") return;
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setChatError("Voice input is not supported in this browser. Please type your question.");
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = language === "hi" ? "hi-IN" : language === "kn" ? "kn-IN" : "en-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setChatError(null);
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setChatError("Could not start microphone voice input.");
    }
  };

  const nextId = (prefix: string) => {
    idRef.current += 1;
    return `${prefix}-${idRef.current}`;
  };

  useEffect(() => {
    if (open) {
      const t = setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 50);
      return () => clearTimeout(t);
    }
  }, [messages, busy, open]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 180);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const resolvedFarmRecordId = farmRecordId !== undefined ? farmRecordId : storedFarmId;

  const context = useMemo(
    () => ({
      cropType: cropType ?? (typeof farm?.crop_name === "string" ? farm.crop_name : null),
      farmName: farmName ?? (typeof farm?.farm_name === "string" ? farm.farm_name : null),
      farmRecordId: resolvedFarmRecordId,
      farm,
      soilMoisture,
      features,
      result,
      mlResult: result?.ml ?? result,
      weatherData,
      scheduleResult,
      overdueSchedules,
      historyEvents,
      waterAvailability,
    }),
    [
      cropType,
      farmName,
      resolvedFarmRecordId,
      farm,
      soilMoisture,
      features,
      result,
      weatherData,
      scheduleResult,
      overdueSchedules,
      historyEvents,
      waterAvailability,
    ]
  );

  const badgeFarm = farmName || (typeof farm?.farm_name === "string" ? farm.farm_name : null) || sessionContextSummary?.farm_name || null;
  const badgeCrop = cropType || (typeof farm?.crop_name === "string" ? farm.crop_name : null) || sessionContextSummary?.crop_type || null;
  const badgeMoisture = soilMoisture ?? sessionContextSummary?.soil_moisture ?? null;

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setChatError(null);

    const userMsg: ChatMsg = { id: nextId("u"), role: "user", content: q };
    const pendingId = nextId("a-pending");
    setMessages((m) => [...m, userMsg, { id: pendingId, role: "assistant", content: ui.thinking, pending: true }]);
    setInput("");
    setBusy(true);

    try {
      const history = [...messages, userMsg]
        .filter((m) => !m.pending && !m.error && m.id !== "welcome")
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, messages: history, language, context }),
        cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));

      if (!res.ok || j?.ok === false) {
        let friendlyErr = ui.genericError;
        if (typeof j?.error === "string" && j.error.trim() && j?.code !== "llm_insufficient_credits") {
          friendlyErr = j.error;
        } else if (j?.code === "llm_not_configured") friendlyErr = ui.notConfigured;
        else if (j?.code === "llm_auth_failed") friendlyErr = ui.authFailed;
        else if (j?.code === "llm_insufficient_credits") friendlyErr = ui.insufficientCredits;

        setChatError(friendlyErr);
        setMessages((m) =>
          m.map((x) =>
            x.id === pendingId
              ? { ...x, content: friendlyErr, pending: false, error: true, retryPrompt: q }
              : x
          )
        );
      } else {
        const answer = String(j?.answer || j?.reply || "").trim();
        if (!answer) {
          setChatError(ui.genericError);
          setMessages((m) =>
            m.map((x) =>
              x.id === pendingId
                ? { ...x, content: ui.genericError, pending: false, error: true, retryPrompt: q }
                : x
            )
          );
          return;
        }
        if (j?.context_summary && typeof j.context_summary === "object") {
          setSessionContextSummary(j.context_summary);
        }
        if (typeof j?.provider === "string") {
          setActiveProviderLabel(
            j.model ? `${j.provider.toUpperCase()} · ${j.model}` : j.provider.toUpperCase()
          );
        }
        setMessages((m) =>
          m.map((x) => (x.id === pendingId ? { id: nextId("a"), role: "assistant", content: answer, pending: false } : x))
        );
      }
    } catch {
      setChatError(ui.networkError);
      setMessages((m) =>
        m.map((x) =>
          x.id === pendingId
            ? { ...x, content: ui.networkError, pending: false, error: true, retryPrompt: q }
            : x
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const clearChat = () => {
    setChatError(null);
    setMessages([]);
  };

  const openPanel = () => {
    if (farmRecordId === undefined && typeof window !== "undefined") {
      const stored = window.sessionStorage.getItem("bhoomi_active_farm_id");
      setStoredFarmId(stored && /^\d+$/.test(stored) ? Number(stored) : null);
    }
    setOpen(true);
  };

  const renderedMessages: ChatMsg[] = [
    { id: "welcome", role: "assistant", content: ui.welcome },
    ...messages,
  ];

  const langOptions = SARVAM_LANG_OPTIONS;

  return (
    <>
      {/* Floating Bhoomi AI emoji button */}
      <button
        type="button"
        onClick={openPanel}
        aria-label={ui.open}
        aria-expanded={open}
        title={ui.title}
        className={`fixed bottom-4 right-4 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-2xl text-white shadow-lg shadow-emerald-700/30 ring-2 ring-white transition hover:scale-105 hover:bg-emerald-700 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 sm:bottom-6 sm:right-6 ${
          open ? "pointer-events-none scale-90 opacity-0" : "animate-[bhoomi-bounce_2.8s_ease-in-out_infinite]"
        }`}
      >
        <span aria-hidden="true">🌱</span>
      </button>

      {/* Side chat panel */}
      <aside
        role="dialog"
        aria-label={ui.title}
        aria-hidden={!open}
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-full transform transition-all duration-300 ease-out sm:inset-y-auto sm:bottom-6 sm:right-6 sm:h-[min(78vh,640px)] sm:w-[400px] sm:max-w-[calc(100vw-2rem)] ${
          open ? "translate-x-0 opacity-100" : "pointer-events-none translate-x-[120%] opacity-0"
        }`}
      >
        <div className="flex h-full w-full flex-col overflow-hidden bg-white shadow-2xl ring-1 ring-black/10 sm:rounded-2xl">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 bg-gradient-to-r from-emerald-700 to-green-600 px-4 py-3 text-white">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-lg" aria-hidden="true">
                🌱
              </span>
              <div className="min-w-0">
                <div className="truncate text-sm font-black leading-tight">{ui.title}</div>
                <div className="truncate text-[11px] text-emerald-100">{activeProviderLabel || ui.subtitle}</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={clearChat}
                disabled={busy}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-50"
                aria-label={ui.clear}
                title={ui.clear}
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                aria-label={ui.close}
                title={ui.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Language bar + live context summary + starter prompts */}
          <div className="flex min-h-0 flex-1 flex-col bg-[var(--cream,#f8faf7)]">
            <div className="border-b border-emerald-100 bg-white/80 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-[var(--forest,#166534)]">{ui.language}</span>
                {langOptions.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setLanguage(l.id)}
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold transition ${
                      language === l.id
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50"
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>

              {(badgeFarm || badgeCrop || badgeMoisture != null) && (
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  {badgeFarm && (
                    <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800 border border-emerald-200/70">
                      {badgeFarm}
                    </span>
                  )}
                  {badgeCrop && (
                    <span className="rounded-md bg-lime-50 px-2 py-0.5 font-semibold text-emerald-900 border border-lime-200">
                      {badgeCrop}
                    </span>
                  )}
                  {badgeMoisture != null && (
                    <span className="rounded-md bg-sky-50 px-2 py-0.5 font-semibold text-sky-800 border border-sky-200">
                      {Number(badgeMoisture).toFixed(1)}% SM
                    </span>
                  )}
                </div>
              )}

              <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
                {ui.suggested.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void send(q)}
                    disabled={busy}
                    className="shrink-0 rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-900 hover:bg-emerald-50 disabled:opacity-60"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {chatError && (
                <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                  <span>{chatError}</span>
                </div>
              )}
            </div>

            {/* Message list */}
            <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
              {renderedMessages.map((m) => (
                <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                      m.role === "user"
                        ? "rounded-br-md bg-emerald-600 text-white"
                        : m.error
                          ? "rounded-bl-md border border-red-200 bg-red-50 text-red-900"
                          : "rounded-bl-md border border-emerald-100 bg-white text-[var(--ink,#1f2937)]"
                    }`}
                  >
                    <div className="mb-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide opacity-75">
                      <span>{m.role === "user" ? ui.you : ui.title}</span>
                      {m.pending ? <Loader2 className="inline h-3 w-3 animate-spin" /> : null}
                    </div>
                    <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                    {m.role === "assistant" && !m.pending && !m.error && (
                      <div className="mt-2 pt-1.5 border-t border-emerald-100/80">
                        <SarvamSpeakButton
                          text={m.content}
                          language={language}
                          label={ui.speak}
                          stopLabel={ui.stop}
                          compact
                        />
                      </div>
                    )}
                    {m.error && m.retryPrompt && (
                      <button
                        type="button"
                        onClick={() => void send(m.retryPrompt!)}
                        disabled={busy}
                        className="mt-2 inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-2 py-1 text-[11px] font-bold text-red-800 hover:bg-red-100 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>{ui.retry}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <div ref={endRef} />
            </div>

            {/* Composer */}
            <form
              className="border-t border-emerald-100 bg-white p-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  className="min-h-[42px] max-h-28 flex-1 resize-y rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-[var(--ink,#111827)] placeholder:text-gray-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                  rows={1}
                  placeholder={ui.placeholder}
                  value={input}
                  disabled={busy}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send(input);
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={toggleVoiceQuery}
                  disabled={busy}
                  className={`inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border transition disabled:opacity-50 ${
                    listening
                      ? "border-red-400 bg-red-600 text-white animate-pulse"
                      : "border-emerald-200 bg-white text-[var(--forest,#166534)] hover:bg-emerald-50"
                  }`}
                  aria-label={listening ? "Stop voice input" : "Speak question"}
                  title={listening ? "Stop voice input" : "Speak question"}
                >
                  {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
                <button
                  type="submit"
                  disabled={busy || !input.trim()}
                  className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                  aria-label={ui.send}
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </button>
              </div>
              <p className="mt-1.5 px-1 text-[10px] leading-snug text-[var(--ink,#374151)]/60">
                {ui.note}
              </p>
            </form>
          </div>
        </div>
      </aside>

      <style jsx global>{`
        @keyframes bhoomi-bounce {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-4px); }
        }
      `}</style>
    </>
  );
}
