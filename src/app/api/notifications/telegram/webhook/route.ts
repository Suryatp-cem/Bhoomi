export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import {
  processTelegramUpdate,
  type TelegramIncomingUpdate,
  verifyTelegramWebhookSecret,
} from "@/lib/telegram";

export async function POST(req: Request) {
  try {
    const headerSecret = req.headers.get("x-telegram-bot-api-secret-token");
    if (!verifyTelegramWebhookSecret(headerSecret)) {
      return NextResponse.json({ ok: false, error: "Unauthorized webhook signature." }, { status: 401 });
    }

    const update = (await req.json().catch(() => null)) as TelegramIncomingUpdate | null;
    if (!update || typeof update !== "object") {
      return NextResponse.json({ ok: false, error: "Invalid Telegram update payload." }, { status: 400 });
    }

    const result = await processTelegramUpdate(update);
    return NextResponse.json({ ok: true, ...result });
  } catch {
    return NextResponse.json({ ok: false, error: "Webhook processing failed." }, { status: 500 });
  }
}
