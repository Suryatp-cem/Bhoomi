import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execute, query, queryOne } from "@/lib/db";

const TELEGRAM_API_BASE = "https://api.telegram.org";

const RUNTIME_TELEGRAM_KEYS = new Set([
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_BOT_USERNAME",
  "TELEGRAM_WEBHOOK_SECRET",
]);

export function getTelegramRuntimeEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  if (baseEnv.NODE_ENV === "test") return baseEnv;
  const merged: NodeJS.ProcessEnv = { ...baseEnv };
  try {
    const envPath = path.join(/* turbopackIgnore: true */ process.cwd(), ".env.local");
    if (!fs.existsSync(envPath)) return merged;
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!RUNTIME_TELEGRAM_KEYS.has(key)) continue;
      merged[key] = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    }
  } catch {
    // Non-fatal fallback to process.env
  }
  return merged;
}

export function redactTelegramToken(text: string | null | undefined): string {
  const s = (text || "").trim();
  if (!s) return "";
  return s
    .replace(/\/bot\d+:[A-Za-z0-9_-]+/gi, "/bot[REDACTED]")
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/g, "[REDACTED_TOKEN]");
}

export function maskTelegramChatId(chatId: string | null | undefined): string | null {
  const raw = (chatId || "").trim();
  if (!raw) return null;
  if (raw.startsWith("@")) return raw;
  if (raw.length <= 5) return "***";
  return `${raw.slice(0, 3)}***${raw.slice(-3)}`;
}

export function isValidTelegramChatId(chatId: string | null | undefined): boolean {
  const raw = (chatId || "").trim();
  return /^-?\d{4,20}$/.test(raw) || /^@[A-Za-z0-9_]{5,32}$/.test(raw);
}

export interface TelegramConfigStatus {
  configured: boolean;
  botUsername: string;
  webhookSecretConfigured: boolean;
  error: string | null;
}

export function getTelegramConfig(env: NodeJS.ProcessEnv = getTelegramRuntimeEnv()): TelegramConfigStatus {
  const token = (env.TELEGRAM_BOT_TOKEN || "").trim();
  const botUsername = (env.TELEGRAM_BOT_USERNAME || "").trim().replace(/^@+/, "");
  const webhookSecret = (env.TELEGRAM_WEBHOOK_SECRET || "").trim();

  const missing: string[] = [];
  if (!token || /paste_your_bot_token/i.test(token)) missing.push("TELEGRAM_BOT_TOKEN");
  if (!botUsername || /your_bot_username/i.test(botUsername)) missing.push("TELEGRAM_BOT_USERNAME");

  const configured = missing.length === 0;
  return {
    configured,
    botUsername: botUsername || "BhoomiFarmAlertsBot",
    webhookSecretConfigured: Boolean(webhookSecret),
    error: configured ? null : `Missing ${missing.join(", ")} in .env.local.`,
  };
}

export function getTelegramDeepLink(botUsername: string, startToken?: string | null): string {
  const cleanUser = botUsername.trim().replace(/^@+/, "") || "BhoomiFarmAlertsBot";
  const cleanToken = (startToken || "").trim();
  return cleanToken ? `https://t.me/${cleanUser}?start=${encodeURIComponent(cleanToken)}` : `https://t.me/${cleanUser}`;
}

export function escapeTelegramHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function getBotTokenInternal(env: NodeJS.ProcessEnv = getTelegramRuntimeEnv()): string {
  return (env.TELEGRAM_BOT_TOKEN || "").trim();
}

