export type SmsProviderName = "textbelt" | "twilio";

export interface TextbeltStatusSummary {
  configured: boolean;
  providerLabel: string;
  endpoint: string;
  usingFreeTestKey: boolean;
  quotaRemaining: number | null;
  state: "delivered" | "accepted" | "out_of_quota" | "country_restricted" | "failed" | "ready";
  testRecipientConfigured: boolean;
  testRecipientMasked: string | null;
  lastDeliveryStatus: string | null;
  error: string | null;
}

export interface TwilioStatusSummary {
  configured: boolean;
  state: "connected" | "trial_restricted" | "ready" | "failed" | "not_configured";
  senderMasked: string | null;
  testRecipientConfigured: boolean;
  testRecipientMasked: string | null;
  lastErrorCode: number | null;
  trialRestricted: boolean;
  upgradeRequired: boolean;
  verificationRequired: boolean;
  error: string | null;
}

export function getSmsProviderLabel(provider: string | null | undefined): string {
  return String(provider || "").toLowerCase() === "twilio" ? "Twilio SMS" : "Textbelt SMS";
}

export function sanitizeSmsErrorMessage(raw: string | null | undefined): string {
  const s = (raw || "").trim();
  if (!s) return "";
  return s
    .replace(/([?&]key=)[^&\s"']+/gi, "$1[REDACTED]")
    .replace(/\b(SK|AC)[a-f0-9]{20,}\b/gi, "[REDACTED]")
    .replace(/(\+\d{1,3})\d{4,}(\d{4})/g, "$1******$2");
}

export function explainSmsFailureReason(
  detail: string | null | undefined,
  provider?: string | null
): string | null {
  const txt = sanitizeSmsErrorMessage(detail);
  if (!txt) return null;

  if (/out of quota|no remaining credits|quotaRemaining":0/i.test(txt)) {
    return "Textbelt account has no remaining credits.";
  }
  if (/disabled for this country|free textbelt sms is not available/i.test(txt)) {
    return "Free Textbelt SMS is not available for this destination.";
  }
  if (/\b572006\b/.test(txt)) {
    return "Twilio Trial blocks custom SMS messages (572006). Verifying a phone number alone does not fix this — upgrading your Twilio account is required.";
  }
  if (/\b(572002|21608)\b/.test(txt)) {
    return "Destination number is not verified in Twilio Trial Console. Verify the number in Twilio Verified Caller IDs or upgrade your account.";
  }
  if (/\b20003\b/.test(txt)) {
    return "Twilio authentication failed (20003). Check server credentials.";
  }
  if (/\b(21211|21614)\b/.test(txt) || /invalid mobile number/i.test(txt)) {
    return "Invalid recipient mobile number. Use E.164 format (e.g. +91XXXXXXXXXX).";
  }

  // Strip verbose raw JSON suffix if present, keep clean concise message
  const cleaned = txt.replace(/\s*\[Response:\s*\{.*\}\]\s*$/i, "").trim();
  if (provider === "textbelt" && /^Textbelt rejected request:\s*/i.test(cleaned)) {
    return cleaned.replace(/^Textbelt rejected request:\s*/i, "");
  }
  return cleaned;
}

export function isSmsSuccessStatus(status: string): boolean {
  const st = status.toLowerCase();
  return st === "sent" || st === "delivered" || st === "accepted" || st === "queued";
}

export function smsStatusBadgeClass(status: string): string {
  const st = status.toLowerCase();
  if (st === "delivered" || st === "working" || st === "connected") {
    return "bg-emerald-100 text-emerald-800 border-emerald-200";
  }
  if (st === "sent" || st === "queued" || st === "accepted" || st === "sending" || st === "ready") {
    return "bg-sky-100 text-sky-800 border-sky-200";
  }
  if (st === "trial_restricted" || st === "out_of_quota" || st === "country_restricted") {
    return "bg-amber-100 text-amber-900 border-amber-300";
  }
  if (st === "failed" || st === "undelivered") {
    return "bg-red-100 text-red-800 border-red-200";
  }
  return "bg-gray-100 text-gray-700 border-gray-200";
}

export function formatDeliveryStatusLabel(status: string): string {
  const st = status.toLowerCase();
  if (st === "not_configured") return "Not Configured";
  if (st === "accepted") return "Accepted (Unconfirmed)";
  if (st === "sent") return "Accepted (Unconfirmed)";
  if (st === "delivered") return "Delivered";
  if (st === "failed") return "Failed";
  if (st === "skipped") return "Skipped";
  if (st === "queued") return "Queued";
  if (st === "sending") return "Sending";
  return status;
}

export function detectLogSmsProvider(
  twilioSid: string | null | undefined,
  providerResponse: string | null | undefined,
  fallbackProvider: SmsProviderName
): SmsProviderName {
  if (twilioSid?.startsWith("textbelt:") || /textbelt/i.test(providerResponse || "")) {
    return "textbelt";
  }
  if (twilioSid?.startsWith("SM") || /twilio/i.test(providerResponse || "")) {
    return "twilio";
  }
  return fallbackProvider;
}

export function deriveSmsStatusDisplay(params: {
  smsProvider: SmsProviderName;
  textbeltStatus: TextbeltStatusSummary;
  twilioStatus: TwilioStatusSummary;
}): {
  providerLabel: string;
  badgeState: string;
  badgeLabel: string;
  summaryText: string;
  warningText: string | null;
} {
  const providerLabel = getSmsProviderLabel(params.smsProvider);

  if (params.smsProvider === "textbelt") {
    const tb = params.textbeltStatus;
    const mappedReason = tb.error ? explainSmsFailureReason(tb.error, "textbelt") : null;
    if (tb.state === "out_of_quota") {
      return {
        providerLabel,
        badgeState: "out_of_quota",
        badgeLabel: "Out of Quota",
        summaryText: mappedReason || "Textbelt account has no remaining credits.",
        warningText: mappedReason || "Textbelt account has no remaining credits.",
      };
    }
    if (tb.state === "country_restricted") {
      return {
        providerLabel,
        badgeState: "country_restricted",
        badgeLabel: "Country Restricted",
        summaryText: mappedReason || "Free Textbelt SMS is not available for this destination.",
        warningText: mappedReason || "Free Textbelt SMS is not available for this destination.",
      };
    }
    if (tb.state === "delivered") {
      return {
        providerLabel,
        badgeState: "delivered",
        badgeLabel: "Delivered",
        summaryText: `Carrier delivery confirmed via Textbelt${tb.quotaRemaining != null ? ` · quota: ${tb.quotaRemaining}` : ""}.`,
        warningText: null,
      };
    }
    if (tb.state === "accepted") {
      return {
        providerLabel,
        badgeState: "accepted",
        badgeLabel: "Accepted (Unconfirmed)",
        summaryText: `Accepted by Textbelt gateway (carrier delivery not yet confirmed)${tb.quotaRemaining != null ? ` · quota: ${tb.quotaRemaining}` : ""}.`,
        warningText: null,
      };
    }
    if (tb.state === "failed") {
      const reason = mappedReason || "Textbelt SMS delivery failed.";
      return {
        providerLabel,
        badgeState: "failed",
        badgeLabel: "Failed",
        summaryText: reason,
        warningText: reason,
      };
    }
    return {
      providerLabel,
      badgeState: "ready",
      badgeLabel: tb.usingFreeTestKey ? "Free Test Key" : "Ready",
      summaryText: `Textbelt (${tb.usingFreeTestKey ? "free key 1/day" : "TEXTBELT_API_KEY"}${tb.quotaRemaining != null ? ` · quota: ${tb.quotaRemaining}` : ""}).`,
      warningText: null,
    };
  }

  // Twilio provider display
  const tw = params.twilioStatus;
  if (!tw.configured) {
    return {
      providerLabel,
      badgeState: "not_configured",
      badgeLabel: "Not Configured",
      summaryText: tw.error || "Twilio credentials not set on server.",
      warningText: tw.error || "Twilio credentials not set on server.",
    };
  }
  if (tw.state === "connected") {
    return {
      providerLabel,
      badgeState: "connected",
      badgeLabel: "Connected",
      summaryText: `Sender ${tw.senderMasked || "configured"}.`,
      warningText: null,
    };
  }
  if (tw.state === "trial_restricted") {
    const trialMsg =
      tw.lastErrorCode === 572006
        ? "Twilio Trial blocks custom SMS messages (572006). Account upgrade is required."
        : tw.lastErrorCode === 572002 || tw.lastErrorCode === 21608
          ? "Destination unverified on Twilio Trial Console (572002/21608)."
          : "Twilio Trial account limits apply to custom SMS and unverified recipients.";
    return {
      providerLabel,
      badgeState: "trial_restricted",
      badgeLabel: "Trial Restricted",
      summaryText: trialMsg,
      warningText: trialMsg,
    };
  }
  if (tw.state === "failed") {
    const reason = (tw.error ? explainSmsFailureReason(tw.error, "twilio") : null) || "Twilio SMS delivery failed.";
    return {
      providerLabel,
      badgeState: "failed",
      badgeLabel: "Failed",
      summaryText: reason,
      warningText: reason,
    };
  }
  return {
    providerLabel,
    badgeState: "ready",
    badgeLabel: "Ready",
    summaryText: `Sender ${tw.senderMasked || "configured"}.`,
    warningText: null,
  };
}
