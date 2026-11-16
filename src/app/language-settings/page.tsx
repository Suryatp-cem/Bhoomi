"use client";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { useI18n } from "@/lib/i18n";

export default function LanguageSettingsPage() { return <SessionGuard><Page /></SessionGuard>; }
function Page() {
  const { lang } = useI18n();
  const name = lang === "hi" ? "हिन्दी" : lang === "kn" ? "ಕನ್ನಡ" : "English";
  const texts = {
    en: { title: "Language Settings", heading: "Preferred language", desc: "Choose the application language. Your selection is saved on this device and applied across pages that support translations.", current: "Current", note: "Navigation and dashboard labels change immediately. Some module content may still appear in English where translations are not yet provided." },
    hi: { title: "भाषा सेटिंग्स", heading: "पसंदीदा भाषा", desc: "एप्लिकेशन की भाषा चुनें। आपका चयन इस डिवाइस पर सहेजा जाएगा और जिन पेजों पर अनुवाद उपलब्ध है उन पर लागू होगा।", current: "वर्तमान", note: "नेविगेशन और डैशबोर्ड लेबल तुरंत बदल जाते हैं। जहाँ अनुवाद उपलब्ध नहीं है वहाँ कुछ सामग्री अंग्रेज़ी में दिख सकती है।" },
    kn: { title: "ಭಾಷಾ ಸೆಟ್ಟಿಂಗ್‌ಗಳು", heading: "ಆದ್ಯತೆಯ ಭಾಷೆ", desc: "ಅಪ್ಲಿಕೇಶನ್ ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ. ನಿಮ್ಮ ಆಯ್ಕೆಯನ್ನು ಈ ಸಾಧನದಲ್ಲಿ ಉಳಿಸಲಾಗುತ್ತದೆ ಮತ್ತು ಅನುವಾದಗಳಿರುವ ಪುಟಗಳಲ್ಲಿ ಅನ್ವಯಿಸಲಾಗುತ್ತದೆ.", current: "ಪ್ರಸ್ತುತ", note: "ನ್ಯಾವಿಗೇಶನ್ ಮತ್ತು ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಲೇಬಲ್‌ಗಳು ತಕ್ಷಣ ಬದಲಾಗುತ್ತವೆ. ಅನುವಾದ ಲಭ್ಯವಿಲ್ಲದ ಕೆಲವು ವಿಷಯ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಕಾಣಿಸಬಹುದು." },
  }[lang];

  return (
    <AppShell title={texts.title}>
      <div className="card p-6 max-w-2xl">
        <h2 className="text-xl font-black text-[var(--forest)]">{texts.heading}</h2>
        <p className="mt-2 text-sm text-[var(--ink)]/70">{texts.desc}</p>
        <div className="mt-4 flex items-center gap-3"><LanguageSwitcher /><span className="text-sm font-semibold">{texts.current}: {name}</span></div>
        <ul className="mt-4 list-disc pl-5 text-sm text-[var(--ink)]/80 space-y-1"><li>English</li><li>हिन्दी (Hindi)</li><li>ಕನ್ನಡ (Kannada)</li></ul>
        <p className="mt-4 text-xs text-[var(--ink)]/60">{texts.note}</p>
      </div>
    </AppShell>
  );
}
