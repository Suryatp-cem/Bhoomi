"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { Brand } from "./Brand";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { useI18n } from "@/lib/i18n";

export function SiteNav() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const items = [
    { href: "#home", label: t.nav.home },
    { href: "#about", label: t.nav.about },
    { href: "#how", label: t.nav.how },
    { href: "#benefits", label: t.nav.benefits },
  ];

  return (
    <header style={{ position: "sticky", top: 0, zIndex: 50, background: scrolled ? "rgba(22,56,32,.97)" : "#1f4d2b", boxShadow: scrolled ? "0 8px 24px rgba(0,0,0,.12)" : "none", backdropFilter: "blur(6px)" }}>
      <div style={{ maxWidth: "72rem", margin: "0 auto", padding: ".7rem 1rem", display: "flex", alignItems: "center", justifyContent: "space-between", gap: ".75rem" }}>
        <Brand light href="/" />
        <nav className="hidden lg:flex" style={{ alignItems: "center", gap: ".25rem" }} aria-label="Main">
          {items.map((i) => (
            <a key={i.href} href={i.href} style={{ padding: ".5rem .75rem", borderRadius: 10, fontSize: ".9rem", fontWeight: 700, color: "#ecfdf3", textDecoration: "none" }}>{i.label}</a>
          ))}
        </nav>
        <div className="hidden md:flex" style={{ alignItems: "center", gap: ".5rem" }}>
          <LanguageSwitcher />
          <Link href="/login" style={{ padding: ".55rem .9rem", borderRadius: 10, border: "1.5px solid rgba(255,255,255,.35)", color: "#fff", fontWeight: 700, fontSize: ".88rem", textDecoration: "none" }}>{t.common.login}</Link>
          <Link href="/register" style={{ padding: ".55rem .9rem", borderRadius: 10, background: "#fff", color: "#1f4d2b", fontWeight: 800, fontSize: ".88rem", textDecoration: "none" }}>{t.common.register}</Link>
        </div>
        <button className="md:hidden" onClick={() => setOpen((v) => !v)} aria-label={open ? t.common.close : t.common.menu} aria-expanded={open} style={{ background: "transparent", border: "none", color: "#fff", padding: 8, cursor: "pointer" }}>
          {open ? <X /> : <Menu />}
        </button>
      </div>
      {open && (
        <div className="md:hidden" style={{ borderTop: "1px solid rgba(255,255,255,.12)", background: "#163820", padding: "0 1rem 1rem" }}>
          <nav style={{ display: "flex", flexDirection: "column", padding: ".5rem 0" }}>
            {items.map((i) => (<a key={i.href} href={i.href} onClick={() => setOpen(false)} style={{ padding: ".75rem .5rem", color: "#ecfdf3", fontWeight: 700, textDecoration: "none" }}>{i.label}</a>))}
          </nav>
          <div style={{ display: "flex", flexDirection: "column", gap: ".5rem" }}>
            <LanguageSwitcher />
            <Link href="/login" onClick={() => setOpen(false)} className="btn-secondary" style={{ textAlign: "center", textDecoration: "none" }}>{t.common.login}</Link>
            <Link href="/register" onClick={() => setOpen(false)} className="btn-primary" style={{ justifyContent: "center", textDecoration: "none" }}>{t.common.register}</Link>
          </div>
        </div>
      )}
    </header>
  );
}
