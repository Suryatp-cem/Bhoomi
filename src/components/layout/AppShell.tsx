"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  Bell, CalendarClock, ChevronLeft, ChevronRight, CloudSun, Gauge, History, Languages,
  LayoutDashboard, Leaf, LogOut, Menu, Radio, Sprout, Tractor, UserCircle, X, BrainCircuit,
} from "lucide-react";
import { Brand } from "@/components/Brand";
import { BhoomiAiChatbot } from "@/components/BhoomiAiChatbot";
import { GlobalFarmSelector } from "@/components/GlobalFarmSelector";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { clearAuth } from "@/lib/demoAuth";
import { useI18n } from "@/lib/i18n";

type NavItem = { href: string; labelKey: string; icon: ReactNode };
type NavSection = { titleKey: string; items: NavItem[] };

const EXTRA_LABELS = {
  en: { todaySchedule: "Today's Schedule", alerts: "Alerts & Push", mobileHome: "Home", mobileToday: "Today", mobilePredict: "Predict", mobileAlerts: "Alerts" },
  hi: { todaySchedule: "आज का शेड्यूल", alerts: "अलर्ट और पुश", mobileHome: "होम", mobileToday: "आज", mobilePredict: "अनुमान", mobileAlerts: "अलर्ट" },
  kn: { todaySchedule: "ಇಂದಿನ ವೇಳಾಪಟ್ಟಿ", alerts: "ಎಚ್ಚರಿಕೆಗಳು", mobileHome: "ಹೋಮ್", mobileToday: "ಇಂದು", mobilePredict: "ಮುನ್ಸೂಚನೆ", mobileAlerts: "ಎಚ್ಚರಿಕೆ" },
} as const;

const sectionDefs: NavSection[] = [
  { titleKey: "main", items: [{ href: "/dashboard", labelKey: "dashboard", icon: <LayoutDashboard size={18} /> }, { href: "/today-schedule", labelKey: "todaySchedule", icon: <CalendarClock size={18} /> }] },
  { titleKey: "farm", items: [{ href: "/farms", labelKey: "farms", icon: <Tractor size={18} /> }, { href: "/crop-information", labelKey: "crop", icon: <Sprout size={18} /> }] },
  { titleKey: "monitoring", items: [
    { href: "/field-monitoring", labelKey: "field", icon: <Gauge size={18} /> },
    { href: "/sensor-management", labelKey: "sensorMgmt", icon: <Radio size={18} /> },
    { href: "/sensor-history", labelKey: "sensorHistory", icon: <History size={18} /> },
    { href: "/weather", labelKey: "weather", icon: <CloudSun size={18} /> },
    { href: "/alerts", labelKey: "alerts", icon: <Bell size={18} /> },
  ]},
  { titleKey: "irrigation", items: [
    { href: "/irrigation-prediction", labelKey: "irrigation", icon: <BrainCircuit size={18} /> },
  ]},
  { titleKey: "account", items: [{ href: "/profile", labelKey: "profile", icon: <UserCircle size={18} /> }, { href: "/language-settings", labelKey: "language", icon: <Languages size={18} /> }] },
];

const titleMap: Record<string, string> = {
  "/dashboard":"dashboard","/today-schedule":"todaySchedule","/alerts":"alerts","/farms":"farms","/crop-information":"crop","/field-monitoring":"field","/sensor-management":"sensorMgmt",
  "/sensor-history":"sensorHistory","/weather":"weather","/irrigation-prediction":"irrigation","/irrigation-schedule":"irrigation",
  "/water-requirement":"water","/irrigation-recommendations":"recommendations","/dataset-management":"dataset","/ml-model":"dataset",
  "/prediction-history":"dataset","/profile":"profile","/language-settings":"language","/sensor-data-input":"sensorData","/farm-registration":"farmReg",
  "/sensor-registration":"sensorMgmt",
};

function isActive(pathname: string, href: string) { return pathname === href || pathname.startsWith(href + "/"); }

