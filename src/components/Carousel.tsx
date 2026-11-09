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
    }, 4000);
    return () => window.clearInterval(id);
  }, []);

  const go = (n: number) => setIdx((n + slides.length) % slides.length);

  return (
    <section
      className="relative w-full overflow-hidden"
      style={{ height: "clamp(360px, 58vw, 560px)", maxHeight: "560px", background: "#163820" }}
      aria-roledescription="carousel"
      aria-label="BHOOMI"
    >
      {slides.map((src, i) => (
        <div
          key={src}
          style={{
            position: "absolute", inset: 0, opacity: i === idx ? 1 : 0,
            transition: "opacity 700ms ease", pointerEvents: i === idx ? "auto" : "none",
          }}
          aria-hidden={i !== idx}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={t.hero.slides[i] ?? "Agriculture"} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        </div>
      ))}
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg, rgba(10,30,16,.72) 0%, rgba(10,30,16,.35) 55%, rgba(10,30,16,.15) 100%)", pointerEvents: "none" }} />
      <div style={{ position: "relative", zIndex: 10, height: "100%", maxWidth: "72rem", margin: "0 auto", padding: "0 1rem", display: "flex", alignItems: "center" }}>
        <div style={{ maxWidth: "36rem", color: "#fff", textShadow: "0 2px 12px rgba(0,0,0,.25)" }}>
          <p style={{ display: "inline-flex", margin: "0 0 .6rem", background: "rgba(61,139,64,.92)", padding: ".25rem .75rem", borderRadius: "999px", fontSize: ".8rem", fontWeight: 800, letterSpacing: ".02em" }}>{t.common.app}</p>
          <h1 style={{ margin: 0, fontSize: "clamp(1.75rem, 4.5vw, 3rem)", fontWeight: 900, lineHeight: 1.12 }}>{t.hero.heading}</h1>
          <p style={{ margin: ".75rem 0 0", fontSize: "clamp(.95rem, 2vw, 1.1rem)", color: "rgba(240,255,244,.96)", maxWidth: "32rem" }}>{t.hero.sub}</p>
          <div style={{ marginTop: "1.25rem", display: "flex", flexWrap: "wrap", gap: ".65rem" }}>
            <a href="/register" className="btn-primary" style={{ minHeight: 44, padding: ".7rem 1.1rem" }}>{t.common.getStarted}</a>
            <a href="/login" className="btn-secondary" style={{ minHeight: 44, padding: ".7rem 1.1rem", background: "rgba(255,255,255,.14)", color: "#fff" }}>{t.common.farmerLogin}</a>
          </div>
        </div>
      </div>
      <button type="button" onClick={() => go(idx - 1)} aria-label="Previous" style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", zIndex: 20, width: 42, height: 42, borderRadius: 999, border: "none", background: "rgba(0,0,0,.38)", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}><ChevronLeft size={20} /></button>
      <button type="button" onClick={() => go(idx + 1)} aria-label="Next" style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", zIndex: 20, width: 42, height: 42, borderRadius: 999, border: "none", background: "rgba(0,0,0,.38)", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}><ChevronRight size={20} /></button>
      <div style={{ position: "absolute", bottom: 12, left: "50%", transform: "translateX(-50%)", zIndex: 20, display: "flex", gap: 7 }}>
        {slides.map((_, i) => (
          <button key={i} type="button" aria-label={`Slide ${i + 1}`} onClick={() => go(i)} style={{ height: 8, width: i === idx ? 24 : 8, borderRadius: 999, border: "none", background: i === idx ? "#fff" : "rgba(255,255,255,.55)", cursor: "pointer", padding: 0 }} />
        ))}
      </div>
    </section>
  );
}
