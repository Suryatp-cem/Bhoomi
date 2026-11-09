"use client";
import { Brand } from "./Brand";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { useI18n } from "@/lib/i18n";

export function SiteFooter() {
  const { t } = useI18n();
  return (
    <footer style={{ background: "#163820", color: "#ecfdf3" }}>
      <div style={{ maxWidth: "72rem", margin: "0 auto", padding: "2.5rem 1rem", display: "grid", gap: "1.5rem", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <div>
          <Brand light />
          <p style={{ marginTop: ".75rem", fontSize: ".9rem", color: "rgba(236,253,243,.88)", lineHeight: 1.6 }}>{t.footer.desc}</p>
        </div>
        <div>
          <h3 style={{ margin: 0, color: "#fff", fontWeight: 800 }}>BHOOMI</h3>
          <div style={{ marginTop: ".75rem", display: "flex", flexDirection: "column", gap: ".45rem", fontSize: ".9rem" }}>
            <a href="/#home" style={{ color: "inherit", textDecoration: "none" }}>{t.common.home}</a>
            <a href="/#about" style={{ color: "inherit", textDecoration: "none" }}>{t.common.about}</a>
            <a href="/login" style={{ color: "inherit", textDecoration: "none" }}>{t.common.login}</a>
            <a href="/register" style={{ color: "inherit", textDecoration: "none" }}>{t.common.register}</a>
          </div>
        </div>
        <div>
          <h3 style={{ margin: 0, color: "#fff", fontWeight: 800 }}>{t.common.language}</h3>
          <div style={{ marginTop: ".75rem" }}><LanguageSwitcher /></div>
        </div>
      </div>
      <div style={{ borderTop: "1px solid rgba(255,255,255,.1)", padding: ".9rem 1rem", textAlign: "center", fontSize: ".8rem", color: "rgba(236,253,243,.75)" }}>{t.footer.copy}</div>
    </footer>
  );
}
