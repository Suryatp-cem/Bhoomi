"use client";
import Link from "next/link";
import { useEffect } from "react";
import { Droplets, Sprout, ClipboardList, Radio, Leaf, Lightbulb, Tractor, Cpu, BarChart3, CloudSun } from "lucide-react";
import { useI18n } from "@/lib/i18n";

function useReveal() {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".reveal"));
    if (!("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("revealed"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("revealed");
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -30px 0px" }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

export function HomeSections() {
  const { t } = useI18n();
  useReveal();
  const stepIcons = [Tractor, Cpu, BarChart3, CloudSun];
  const benefitIcons = [Droplets, Sprout, ClipboardList, Radio, Leaf, Lightbulb];

  return (
    <>
      <section id="about" style={{ padding: "4rem 1rem", background: "#f8f6ef" }}>
        <div style={{ maxWidth: "72rem", margin: "0 auto", display: "grid", gap: "1.75rem", alignItems: "center" }} className="md:grid-cols-2">
          <div className="reveal">
            <span style={{ display: "inline-block", fontSize: ".78rem", fontWeight: 800, letterSpacing: ".08em", color: "#3d8b40", marginBottom: ".4rem" }}>BHOOMI</span>
            <h2 style={{ margin: 0, fontSize: "clamp(1.7rem,3vw,2.3rem)", fontWeight: 900, color: "#1f4d2b", lineHeight: 1.15 }}>{t.about.heading}</h2>
            <p style={{ marginTop: ".9rem", fontSize: "1.05rem", lineHeight: 1.75, color: "#24382a" }}>{t.about.body}</p>
          </div>
          <div className="reveal card card-hover" style={{ position: "relative", minHeight: 260, borderRadius: 20, overflow: "hidden", padding: 0 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/about-farm.jpg" alt={t.about.heading} style={{ width: "100%", height: "100%", minHeight: 260, objectFit: "cover" }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to top, rgba(22,56,32,.25), transparent 40%)" }} />
          </div>
        </div>
      </section>

      <section id="how" style={{ padding: "4rem 1rem", background: "linear-gradient(180deg, #ffffff 0%, #f7faf7 100%)" }}>
        <div style={{ maxWidth: "72rem", margin: "0 auto" }}>
          <h2 className="reveal" style={{ margin: 0, textAlign: "center", fontSize: "clamp(1.7rem,3vw,2.3rem)", fontWeight: 900, color: "#1f4d2b" }}>{t.how.heading}</h2>
          <div style={{ marginTop: "2.2rem", display: "grid", gap: "1.1rem", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            {t.how.steps.map((s, i) => {
              const Icon = stepIcons[i];
              return (
                <div key={s.title} className="card card-hover reveal" style={{ padding: "1.35rem 1.2rem", textAlign: "center", transitionDelay: `${i * 60}ms` }}>
                  <div className="soft-gradient" style={{ margin: "0 auto .8rem", width: 58, height: 58, borderRadius: 16, color: "#1f4d2b", display: "grid", placeItems: "center", boxShadow: "0 6px 14px rgba(61,139,64,.12)" }}><Icon size={28} /></div>
                  <div style={{ fontSize: ".75rem", fontWeight: 900, color: "#3d8b40", letterSpacing: ".08em" }}>STEP {i + 1}</div>
                  <h3 style={{ margin: ".2rem 0 0", fontSize: "1.08rem", fontWeight: 800, color: "#14261a" }}>{s.title}</h3>
                  <p style={{ margin: ".45rem 0 0", fontSize: ".93rem", color: "#3f5245", lineHeight: 1.6 }}>{s.text}</p>
                </div>
              );
            })}
          </div>
          <p className="reveal" style={{ marginTop: "1.4rem", textAlign: "center", fontSize: ".88rem", fontWeight: 700, color: "#8b5a2b" }}>{t.how.disclaimer}</p>
        </div>
      </section>

      <section id="benefits" style={{ padding: "4rem 1rem", background: "#f8f6ef" }}>
        <div style={{ maxWidth: "72rem", margin: "0 auto" }}>
          <h2 className="reveal" style={{ margin: 0, textAlign: "center", fontSize: "clamp(1.7rem,3vw,2.3rem)", fontWeight: 900, color: "#1f4d2b" }}>{t.benefits.heading}</h2>
          <div style={{ marginTop: "2.2rem", display: "grid", gap: "1.1rem", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
            {t.benefits.items.map((b, i) => {
              const Icon = benefitIcons[i];
              return (
                <div key={b.title} className="card card-hover reveal" style={{ padding: "1.3rem", transitionDelay: `${i * 40}ms` }}>
                  <div style={{ marginBottom: ".7rem", width: 48, height: 48, borderRadius: 14, background: "linear-gradient(135deg, #e8f5e9, #f3fbf4)", color: "#1f4d2b", display: "grid", placeItems: "center", boxShadow: "0 4px 10px rgba(61,139,64,.1)" }}><Icon size={24} /></div>
                  <h3 style={{ margin: 0, fontSize: "1.06rem", fontWeight: 800, color: "#14261a" }}>{b.title}</h3>
                  <p style={{ margin: ".4rem 0 0", fontSize: ".93rem", color: "#3f5245", lineHeight: 1.6 }}>{b.text}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section style={{ position: "relative", overflow: "hidden", padding: "4.5rem 1rem", background: "#1f4d2b" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/cta-green.jpg" alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: "scale(1.02)" }} />
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(120deg, rgba(22,56,32,.82), rgba(22,56,32,.62))" }} />
        <div className="reveal" style={{ position: "relative", zIndex: 1, maxWidth: "48rem", margin: "0 auto", textAlign: "center", color: "#fff" }}>
          <h2 style={{ margin: 0, fontSize: "clamp(1.6rem,3vw,2.3rem)", fontWeight: 900, lineHeight: 1.2 }}>{t.cta.heading}</h2>
          <div style={{ marginTop: "1.6rem", display: "flex", flexWrap: "wrap", justifyContent: "center", gap: ".8rem" }}>
            <Link href="/register" className="btn-primary" style={{ background: "#fff", color: "#1f4d2b", boxShadow: "0 8px 20px rgba(0,0,0,.15)" }}>{t.cta.register}</Link>
            <Link href="/login" className="btn-secondary">{t.cta.login}</Link>
          </div>
        </div>
      </section>
    </>
  );
}
