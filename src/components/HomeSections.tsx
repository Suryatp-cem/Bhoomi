"use client";
import Link from "next/link";
import { Droplets, Sprout, ClipboardList, Radio, Leaf, Lightbulb, Tractor, Cpu, BarChart3, CloudSun } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function HomeSections() {
  const { t } = useI18n();
  const stepIcons = [Tractor, Cpu, BarChart3, CloudSun];
  const benefitIcons = [Droplets, Sprout, ClipboardList, Radio, Leaf, Lightbulb];

  return (
    <>
      <section id="about" style={{ padding: "3.5rem 1rem", background: "#f8f6ef" }}>
        <div style={{ maxWidth: "72rem", margin: "0 auto", display: "grid", gap: "1.5rem", alignItems: "center" }} className="md:grid-cols-2">
          <div>
            <h2 style={{ margin: 0, fontSize: "clamp(1.6rem,3vw,2.2rem)", fontWeight: 900, color: "#1f4d2b" }}>{t.about.heading}</h2>
            <p style={{ marginTop: ".85rem", fontSize: "1.05rem", lineHeight: 1.7, color: "#24382a" }}>{t.about.body}</p>
          </div>
          <div style={{ position: "relative", minHeight: 240, borderRadius: 16, overflow: "hidden", boxShadow: "0 10px 30px rgba(20,38,26,.12)" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/about-farm.jpg" alt={t.about.heading} style={{ width: "100%", height: "100%", minHeight: 240, objectFit: "cover" }} />
          </div>
        </div>
      </section>

      <section id="how" style={{ padding: "3.5rem 1rem", background: "#ffffff" }}>
        <div style={{ maxWidth: "72rem", margin: "0 auto" }}>
          <h2 style={{ margin: 0, textAlign: "center", fontSize: "clamp(1.6rem,3vw,2.2rem)", fontWeight: 900, color: "#1f4d2b" }}>{t.how.heading}</h2>
          <div style={{ marginTop: "2rem", display: "grid", gap: "1rem", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            {t.how.steps.map((s, i) => {
              const Icon = stepIcons[i];
              return (
                <div key={s.title} className="card" style={{ padding: "1.25rem", textAlign: "center" }}>
                  <div style={{ margin: "0 auto .75rem", width: 56, height: 56, borderRadius: 14, background: "#e8f5e9", color: "#1f4d2b", display: "grid", placeItems: "center" }}><Icon size={28} /></div>
                  <div style={{ fontSize: ".8rem", fontWeight: 900, color: "#3d8b40" }}>{i + 1}</div>
                  <h3 style={{ margin: ".15rem 0 0", fontSize: "1.05rem", fontWeight: 800, color: "#14261a" }}>{s.title}</h3>
                  <p style={{ margin: ".4rem 0 0", fontSize: ".92rem", color: "#3f5245", lineHeight: 1.55 }}>{s.text}</p>
                </div>
              );
            })}
          </div>
          <p style={{ marginTop: "1.25rem", textAlign: "center", fontSize: ".88rem", fontWeight: 700, color: "#8b5a2b" }}>{t.how.disclaimer}</p>
        </div>
      </section>

      <section id="benefits" style={{ padding: "3.5rem 1rem", background: "#f8f6ef" }}>
        <div style={{ maxWidth: "72rem", margin: "0 auto" }}>
          <h2 style={{ margin: 0, textAlign: "center", fontSize: "clamp(1.6rem,3vw,2.2rem)", fontWeight: 900, color: "#1f4d2b" }}>{t.benefits.heading}</h2>
          <div style={{ marginTop: "2rem", display: "grid", gap: "1rem", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
            {t.benefits.items.map((b, i) => {
              const Icon = benefitIcons[i];
              return (
                <div key={b.title} className="card" style={{ padding: "1.25rem" }}>
                  <div style={{ marginBottom: ".65rem", width: 46, height: 46, borderRadius: 12, background: "#e8f5e9", color: "#1f4d2b", display: "grid", placeItems: "center" }}><Icon size={24} /></div>
                  <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800, color: "#14261a" }}>{b.title}</h3>
                  <p style={{ margin: ".35rem 0 0", fontSize: ".92rem", color: "#3f5245", lineHeight: 1.55 }}>{b.text}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section style={{ position: "relative", overflow: "hidden", padding: "4rem 1rem", background: "#1f4d2b" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/cta-green.jpg" alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        <div style={{ position: "absolute", inset: 0, background: "rgba(22,56,32,.72)" }} />
        <div style={{ position: "relative", zIndex: 1, maxWidth: "48rem", margin: "0 auto", textAlign: "center", color: "#fff" }}>
          <h2 style={{ margin: 0, fontSize: "clamp(1.5rem,3vw,2.2rem)", fontWeight: 900 }}>{t.cta.heading}</h2>
          <div style={{ marginTop: "1.5rem", display: "flex", flexWrap: "wrap", justifyContent: "center", gap: ".75rem" }}>
            <Link href="/register" className="btn-primary" style={{ background: "#fff", color: "#1f4d2b", boxShadow: "none" }}>{t.cta.register}</Link>
            <Link href="/login" className="btn-secondary">{t.cta.login}</Link>
          </div>
        </div>
      </section>
    </>
  );
}
