export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import {
  createTelegramLinkToken,
  getTelegramConfig,
  getTelegramDeepLink,
  maskTelegramChatId,
  syncTelegramUpdatesFromPolling,
  verifyTelegramBotConnection,
} from "@/lib/telegram";

export async function GET(req: Request) {
  const farmer = await getSessionFarmer();
  if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

  const url = new URL(req.url);
  const shouldSync = url.searchParams.get("sync") === "1";
  const shouldVerifyBot = url.searchParams.get("verify") === "1";

  const cfg = getTelegramConfig();

  let farmerTg = await queryOne<{
    telegram_chat_id: string | null;
    telegram_username: string | null;
    telegram_first_name: string | null;
    telegram_connected_at: string | null;
    telegram_notifications_enabled: boolean | null;
  }>(
    `SELECT telegram_chat_id, telegram_username, telegram_first_name,
            telegram_connected_at::text, COALESCE(telegram_notifications_enabled, TRUE) AS telegram_notifications_enabled
       FROM farms WHERE id = $1 LIMIT 1`,
    [farmer.farmerId]
  ).catch(() => null);

  if (cfg.configured && (!farmerTg?.telegram_chat_id || shouldSync)) {
    const syncRes = await syncTelegramUpdatesFromPolling().catch(() => ({ synced: 0, linkedAny: false }));
    if (syncRes.linkedAny || syncRes.synced > 0) {
      farmerTg = await queryOne<{
        telegram_chat_id: string | null;
        telegram_username: string | null;
        telegram_first_name: string | null;
        telegram_connected_at: string | null;
        telegram_notifications_enabled: boolean | null;
      }>(
        `SELECT telegram_chat_id, telegram_username, telegram_first_name,
                telegram_connected_at::text, COALESCE(telegram_notifications_enabled, TRUE) AS telegram_notifications_enabled
           FROM farms WHERE id = $1 LIMIT 1`,
        [farmer.farmerId]
      ).catch(() => null);
    }
  }

  const botCheck = shouldVerifyBot && cfg.configured ? await verifyTelegramBotConnection() : null;
  const linked = Boolean(farmerTg?.telegram_chat_id);

  return NextResponse.json({
    ok: true,
    configured: cfg.configured,
    botUsername: botCheck?.username || cfg.botUsername,
    botDeepLink: getTelegramDeepLink(botCheck?.username || cfg.botUsername),
    botReachable: botCheck ? botCheck.ok : cfg.configured,
    linked,
    chatIdMasked: maskTelegramChatId(farmerTg?.telegram_chat_id),
    telegramUsername: farmerTg?.telegram_username ? `@${farmerTg.telegram_username.replace(/^@/, "")}` : null,
    telegramFirstName: farmerTg?.telegram_first_name ?? null,
    connectedAt: farmerTg?.telegram_connected_at ?? null,
    notificationsEnabled: farmerTg?.telegram_notifications_enabled !== false,
    error: botCheck?.error || cfg.error,
  });
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const cfg = getTelegramConfig();
    if (!cfg.configured) {
      return NextResponse.json(
        { ok: false, error: cfg.error || "Telegram bot is not configured on the server." },
        { status: 503 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as { farmRecordId?: number };
    const farmRecordId =
      body.farmRecordId != null && Number.isFinite(Number(body.farmRecordId)) && Number(body.farmRecordId) > 0
        ? Number(body.farmRecordId)
        : null;

    if (farmRecordId) {
      const owned = await queryOne<{ id: number }>(
        `SELECT id FROM crop_history WHERE id = $1 AND farm_id = $2`,
        [farmRecordId, farmer.farmerId]
      );
      if (!owned) return NextResponse.json({ ok: false, error: "Farm record not found." }, { status: 404 });
    }

    const { token, expiresAt } = await createTelegramLinkToken(farmer.farmerId, farmRecordId);
    const deepLink = getTelegramDeepLink(cfg.botUsername, token);

    return NextResponse.json({
      ok: true,
      botUsername: cfg.botUsername,
      deepLink,
      expiresAt,
      startCommand: `/start ${token}`,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to generate Telegram link." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const farmer = await getSessionFarmer();
  if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

  await execute(
    `UPDATE farms
        SET telegram_chat_id = NULL,
            telegram_username = NULL,
            telegram_first_name = NULL,
            telegram_connected_at = NULL
      WHERE id = $1`,
    [farmer.farmerId]
  );

  await execute(
    `UPDATE alert_notification_settings
        SET telegram_enabled = FALSE,
            telegram_chat_id = NULL,
            updated_at = NOW()
      WHERE farmer_id = $1`,
    [farmer.farmerId]
  ).catch(() => undefined);

  return NextResponse.json({ ok: true, linked: false });
}