export async function verifyTelegramBotConnection(
  env: NodeJS.ProcessEnv = getTelegramRuntimeEnv()
): Promise<{
  ok: boolean;
  httpStatus: number | null;
  username: string | null;
  botId: number | null;
  firstName: string | null;
  error: string | null;
}> {
  const cfg = getTelegramConfig(env);
  if (!cfg.configured) {
    return { ok: false, httpStatus: null, username: null, botId: null, firstName: null, error: cfg.error };
  }
  const token = getBotTokenInternal(env);
  try {
    const res = await fetch(`${TELEGRAM_API_BASE}/bot${token}/getMe`, {
      method: "GET",
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: { id?: number; username?: string; first_name?: string };
    } | null;

    if (!res.ok || !data?.ok || !data.result) {
      return {
        ok: false,
        httpStatus: res.status,
        username: null,
        botId: null,
        firstName: null,
        error: redactTelegramToken(data?.description || `Telegram API getMe failed (HTTP ${res.status}).`),
      };
    }
    return {
      ok: true,
      httpStatus: res.status,
      username: data.result.username || cfg.botUsername,
      botId: typeof data.result.id === "number" ? data.result.id : null,
      firstName: data.result.first_name || null,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: null,
      username: null,
      botId: null,
      firstName: null,
      error: redactTelegramToken(err instanceof Error ? err.message : "Failed to reach Telegram Bot API."),
    };
  }
}

export async function getTelegramWebhookInfo(
  env: NodeJS.ProcessEnv = getTelegramRuntimeEnv()
): Promise<{ ok: boolean; url: string; pendingUpdateCount: number; error: string | null }> {
  const cfg = getTelegramConfig(env);
  if (!cfg.configured) {
    return { ok: false, url: "", pendingUpdateCount: 0, error: cfg.error };
  }
  const token = getBotTokenInternal(env);
  try {
    const res = await fetch(`${TELEGRAM_API_BASE}/bot${token}/getWebhookInfo`, {
      method: "GET",
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: { url?: string; pending_update_count?: number };
    } | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        url: "",
        pendingUpdateCount: 0,
        error: redactTelegramToken(data?.description || `getWebhookInfo HTTP ${res.status}`),
      };
    }
    return {
      ok: true,
      url: String(data.result?.url || ""),
      pendingUpdateCount: Number(data.result?.pending_update_count || 0),
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      url: "",
      pendingUpdateCount: 0,
      error: redactTelegramToken(err instanceof Error ? err.message : "Network error checking Telegram webhook."),
    };
  }
}

export interface TelegramSendResult {
  ok: boolean;
  status: "sent" | "failed" | "skipped" | "not_configured";
  deliveryStatus: "delivered" | "failed" | "skipped" | "not_configured";
  httpStatus: number | null;
  telegramMessageId: number | null;
  recipient: string | null;
  errorCode: number | null;
  detail: string;
}

export async function sendTelegramMessage(
  chatId: string | null | undefined,
  text: string,
  env: NodeJS.ProcessEnv = getTelegramRuntimeEnv(),
  options?: { parseMode?: "HTML" | undefined }
): Promise<TelegramSendResult> {
  const cfg = getTelegramConfig(env);
  const target = (chatId || "").trim();

  if (!cfg.configured) {
    return {
      ok: false,
      status: "not_configured",
      deliveryStatus: "not_configured",
      httpStatus: null,
      telegramMessageId: null,
      recipient: maskTelegramChatId(target),
      errorCode: null,
      detail: `Not Configured — ${cfg.error || "Set TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME in .env.local."}`,
    };
  }

  if (!target) {
    return {
      ok: false,
      status: "skipped",
      deliveryStatus: "skipped",
      httpStatus: null,
      telegramMessageId: null,
      recipient: null,
      errorCode: null,
      detail: "Telegram account is not linked yet. Click Connect Telegram to link your chat.",
    };
  }

  if (!isValidTelegramChatId(target)) {
    return {
      ok: false,
      status: "failed",
      deliveryStatus: "failed",
      httpStatus: 400,
      telegramMessageId: null,
      recipient: maskTelegramChatId(target),
      errorCode: 400,
      detail: "Invalid Telegram Chat ID format.",
    };
  }

  const token = getBotTokenInternal(env);
  const payload = {
    chat_id: target,
    text: text.slice(0, 4000),
    ...(options?.parseMode ? { parse_mode: options.parseMode } : {}),
    disable_web_page_preview: true,
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });

      const rawText = await res.text();
      let data: {
        ok?: boolean;
        error_code?: number;
        description?: string;
        parameters?: { retry_after?: number };
        result?: { message_id?: number; chat?: { id?: number; username?: string } };
      } | null = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      if (res.ok && data?.ok && data.result) {
        const msgId = typeof data.result.message_id === "number" ? data.result.message_id : null;
        return {
          ok: true,
          status: "sent",
          deliveryStatus: "delivered",
          httpStatus: res.status,
          telegramMessageId: msgId,
          recipient: maskTelegramChatId(target),
          errorCode: null,
          detail: `Delivered via @${cfg.botUsername} (message_id: ${msgId ?? "ok"})`,
        };
      }

      const errCode = typeof data?.error_code === "number" ? data.error_code : res.status;
      const desc = redactTelegramToken(data?.description || rawText.slice(0, 240) || `Telegram HTTP ${res.status}`);

      // Retry once on transient rate limit (429) or 5xx upstream failure
      const shouldRetry = attempt === 0 && (res.status === 429 || res.status >= 500);
      if (shouldRetry) {
        const waitSec = Math.min(2.5, Number(data?.parameters?.retry_after || 1));
        await new Promise((resolve) => setTimeout(resolve, waitSec * 1000));
        continue;
      }

      let friendly = desc;
      if (errCode === 401) {
        friendly = "Telegram bot token authentication failed (401). Check TELEGRAM_BOT_TOKEN in .env.local.";
      } else if (errCode === 403) {
        friendly = "Farmer has blocked the Telegram bot or stopped notifications (403). Reconnect via @BhoomiFarmAlertsBot.";
      } else if (errCode === 400 && /chat not found/i.test(desc)) {
        friendly = "Telegram chat not found. Open the bot and send /start to link your account.";
      }

      return {
        ok: false,
        status: "failed",
        deliveryStatus: "failed",
        httpStatus: res.status,
        telegramMessageId: null,
        recipient: maskTelegramChatId(target),
        errorCode: errCode,
        detail: friendly,
      };
    } catch (err) {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        continue;
      }
      const msg = redactTelegramToken(err instanceof Error ? err.message : "Network error contacting Telegram Bot API.");
      return {
        ok: false,
        status: "failed",
        deliveryStatus: "failed",
        httpStatus: 502,
        telegramMessageId: null,
        recipient: maskTelegramChatId(target),
        errorCode: 502,
        detail: `Telegram request failed: ${msg}`.slice(0, 300),
      };
    }
  }

  return {
    ok: false,
    status: "failed",
    deliveryStatus: "failed",
    httpStatus: 502,
    telegramMessageId: null,
    recipient: maskTelegramChatId(target),
    errorCode: 502,
    detail: "Telegram send failed after retry.",
  };
}