export function AppShell({ title, children }: { title?: string; children: ReactNode }) {
  const pathname = usePathname();
  const { lang, t } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const a = t.app;
  const extra = EXTRA_LABELS[lang] ?? EXTRA_LABELS.en;

  const logout = async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      await fetch("/api/logout", { method: "POST", credentials: "include", signal: controller.signal });
    } catch {
      // Ignore network errors / timeouts — still clear local state and redirect
    } finally {
      clearTimeout(timeout);
      clearAuth();
      window.location.href = "/login";
    }
  };

  const titleKey = titleMap[pathname];
  const computedTitle =
    title ||
    (titleKey === "todaySchedule"
      ? extra.todaySchedule
      : titleKey === "alerts"
        ? extra.alerts
        : titleKey
          ? a.titles[titleKey as keyof typeof a.titles]
          : undefined);

  const nav = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col">
      <div className={`flex items-center ${collapsed ? "justify-center px-2" : "justify-between px-4"} py-5 border-b border-[var(--obsidian-border)]`}>
        {!collapsed && (
          <div className="flex items-center gap-2">
            <Brand light href="/dashboard" />
          </div>
        )}
        {collapsed && <Leaf className="h-6 w-6 text-[var(--gold)]" />}
        <button type="button" onClick={() => setCollapsed((v) => !v)} className="hidden lg:inline-flex items-center justify-center rounded-md p-2 text-[var(--text-secondary)] hover:text-[var(--gold)] hover:bg-[var(--obsidian-card-hi)]" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto px-2 py-3">
        {sectionDefs.map((section) => (
          <div key={section.titleKey} className="mb-4">
            {!collapsed && <div className="px-3 pb-1 text-[10px] font-semibold tracking-widest text-[var(--text-muted)] uppercase">{a.sections[section.titleKey as keyof typeof a.sections]}</div>}
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActive(pathname, item.href);
                const label =
                  item.labelKey === "todaySchedule"
                    ? extra.todaySchedule
                    : item.labelKey === "alerts"
                      ? extra.alerts
                      : a.nav[item.labelKey as keyof typeof a.nav];
                return (
                  <Link key={item.href} href={item.href} onClick={onNavigate} title={collapsed ? label : undefined} className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-all ${active ? "bg-[var(--gold)] text-[#17191B]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--obsidian-card-hi)]"} ${collapsed ? "justify-center" : ""}`}>
                    <span className={`shrink-0 ${active ? "text-[#17191B]" : "text-[var(--text-secondary)]"}`}>{item.icon}</span>
                    {!collapsed && <span className={`truncate ${active ? "font-bold text-[#17191B]" : ""}`}>{label}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-[var(--obsidian-border)] p-3 mt-auto">
        <button type="button" onClick={logout} title={collapsed ? t.common.logout : undefined} className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-all text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--obsidian-card-hi)] ${collapsed ? "justify-center" : ""}`}>
          <LogOut size={18} className="text-[var(--text-secondary)]" />{!collapsed && <span className="text-[var(--text-secondary)]">{t.common.logout}</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--obsidian)]">
      <aside className={`fixed inset-y-0 left-0 z-40 hidden lg:block bg-[var(--obsidian-dark)] text-[var(--text-primary)] transition-all duration-300 ${collapsed ? "w-20" : "w-72"}`}>{nav()}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-[var(--obsidian-dark)] text-[var(--text-primary)] shadow-2xl">
            <button type="button" onClick={() => setMobileOpen(false)} className="absolute right-2 top-3 rounded-md p-2 text-[var(--text-secondary)] hover:text-[var(--gold)]" aria-label={t.common.close}><X size={18} /></button>
            {nav(() => setMobileOpen(false))}
          </aside>
        </div>
      )}
      <div className={`${collapsed ? "lg:pl-20" : "lg:pl-72"} min-h-screen transition-all duration-300`}>
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 sm:gap-3 border-b border-[var(--obsidian-border)] bg-[var(--obsidian-dark)]/90 px-4 py-3 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} className="inline-flex items-center justify-center rounded-md border border-[var(--obsidian-border)]/50 p-2 text-[var(--text-secondary)] hover:text-[var(--gold)] lg:hidden" aria-label={t.common.menu}><Menu size={20} /></button>
            {computedTitle && <h1 className="text-lg font-semibold text-[var(--text-primary)] sm:text-xl tracking-tight">{computedTitle}</h1>}
          </div>
          <div className="flex items-center gap-2"><GlobalFarmSelector /><LanguageSwitcher /></div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 pb-24 sm:py-8 lg:pb-8">{children}</main>
      </div>
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-[var(--obsidian-border)] bg-[var(--obsidian-dark)]/95 backdrop-blur-md lg:hidden"
      >
        {[
          { href: "/dashboard", label: extra.mobileHome, icon: <LayoutDashboard size={20} /> },
          { href: "/today-schedule", label: extra.mobileToday, icon: <CalendarClock size={20} /> },
          { href: "/irrigation-prediction", label: extra.mobilePredict, icon: <BrainCircuit size={20} /> },
          { href: "/alerts", label: extra.mobileAlerts, icon: <Bell size={20} /> },
        ].map((tab) => {
          const active = isActive(pathname, tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-all ${active ? "text-[var(--gold)] bg-[rgba(197,164,109,.08)]" : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--obsidian-card-hi)]"}`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>
      {!isActive(pathname, "/irrigation-prediction") && <BhoomiAiChatbot />}
    </div>
  );
}
