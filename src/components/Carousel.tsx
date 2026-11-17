"use client";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";

const slides = [
  "/images/hero-farmer-field.jpg",
  "/images/hero-rice-planting.jpg",
  "/images/hero-paddy-fields.jpg",
  "/images/hero-green-crops.jpg",
  "/images/hero-irrigation.jpg",
  "/images/hero-farmer-checking.jpg",
  "/images/hero-healthy-crops.jpg",
  "/images/hero-rural-landscape.jpg",
];

export function Carousel() {
  const { t } = useI18n();
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setIdx((i) => (i + 1) % slides.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, []);

  const go = (n: number) => setIdx((n + slides.length) % slides.length);

  return (
    <section
      className="relative w-full overflow-hidden"
      style={{ height: "clamp(380px, 60vw, 580px)", maxHeight: "580px", background: "#163820" }}
      aria-roledescription="carousel"
      aria-label="BHOOMI"
    >
      {slides.map((src, i) => {
        const active = i === idx;
        return (
          <div
            key={src}
            style={{
              position: "absolute", inset: 0, opacity: active ? 1 : 0,
              transition: "opacity 900ms ease", pointerEvents: active ? "auto" : "none",
            }}
            aria-hidden={!active}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={t.hero.slides[i] ?? "Agriculture"}
              style={{
                width: "100%", height: "100%", objectFit: "cover", display: "block",
                transform: active ? "scale(1.04)" : "scale(1)",
                transition: "transform 7s ease",
              }}
            />
          </div>
        );
      })}
      <div className="hero-overlay" style={{ position: "absolute", inset: 0, pointerEvents: "none" }} />
      <div style={{ position: "relative", zIndex: 10, height: "100%", maxWidth: "72rem", margin: "0 auto", padding: "0 1rem", display: "flex", alignItems: "center" }}>
        <div key={idx} className="animate-fade-up" style={{ maxWidth: "38rem", color: "#fff", textShadow: "0 2px 14px rgba(0,0,0,.28)" }}>
          <p className="glass-panel" style={{ display: "inline-flex", margin: "0 0 .7rem", padding: ".28rem .8rem", borderRadius: "999px", fontSize: ".8rem", fontWeight: 800, letterSpacing: ".02em" }}>{t.common.app}</p>
          <h1 style={{ margin: 0, fontSize: "clamp(1.85rem, 4.8vw, 3.2rem)", fontWeight: 900, lineHeight: 1.1 }}>{t.hero.heading}</h1>
          <p style={{ margin: ".8rem 0 0", fontSize: "clamp(.98rem, 2vw, 1.12rem)", color: "rgba(240,255,244,.97)", maxWidth: "33rem" }}>{t.hero.sub}</p>
          <div style={{ marginTop: "1.35rem", display: "flex", flexWrap: "wrap", gap: ".7rem" }}>
            <a href="/register" className="btn-primary" style={{ minHeight: 46, padding: ".75rem 1.2rem" }}>{t.common.getStarted}</a>
            <a href="/login" className="btn-secondary" style={{ minHeight: 46, padding: ".75rem 1.2rem" }}>{t.common.farmerLogin}</a>
          </div>
        </div>
      </div>
      <button type="button" onClick={() => go(idx - 1)} aria-label="Previous" className="hover:bg-black/50 transition-colors" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", zIndex: 20, width: 44, height: 44, borderRadius: 999, border: "1px solid rgba(255,255,255,.2)", background: "rgba(0,0,0,.32)", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer", backdropFilter: "blur(4px)" }}><ChevronLeft size={22} /></button>
      <button type="button" onClick={() => go(idx + 1)} aria-label="Next" className="hover:bg-black/50 transition-colors" style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", zIndex: 20, width: 44, height: 44, borderRadius: 999, border: "1px solid rgba(255,255,255,.2)", background: "rgba(0,0,0,.32)", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer", backdropFilter: "blur(4px)" }}><ChevronRight size={22} /></button>
      <div style={{ position: "absolute", bottom: 14, left: "50%", transform: "translateX(-50%)", zIndex: 20, display: "flex", gap: 7, padding: "6px 10px", borderRadius: 999, background: "rgba(0,0,0,.18)", backdropFilter: "blur(4px)" }}>
        {slides.map((_, i) => (
          <button key={i} type="button" aria-label={`Slide ${i + 1}`} onClick={() => go(i)} style={{ height: 8, width: i === idx ? 26 : 8, borderRadius: 999, border: "none", background: i === idx ? "#fff" : "rgba(255,255,255,.5)", cursor: "pointer", padding: 0, transition: "all .3s ease" }} />
        ))}
      </div>
    </section>
  );
}
