export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { normalizeChatLang, speakWithAi } from "@/lib/aiChat";

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, code: "unauthorized", error: "Please log in to listen to audio." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text) {
      return NextResponse.json({ ok: false, code: "empty_text", error: "Please provide text to read aloud." }, { status: 400 });
    }

    const language = normalizeChatLang(typeof body?.language === "string" ? body.language : "en");
    const res = await speakWithAi({ text, language });
    if (!res.ok) {
      return NextResponse.json({ ok: false, code: res.code, error: res.error, provider: res.provider ?? null }, { status: res.status });
    }

    return NextResponse.json({
      ok: true,
      audioBase64: res.audioBase64,
      mimeType: res.mimeType,
      provider: res.provider,
      model: res.model,
      language: res.language,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to generate speech.";
    return NextResponse.json({ ok: false, code: "internal_error", error: msg }, { status: 500 });
  }
}
