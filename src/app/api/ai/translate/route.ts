export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { normalizeChatLang, translateWithSarvam } from "@/lib/aiChat";

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, code: "unauthorized", error: "Please log in to translate recommendations." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text) {
      return NextResponse.json({ ok: false, code: "empty_text", error: "Please provide text to translate." }, { status: 400 });
    }

    const targetLanguage = normalizeChatLang(typeof body?.targetLanguage === "string" ? body.targetLanguage : "en");
    const sourceLanguage = typeof body?.sourceLanguage === "string" ? normalizeChatLang(body.sourceLanguage) : "en";

    const res = await translateWithSarvam({ text, sourceLanguage, targetLanguage });
    if (!res.ok) {
      return NextResponse.json({ ok: false, code: res.code, error: res.error }, { status: res.status });
    }

    return NextResponse.json({
      ok: true,
      translatedText: res.translatedText,
      model: res.model,
      sourceLanguage: res.sourceLanguage,
      targetLanguage: res.targetLanguage,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to translate text.";
    return NextResponse.json({ ok: false, code: "internal_error", error: msg }, { status: 500 });
  }
}
