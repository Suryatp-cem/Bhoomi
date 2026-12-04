export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import {
  buildBhoomiSystemPrompt,
  callConfiguredLlm,
  normalizeChatLang,
  type ChatMsg,
  type JsonObj,
} from "@/lib/aiChat";
import { loadFarmerAiContext } from "@/lib/aiContextDb";

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, code: "unauthorized", error: "Please log in to use Bhoomi AI." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const language = normalizeChatLang(typeof body?.language === "string" ? body.language : "en");
    const clientContext = (body?.context && typeof body.context === "object" && !Array.isArray(body.context)
      ? body.context
      : {}) as JsonObj;

    let messages: ChatMsg[] = Array.isArray(body?.messages)
      ? (body.messages as Array<Record<string, unknown>>)
          .filter((m) => m && (m.role === "user" || m.role === "assistant"))
          .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content || "").slice(0, 4000) }))
      : [];

    const questionRaw =
      typeof body?.question === "string"
        ? body.question
        : typeof body?.message === "string"
          ? body.message
          : "";
    const question = questionRaw.trim();
    if (question) {
      const last = messages[messages.length - 1];
      if (!last || last.role !== "user" || last.content.trim() !== question) {
        messages = [...messages, { role: "user", content: question }];
      }
    }
    messages = messages.slice(-12);

    if (!messages.length || !messages.some((m) => m.role === "user" && m.content.trim())) {
      return NextResponse.json({ ok: false, code: "empty_question", error: "Please enter a question." }, { status: 400 });
    }

    const enrichedContext = await loadFarmerAiContext(farmer.farmerId, clientContext);
    const system = buildBhoomiSystemPrompt(language, enrichedContext);

    const llmRes = await callConfiguredLlm({ system, messages });
    if (!llmRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: llmRes.code,
          error: llmRes.error,
          provider: llmRes.provider ?? null,
        },
        { status: llmRes.status }
      );
    }

    return NextResponse.json({
      ok: true,
      answer: llmRes.text,
      reply: llmRes.text,
      provider: llmRes.provider,
      model: llmRes.model,
      language,
      context_summary: {
        farm_name: enrichedContext.farmName ?? null,
        crop_type: enrichedContext.cropType ?? null,
        soil_moisture: enrichedContext.soilMoisture ?? null,
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to generate AI response.";
    console.error("[BHOOMI AI] Unexpected route error:", msg);
    return NextResponse.json({ ok: false, code: "internal_error", error: msg }, { status: 500 });
  }
}