export function hashTelegramLinkToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken.trim()).digest("hex");
}

export async function createTelegramLinkToken(
  farmerId: number,
  farmRecordId?: number | null
): Promise<{ token: string; expiresAt: string }> {
  const token = crypto.randomBytes(18).toString("base64url"); // 24 chars [A-Za-z0-9_-]
  const tokenHash = hashTelegramLinkToken(token);
  const expiresAtDate = new Date(Date.now() + 15 * 60_000);

  // Expire older unused link tokens for this farmer so only the newest active code needs tracking
  await execute(
    `UPDATE telegram_link_tokens
        SET used_at = NOW()
      WHERE farmer_id = $1 AND used_at IS NULL`,
    [farmerId]
  ).catch(() => undefined);

  await execute(
    `INSERT INTO telegram_link_tokens (farmer_id, farm_record_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [farmerId, farmRecordId ?? null, tokenHash, expiresAtDate.toISOString()]
  );

  return { token, expiresAt: expiresAtDate.toISOString() };
}

export async function consumeTelegramStartToken(params: {
  token: string;
  chatId: string;
  username?: string | null;
  firstName?: string | null;
}): Promise<{
  linked: boolean;
  farmerId?: number;
  farmRecordId?: number | null;
  farmerName?: string;
  reason?: string;
}> {
  const cleanToken = params.token.trim();
  const cleanChatId = params.chatId.trim();
  if (!cleanToken || !isValidTelegramChatId(cleanChatId)) {
    return { linked: false, reason: "Invalid linking code or Telegram chat ID." };
  }

  const tokenHash = hashTelegramLinkToken(cleanToken);
  const consumed = await queryOne<{ id: number; farmer_id: number; farm_record_id: number | null }>(
    `UPDATE telegram_link_tokens
        SET used_at = NOW()
      WHERE token_hash = $1
        AND used_at IS NULL
        AND expires_at > NOW()
      RETURNING id, farmer_id, farm_record_id`,
    [tokenHash]
  );

  if (!consumed) {
    return {
      linked: false,
      reason: "This linking code is invalid or expired. Click 'Connect Telegram' in BHOOMI to generate a new link.",
    };
  }

  const farmer = await queryOne<{ farmer_name: string }>(
    `SELECT farmer_name FROM farms WHERE id = $1 LIMIT 1`,
    [consumed.farmer_id]
  );

  await execute(
    `UPDATE farms
        SET telegram_chat_id = $1,
            telegram_username = $2,
            telegram_first_name = $3,
            telegram_connected_at = NOW(),
            telegram_notifications_enabled = TRUE
      WHERE id = $4`,
    [cleanChatId, params.username ?? null, params.firstName ?? null, consumed.farmer_id]
  );

  if (consumed.farm_record_id) {
    await execute(
      `INSERT INTO alert_notification_settings (farmer_id, farm_record_id, telegram_enabled, telegram_chat_id, updated_at)
       VALUES ($1, $2, TRUE, $3, NOW())
       ON CONFLICT (farmer_id, farm_record_id)
       DO UPDATE SET
         telegram_enabled = TRUE,
         telegram_chat_id = EXCLUDED.telegram_chat_id,
         updated_at = NOW()`,
      [consumed.farmer_id, consumed.farm_record_id, cleanChatId]
    ).catch(() => undefined);
  }

  // Also enable telegram on any existing farm settings rows for this farmer that were previously unlinked
  await execute(
    `UPDATE alert_notification_settings
        SET telegram_chat_id = COALESCE(telegram_chat_id, $1),
            updated_at = NOW()
      WHERE farmer_id = $2`,
    [cleanChatId, consumed.farmer_id]
  ).catch(() => undefined);

  return {
    linked: true,
    farmerId: consumed.farmer_id,
    farmRecordId: consumed.farm_record_id,
    farmerName: farmer?.farmer_name || "Farmer",
  };
}

export interface TelegramIncomingUpdate {
  update_id?: number;
  message?: {
    message_id?: number;
    text?: string;
    chat?: { id?: number | string; type?: string; username?: string; first_name?: string };
    from?: { id?: number | string; username?: string; first_name?: string };
  };
  edited_message?: {
    message_id?: number;
    text?: string;
    chat?: { id?: number | string; type?: string; username?: string; first_name?: string };
    from?: { id?: number | string; username?: string; first_name?: string };
  };
}

export async function processTelegramUpdate(
  update: TelegramIncomingUpdate,
  env: NodeJS.ProcessEnv = getTelegramRuntimeEnv()
): Promise<{ handled: boolean; action: string }> {
  const msg = update.message || update.edited_message;
  const chatId = msg?.chat?.id != null ? String(msg.chat.id) : "";
  const text = (msg?.text || "").trim();
  if (!chatId || !text) return { handled: false, action: "ignored" };

  const username = msg?.from?.username || msg?.chat?.username || null;
  const firstName = msg?.from?.first_name || msg?.chat?.first_name || null;

  const startMatch = text.match(/^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{6,64}))?$/i);
  if (startMatch) {
    const token = startMatch[1] || "";
    if (!token) {
      const existing = await queryOne<{ farmer_name: string }>(
        `SELECT farmer_name FROM farms WHERE telegram_chat_id = $1 LIMIT 1`,
        [chatId]
      ).catch(() => null);
      const reply = existing
        ? `🌱 <b>BHOOMI Smart Irrigation</b>\n\nHi ${escapeTelegramHtml(existing.farmer_name)}! Your Telegram account is already linked.\nCommands: /status, /stop, /enable`
        : "🌱 <b>Welcome to BHOOMI Farm Alerts!</b>\n\nTo link your farm account, open the <b>Alerts &amp; Notifications</b> page in BHOOMI and tap <b>Connect Telegram</b>.";
      await sendTelegramMessage(chatId, reply, env, { parseMode: "HTML" });
      return { handled: true, action: "start_no_token" };
    }

    const res = await consumeTelegramStartToken({ token, chatId, username, firstName });
    if (res.linked) {
      await sendTelegramMessage(
        chatId,
        [
          "✅ <b>BHOOMI Telegram Connected!</b>",
          "",
          `Hello <b>${escapeTelegramHtml(res.farmerName || "Farmer")}</b>, your farm alerts are now linked to this Telegram chat.`,
          "You will receive irrigation, soil moisture, rain, heat stress, and sensor failure alerts here.",
          "",
          "Commands: /status · /stop · /enable",
        ].join("\n"),
        env,
        { parseMode: "HTML" }
      );
      return { handled: true, action: "linked" };
    }

    await sendTelegramMessage(
      chatId,
      `⚠️ ${escapeTelegramHtml(res.reason || "Linking failed.")}`,
      env,
      { parseMode: "HTML" }
    );
    return { handled: true, action: "invalid_token" };
  }

  if (/^\/stop(?:@\w+)?$/i.test(text) || /^\/mute(?:@\w+)?$/i.test(text)) {
    const updated = await query<{ id: number }>(
      `UPDATE farms
          SET telegram_notifications_enabled = FALSE
        WHERE telegram_chat_id = $1
        RETURNING id`,
      [chatId]
    ).catch(() => []);
    await sendTelegramMessage(
      chatId,
      updated.length > 0
        ? "🔕 BHOOMI Telegram alerts paused. Send /enable or re-enable them in BHOOMI Alerts anytime."
        : "Your Telegram chat is not linked to a BHOOMI account yet.",
      env
    );
    return { handled: true, action: "muted" };
  }

  if (/^\/enable(?:@\w+)?$/i.test(text)) {
    const updated = await query<{ id: number }>(
      `UPDATE farms
          SET telegram_notifications_enabled = TRUE
        WHERE telegram_chat_id = $1
        RETURNING id`,
      [chatId]
    ).catch(() => []);
    await sendTelegramMessage(
      chatId,
      updated.length > 0
        ? "🔔 BHOOMI Telegram alerts are now enabled."
        : "Please connect from the BHOOMI Alerts page first.",
      env
    );
    return { handled: true, action: "enabled" };
  }

  if (/^\/status(?:@\w+)?$/i.test(text)) {
    const row = await queryOne<{
      farmer_name: string;
      telegram_notifications_enabled: boolean;
    }>(
      `SELECT farmer_name, COALESCE(telegram_notifications_enabled, TRUE) AS telegram_notifications_enabled
         FROM farms WHERE telegram_chat_id = $1 LIMIT 1`,
      [chatId]
    ).catch(() => null);
    await sendTelegramMessage(
      chatId,
      row
        ? `🌱 Linked to <b>${escapeTelegramHtml(row.farmer_name)}</b>.\nAlerts: ${row.telegram_notifications_enabled ? "Enabled 🔔" : "Paused 🔕"}`
        : "Not linked yet. Open BHOOMI → Alerts & Notifications → Connect Telegram.",
      env,
      { parseMode: "HTML" }
    );
    return { handled: true, action: "status" };
  }

  return { handled: false, action: "ignored" };
}

export async function syncTelegramUpdatesFromPolling(
  env: NodeJS.ProcessEnv = getTelegramRuntimeEnv()
): Promise<{ synced: number; linkedAny: boolean }> {
  const cfg = getTelegramConfig(env);
  if (!cfg.configured) return { synced: 0, linkedAny: false };

  const wh = await getTelegramWebhookInfo(env);
  // Telegram rejects getUpdates (409) when a webhook URL is set
  if (wh.ok && wh.url) return { synced: 0, linkedAny: false };

  const token = getBotTokenInternal(env);
  try {
    const res = await fetch(
      `${TELEGRAM_API_BASE}/bot${token}/getUpdates?limit=25&timeout=0&allowed_updates=${encodeURIComponent(JSON.stringify(["message"]))}`,
      { method: "GET", signal: AbortSignal.timeout(5000), cache: "no-store" }
    );
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: TelegramIncomingUpdate[];
    } | null;
    if (!res.ok || !data?.ok || !Array.isArray(data.result) || data.result.length === 0) {
      return { synced: 0, linkedAny: false };
    }

    let synced = 0;
    let linkedAny = false;
    let maxUpdateId = 0;
    for (const upd of data.result) {
      if (typeof upd.update_id === "number" && upd.update_id > maxUpdateId) {
        maxUpdateId = upd.update_id;
      }
      const outcome = await processTelegramUpdate(upd, env);
      if (outcome.handled) synced++;
      if (outcome.action === "linked") linkedAny = true;
    }

    // Acknowledge processed updates on Telegram API so they are not replayed
    if (maxUpdateId > 0) {
      await fetch(
        `${TELEGRAM_API_BASE}/bot${token}/getUpdates?offset=${maxUpdateId + 1}&limit=1&timeout=0`,
        { method: "GET", signal: AbortSignal.timeout(4000), cache: "no-store" }
      ).catch(() => undefined);
    }

    return { synced, linkedAny };
  } catch {
    return { synced: 0, linkedAny: false };
  }
}

export function verifyTelegramWebhookSecret(
  headerToken: string | null | undefined,
  env: NodeJS.ProcessEnv = getTelegramRuntimeEnv()
): boolean {
  const configuredSecret = (env.TELEGRAM_WEBHOOK_SECRET || "").trim();
  if (!configuredSecret) return true;
  const provided = (headerToken || "").trim();
  if (!provided || provided.length !== configuredSecret.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(configuredSecret));
}
