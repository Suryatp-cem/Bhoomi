"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, Languages, Loader2, Square, Volume2 } from "lucide-react";

export type SarvamLang = "en" | "hi" | "kn";

export const SARVAM_LANG_OPTIONS: Array<{ id: SarvamLang; label: string }> = [
  { id: "en", label: "English" },
  { id: "hi", label: "हिन्दी" },
  { id: "kn", label: "ಕನ್ನಡ" },
];

export function SarvamSpeakButton({
  text,
  language = "en",
  label = "Listen",
  stopLabel = "Stop",
  compact = false,
  className = "",
}: {
  text: string;
  language?: SarvamLang;
  label?: string;
  stopLabel?: string;
  compact?: boolean;
  className?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [audioSource, setAudioSource] = useState<"sarvam" | "gemini" | "browser" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const speakWithBrowserFallback = (cleanText: string): boolean => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(cleanText);
      utter.lang = language === "hi" ? "hi-IN" : language === "kn" ? "kn-IN" : "en-IN";
      utter.onend = () => setPlaying(false);
      utter.onerror = () => {
        setPlaying(false);
        setError("Browser could not play speech.");
      };
      setAudioSource("browser");
      setPlaying(true);
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stop = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setPlaying(false);
  };

  const handleClick = async () => {
    if (playing) {
      stop();
      return;
    }
    const clean = text.trim();
    if (!clean || loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/ai/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean, language }),
        cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok || typeof j?.audioBase64 !== "string" || !j.audioBase64) {
        if (speakWithBrowserFallback(clean)) {
          return;
        }
        setAudioSource(null);
        setError(typeof j?.error === "string" && j.error ? j.error : `Speech generation failed (${res.status}).`);
        return;
      }
      const sourceProvider = j.provider === "sarvam" ? "sarvam" : "gemini";
      const mime = typeof j.mimeType === "string" ? j.mimeType : "audio/wav";
      const audio = new Audio(`data:${mime};base64,${j.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setPlaying(false);
      audio.onerror = () => {
        setPlaying(false);
        if (!speakWithBrowserFallback(clean)) {
          setError("Browser could not play generated audio.");
        }
      };
      setAudioSource(sourceProvider);
      setPlaying(true);
      await audio.play();
    } catch {
      if (!speakWithBrowserFallback(clean)) {
        setPlaying(false);
        setError("Network error while generating speech.");
      }
    } finally {
      setLoading(false);
    }
  };

  const sourceLabel =
    audioSource === "sarvam"
      ? "Audio: Sarvam AI"
      : audioSource === "gemini"
        ? "Audio: Gemini TTS"
        : audioSource === "browser"
          ? "Audio: Browser Speech"
          : null;

  return (
    <div className={`inline-flex flex-col items-start gap-1 ${className}`.trim()}>
      <div className="inline-flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleClick()}
          disabled={loading || !text.trim()}
          aria-label={playing ? stopLabel : label}
          title={playing ? stopLabel : label}
          className={`inline-flex items-center gap-1 rounded-lg border font-semibold transition disabled:opacity-50 ${
            compact
              ? "border-emerald-200 bg-white px-2 py-0.5 text-[11px] text-emerald-800 hover:bg-emerald-50"
              : "border-[var(--forest)]/25 bg-white px-2.5 py-1 text-xs text-[var(--forest)] hover:bg-[var(--cream)]"
          }`}
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : playing ? (
            <Square className="h-3 w-3 fill-current" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" />
          )}
          <span>{playing ? stopLabel : label}</span>
        </button>
        {sourceLabel && (
          <span
            data-testid="audio-source-badge"
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
              audioSource === "sarvam"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : audioSource === "gemini"
                  ? "border-sky-200 bg-sky-50 text-sky-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
            }`}
          >
            {sourceLabel}
          </span>
        )}
      </div>
      {error && (
        <span className="inline-flex items-start gap-1 text-[11px] font-medium text-red-700">
          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{error}</span>
        </span>
      )}
    </div>
  );
}

export function SarvamTranslateBar({
  sourceText,
  defaultVoiceLang = "en",
}: {
  sourceText: string;
  defaultVoiceLang?: SarvamLang;
}) {
  const [targetLang, setTargetLang] = useState<"hi" | "kn" | null>(null);
  const [translated, setTranslated] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runTranslate = async (lang: "hi" | "kn") => {
    if (!sourceText.trim() || loading) return;
    setTargetLang(lang);
    setTranslated(null);
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/ai/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: sourceText,
          sourceLanguage: "en",
          targetLanguage: lang,
        }),
        cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok || typeof j?.translatedText !== "string") {
        setError(typeof j?.error === "string" && j.error ? j.error : `Translation failed (${res.status}).`);
        return;
      }
      setTranslated(j.translatedText);
    } catch {
      setError("Network error while calling Sarvam translation.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Languages className="h-3.5 w-3.5 text-[var(--forest)]" />
          <span className="font-bold text-[var(--forest)]">Translate &amp; Listen:</span>
          {(
            [
              { id: "hi", label: "हिन्दी (Hindi)" },
              { id: "kn", label: "ಕನ್ನಡ (Kannada)" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void runTranslate(item.id)}
              disabled={loading || !sourceText.trim()}
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold transition disabled:opacity-50 ${
                targetLang === item.id && (translated || loading)
                  ? "border-[var(--forest)] bg-[var(--forest)] text-white"
                  : "border-emerald-300 bg-white text-[var(--forest)] hover:bg-emerald-50"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <SarvamSpeakButton text={sourceText} language={defaultVoiceLang} label="Read Summary Aloud" />
      </div>

      {loading && (
        <div className="flex items-center gap-1.5 text-xs text-[var(--forest)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Translating…</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-800">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {translated && targetLang && (
        <div className="rounded-md border border-emerald-200 bg-white p-3 text-sm text-[var(--ink)] space-y-2">
          <div className="whitespace-pre-wrap leading-relaxed">{translated}</div>
          <SarvamSpeakButton text={translated} language={targetLang} label="Listen in Selected Language" />
        </div>
      )}
    </div>
  );
}
