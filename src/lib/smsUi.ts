export interface TelegramStatusSummary {
  configured: boolean;
  botUsername: string;
  botDeepLink: string;
  linked: boolean;
  chatIdMasked: string | null;
  telegramUsername: string | null;
  telegramFirstName?: string | null;
  connectedAt: string | null;
  notificationsEnabled: boolean;
  state: "connected" | "not_linked" | "paused" | "failed" | "not_configured";
  lastDeliveryStatus: string | null;
  error: string | null;
}

export function sanitizeErrorText(raw: string | null | undefined): string {
  const s = (raw || "").trim();
  if (!s) return "";
  return s
    .replace(/\/bot\d+:[A-Za-z0-9_-]+/gi, "/bot[REDACTED]")
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/g, "[REDACTED]")
    .replace(/([?&]key=)[^&\s"']+/gi, "$1[REDACTED]")
    .replace(/\b(SK|AC)[a-f0-9]{20,}\b/gi, "[REDACTED]")
    .replace(/(\+\d{1,3})\d{4,}(\d{4})/g, "$1******$2");
}

export const sanitizeSmsErrorMessage = sanitizeErrorText;

export function explainTelegramErrorReason(detail: string | null | undefined): string | null {
  const txt = sanitizeErrorText(detail);
  if (!txt) return null;

  if (/401|unauthorized|bot token authentication failed/i.test(txt)) {
    return "Telegram bot token authentication failed. Verify TELEGRAM_BOT_TOKEN on the server.";
  }
  if (/403|blocked|bot was blocked by the user/i.test(txt)) {
    return "Telegram bot was blocked or stopped in Telegram. Open @BhoomiFarmAlertsBot and tap Start.";
  }
  if (/chat not found/i.test(txt)) {
    return "Telegram chat not found. Reconnect your account using Connect Telegram.";
  }
  if (/not linked|connect your telegram/i.test(txt)) {
    return "Telegram account is not linked yet. Click Connect Telegram to link your chat.";
  }
  if (/paused|disabled/i.test(txt)) {
    return "Telegram alerts are paused for this account. Enable notifications or send /enable to the bot.";
  }
  return txt;
}

export function isNotificationSuccessStatus(status: string): boolean {
  const st = status.toLowerCase();
  return st === "sent" || st === "delivered" || st === "accepted" || st === "queued" || st === "connected";
}

export const isSmsSuccessStatus = isNotificationSuccessStatus;

export function notificationStatusBadgeClass(status: string): string {
  const st = status.toLowerCase();
  if (st === "delivered" || st === "working" || st === "connected") {
    return "border-emerald-500/45 bg-emerald-950/60 text-emerald-200";
  }
  if (st === "sent" || st === "queued" || st === "accepted" || st === "sending" || st === "ready") {
    return "border-sky-400/45 bg-sky-950/60 text-sky-200";
  }
  if (st === "not_linked" || st === "paused" || st === "not_configured" || st === "skipped") {
    return "border-amber-400/45 bg-amber-950/60 text-amber-200";
  }
  if (st === "failed" || st === "undelivered") {
    return "border-red-400/50 bg-red-950/70 text-red-200";
  }
  return "border-[#383B3C] bg-[#242729] text-[#D0D1CB]";
}

export const smsStatusBadgeClass = notificationStatusBadgeClass;

export function formatDeliveryStatusLabel(status: string): string {
  const st = status.toLowerCase();
  if (st === "not_configured") return "Not Configured";
  if (st === "not_linked") return "Not Linked";
  if (st === "paused") return "Paused";
  if (st === "connected") return "Connected";
  if (st === "accepted") return "Accepted";
  if (st === "sent") return "Sent";
  if (st === "delivered") return "Delivered";
  if (st === "failed") return "Failed";
  if (st === "skipped") return "Skipped";
  if (st === "queued") return "Queued";
  if (st === "sending") return "Sending";
  return status;
}

export function deriveTelegramStatusDisplay(tg: TelegramStatusSummary): {
  providerLabel: string;
  badgeState: string;
  badgeLabel: string;
  summaryText: string;
  warningText: string | null;
} {
  const providerLabel = "Telegram Bot";
  const handle = `@${tg.botUsername || "BhoomiFarmAlertsBot"}`;

  if (!tg.configured) {
    const err = tg.error || "TELEGRAM_BOT_TOKEN is not configured on the server.";
    return {
      providerLabel,
      badgeState: "not_configured",
      badgeLabel: "Not Configured",
      summaryText: err,
      warningText: err,
    };
  }

  if (!tg.linked) {
    return {
      providerLabel,
      badgeState: "not_linked",
      badgeLabel: "Not Linked",
      summaryText: `Bot ${handle} is ready — link your Telegram account to receive instant farm alerts.`,
      warningText: "Not linked yet. Click Connect Telegram, then tap Start in Telegram.",
    };
  }

  if (!tg.notificationsEnabled || tg.state === "paused") {
    const target = tg.telegramUsername || tg.chatIdMasked || "linked chat";
    return {
      providerLabel,
      badgeState: "paused",
      badgeLabel: "Paused",
      summaryText: `Linked to ${target}, but notifications are paused.`,
      warningText: "Telegram alerts are paused. Enable notifications or send /enable to the bot.",
    };
  }

  if (tg.state === "failed") {
    const reason = explainTelegramErrorReason(tg.error) || "Last Telegram delivery failed.";
    return {
      providerLabel,
      badgeState: "failed",
      badgeLabel: "Failed",
      summaryText: reason,
      warningText: reason,
    };
  }

  const linkedLabel = [tg.telegramUsername, tg.chatIdMasked ? `ID ${tg.chatIdMasked}` : null]
    .filter(Boolean)
    .join(" · ");

  return {
    providerLabel,
    badgeState: "connected",
    badgeLabel: "Connected",
    summaryText: `Linked to ${linkedLabel || handle} via ${handle}.`,
    warningText: null,
  };
}
