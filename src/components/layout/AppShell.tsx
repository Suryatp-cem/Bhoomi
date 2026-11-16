"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  ChevronLeft, ChevronRight, CloudSun, Droplets, Gauge, History, Languages,
  LayoutDashboard, Leaf, LogOut, Menu, Radio, Sprout, Tractor, UserCircle, Waves, X, BrainCircuit,
} from "lucide-react";
import { Brand } from "@/components/Brand";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { clearAuth } from "@/lib/demoAuth";
import { useI18n } from "@/lib/i18n";

type NavItem = { href: string; labelKey: string; icon: ReactNode };
type NavSection = { titleKey: string; items: NavItem[] };

const sectionDefs: NavSection[] = [
  { titleKey: "main", items: [{ href: "/dashboard", labelKey: "dashboard", icon: <LayoutDashboard size={18} /> }] },
  { titleKey: "farm", items: [{ href: "/farms", labelKey: "farms", icon: <Tractor size={18} /> }, { href: "/crop-information", labelKey: "crop", icon: <Sprout size={18} /> }] },
  { titleKey: "monitoring", items: [
    { href: "/field-monitoring", labelKey: "field", icon: <Gauge size={18} /> },
    { href: "/sensor-management", labelKey: "sensorMgmt", icon: <Radio size={18} /> },
    { href: "/sensor-history", labelKey: "sensorHistory", icon: <History size={18} /> },
    { href: "/weather", labelKey: "weather", icon: <CloudSun size={18} /> },
  ]},
  { titleKey: "irrigation", items: [
    { href: "/irrigation-prediction", labelKey: "irrigation", icon: <BrainCircuit size={18} /> },
    { href: "/water-requirement", labelKey: "water", icon: <Waves size={18} /> },
    { href: "/irrigation-recommendations", labelKey: "recommendations", icon: <Droplets size={18} /> },
  ]},
  { titleKey: "account", items: [{ href: "/profile", labelKey: "profile", icon: <UserCircle size={18} /> }, { href: "/language-settings", labelKey: "language", icon: <Languages size={18} /> }] },
];

const titleMap: Record<string, string> = {
  "/dashboard":"dashboard","/farms":"farms","/crop-information":"crop","/field-monitoring":"field","/sensor-management":"sensorMgmt",
  "/sensor-history":"sensorHistory","/weather":"weather","/irrigation-prediction":"irrigation","/irrigation-schedule":"irrigation",
  "/water-requirement":"water","/irrigation-recommendations":"recommendations","/dataset-management":"dataset","/ml-model":"dataset",
  "/prediction-history":"dataset","/profile":"profile","/language-settings":"language","/sensor-data-input":"sensorData","/farm-registration":"farmReg",
  "/sensor-registration":"sensorMgmt",
};

function isActive(pathname: string, href: string) { return pathname === href || pathname.startsWith(href + "/"); }

export function AppShell({ title, children }: { title?: string; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const a = t.app;

  const logout = async () => {
    try { await fetch("/api/logout", { method: "POST" }); } finally { clearAuth(); router.replace("/login"); }
  };

  const computedTitle = title || (titleMap[pathname] ? a.titles[titleMap[pathname] as keyof typeof a.titles] : undefined);

  const nav = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col">
      <div className={`flex items-center ${collapsed ? "justify-center px-2" : "justify-between px-4"} py-4 border-b border-white/10`}>
        {!collapsed && <Brand light href="/dashboard" />}
        {collapsed && <Leaf className="h-6 w-6 text-white" />}
        <button type="button" onClick={() => setCollapsed((v) => !v)} className="hidden lg:inline-flex items-center justify-center rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto px-2 py-3">
        {sectionDefs.map((section) => (
          <div key={section.titleKey} className="mb-4">
            {!collapsed && <div className="px-3 pb-1 text-[11px] font-bold tracking-wider text-white/50">{a.sections[section.titleKey as keyof typeof a.sections]}</div>}
            <div className="space-y-1">
              {section.items.map((item) => {
                const active = isActive(pathname, item.href);
                const label = a.nav[item.labelKey as keyof typeof a.nav];
                return (
                  <Link key={item.href} href={item.href} onClick={onNavigate} title={collapsed ? label : undefined} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${active ? "bg-[#3d8b40] text-white" : "text-white/80 hover:bg-white/10 hover:text-white"} ${collapsed ? "justify-center" : ""}`}>
                    <span className="shrink-0">{item.icon}</span>
                    {!collapsed && <span className="truncate">{label}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/10 p-2">
        <button type="button" onClick={logout} title={collapsed ? t.common.logout : undefined} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-white/80 hover:bg-red-500/20 hover:text-white ${collapsed ? "justify-center" : ""}`}>
          <LogOut size={18} />{!collapsed && <span>{t.common.logout}</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--cream)]">
      <aside className={`fixed inset-y-0 left-0 z-40 hidden lg:block bg-[var(--forest)] text-white transition-all duration-200 ${collapsed ? "w-20" : "w-72"}`}>{nav()}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-[var(--forest)] text-white shadow-xl">
            <button type="button" onClick={() => setMobileOpen(false)} className="absolute right-2 top-3 rounded-lg p-2 text-white/80 hover:bg-white/10" aria-label={t.common.close}><X size={18} /></button>
            {nav(() => setMobileOpen(false))}
          </aside>
        </div>
      )}
      <div className={`${collapsed ? "lg:pl-20" : "lg:pl-72"} min-h-screen transition-all duration-200`}>
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[var(--forest)]/10 bg-[var(--cream)]/95 px-4 py-3 backdrop-blur">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} className="inline-flex items-center justify-center rounded-lg border border-[var(--forest)]/15 p-2 text-[var(--forest)] lg:hidden" aria-label={t.common.menu}><Menu size={20} /></button>
            {computedTitle && <h1 className="text-lg font-black text-[var(--forest)] sm:text-xl">{computedTitle}</h1>}
          </div>
          <div className="flex items-center gap-2"><LanguageSwitcher /></div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
