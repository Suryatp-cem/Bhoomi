"use client";

import { Fragment } from "react";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Link2,
  RefreshCw,
  Send,
  Unlink,
} from "lucide-react";
import {
  deriveTelegramStatusDisplay,
  explainTelegramErrorReason,
  formatDeliveryStatusLabel,
  notificationStatusBadgeClass,
  sanitizeErrorText,
  type TelegramStatusSummary,
} from "@/lib/smsUi";

export interface AlertDeliveryLogItem {
  id: number;
  farm_record_id: number | null;
  channel: string;
  alert_code: string;
  severity: string;
  recipient: string | null;
  message: string;
  status: string;
  delivery_status: string | null;
  twilio_sid?: string | null;
  telegram_message_id?: number | null;
  http_status: number | null;
  provider_response: string | null;
  created_at: string;
}

export function TelegramStatusOverviewCard({
  telegramStatus,
}: {
  telegramStatus: TelegramStatusSummary;
}) {
  const display = deriveTelegramStatusDisplay(telegramStatus);
  return (
    <div className="card p-4 flex items-start gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-950/60 text-sky-300">
        <Send className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-black text-[var(--forest)]">{display.providerLabel}</span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${notificationStatusBadgeClass(display.badgeState)}`}
          >
            {display.badgeLabel}
          </span>
        </div>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">{display.summaryText}</p>
      </div>
    </div>
  );
}

export function TelegramDeliveryChannelBox({
  telegramStatus,
  telegramEnabled,
  connecting,
  checkingLink,
  pendingDeepLink,
  onToggleEnabled,
  onConnectTelegram,
  onCheckConnection,
  onDisconnect,
}: {
  telegramStatus: TelegramStatusSummary;
  telegramEnabled: boolean;
  connecting: boolean;
  checkingLink: boolean;
  pendingDeepLink: string | null;
  onToggleEnabled: (checked: boolean) => void;
  onConnectTelegram: () => void;
  onCheckConnection: () => void;
  onDisconnect: () => void;
}) {
  const display = deriveTelegramStatusDisplay(telegramStatus);
  const botLink = pendingDeepLink || telegramStatus.botDeepLink || `https://t.me/${telegramStatus.botUsername}`;

  return (
    <div className="rounded-xl border border-[var(--obsidian-border)] bg-[var(--obsidian-card-hi)] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-sm text-[var(--forest)] flex-wrap">
          <Send className="h-4 w-4 text-sky-300" />
          <span>{display.providerLabel}</span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${notificationStatusBadgeClass(display.badgeState)}`}
          >
            {display.badgeLabel}
          </span>
        </div>
        <input
          type="checkbox"
          checked={telegramEnabled}
          onChange={(e) => onToggleEnabled(e.target.checked)}
          className="h-5 w-5 accent-[var(--gold)]"
          aria-label="Enable Telegram alerts"
        />
      </div>

      <div className="text-xs text-[var(--text-secondary)] space-y-1">
        <div>
          Bot: <span className="font-mono font-bold text-[#F2F0E9]">@{telegramStatus.botUsername}</span>
          {telegramStatus.linked && telegramStatus.chatIdMasked && (
            <>
              {" · "}Chat ID:{" "}
              <span className="font-mono font-bold text-[#F2F0E9]">{telegramStatus.chatIdMasked}</span>
            </>
          )}
          {telegramStatus.telegramUsername && (
            <> ({telegramStatus.telegramUsername})</>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {!telegramStatus.linked && (
          <button
            type="button"
            disabled={!telegramStatus.configured || connecting}
            onClick={onConnectTelegram}
            className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-50"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{connecting ? "Generating Link…" : "Connect Telegram"}</span>
          </button>
        )}

        <a
          href={botLink}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>Open Telegram Bot</span>
        </a>

        {!telegramStatus.linked && telegramStatus.configured && (
          <button
            type="button"
            disabled={checkingLink}
            onClick={onCheckConnection}
            className="btn-outline inline-flex items-center gap-1.5 px-3 py-1.5 text-xs disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingLink ? "animate-spin" : ""}`} />
            <span>{checkingLink ? "Checking…" : "Check Connection"}</span>
          </button>
        )}

        {telegramStatus.linked && (
          <button
            type="button"
            onClick={onDisconnect}
            className="inline-flex items-center gap-1 rounded-lg border border-red-400/40 bg-red-950/40 px-2.5 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-900/50"
          >
            <Unlink className="h-3.5 w-3.5" />
            <span>Disconnect</span>
          </button>
        )}
      </div>

      {pendingDeepLink && !telegramStatus.linked && (
        <div className="rounded-lg border border-sky-400/40 bg-sky-950/50 p-2.5 text-xs text-sky-100 space-y-1">
          <div className="font-bold">Step 1: Tap &ldquo;Open Telegram Bot&rdquo; above and press Start in Telegram.</div>
          <div>Step 2: Come back and click &ldquo;Check Connection&rdquo; (expires in 15 minutes).</div>
        </div>
      )}

      {display.warningText && !pendingDeepLink && (
        <div className="rounded-lg border border-amber-400/40 bg-amber-950/50 p-2.5 text-xs text-amber-100">
          {display.warningText}
        </div>
      )}
    </div>
  );
}

export function DeliveryHistoryTable({
  logs,
  expandedLogId,
  onToggleExpand,
  formatAlertCodeLabel,
}: {
  logs: AlertDeliveryLogItem[];
  expandedLogId: number | null;
  onToggleExpand: (id: number | null) => void;
  formatAlertCodeLabel: (code: string) => string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-xs sm:text-sm">
        <thead>
          <tr className="border-b border-[var(--obsidian-border)] text-left text-[var(--forest)]">
            <th className="py-2 pr-3">Channel</th>
            <th className="py-2 pr-3">Alert</th>
            <th className="py-2 pr-3">Status</th>
            <th className="py-2 pr-3">Recipient</th>
            <th className="py-2 pr-3">Time</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((l) => {
            const effectiveStatus = l.delivery_status || l.status;
            const isOpen = expandedLogId === l.id;
            const chLower = l.channel.toLowerCase();
            const isTelegram = chLower === "telegram";
            const isFailureRow =
              effectiveStatus === "failed" ||
              effectiveStatus === "undelivered" ||
              l.status === "failed";
            const failureReason = isFailureRow
              ? isTelegram
                ? explainTelegramErrorReason(l.provider_response) || sanitizeErrorText(l.provider_response)
                : sanitizeErrorText(l.provider_response)
              : null;
            const safeDetail = sanitizeErrorText(l.provider_response);

            return (
              <Fragment key={l.id}>
                <tr
                  onClick={() => onToggleExpand(isOpen ? null : l.id)}
                  className="border-b border-[var(--obsidian-border)]/70 cursor-pointer hover:bg-[var(--obsidian-card-hi)]"
                >
                  <td className="py-2.5 pr-3">
                    <div className="font-bold uppercase text-[#F2F0E9]">{l.channel}</div>
                    {isTelegram && (
                      <div className="text-[11px] font-medium text-[#D0D1CB]">Telegram Bot</div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 text-[#F2F0E9]">{formatAlertCodeLabel(l.alert_code)}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${notificationStatusBadgeClass(effectiveStatus)}`}
                    >
                      {formatDeliveryStatusLabel(effectiveStatus)}
                    </span>
                    {isFailureRow && failureReason && (
                      <div className="mt-1 max-w-xs text-[11px] font-semibold text-red-300">
                        {failureReason}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs text-[#F2F0E9]">{l.recipient || "–"}</td>
                  <td className="py-2.5 pr-3 whitespace-nowrap text-xs text-[#D0D1CB]">
                    <span className="inline-flex items-center gap-1">
                      <span>{new Date(l.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}</span>
                      {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </span>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="border-b border-[var(--obsidian-border)] bg-[var(--obsidian-card-hi)]">
                    <td colSpan={5} className="p-3 text-xs text-[#F2F0E9] space-y-1.5">
                      <div>
                        <b>Provider Detail:</b> {safeDetail || "—"}
                      </div>
                      <div className="flex flex-wrap gap-4 text-[#D0D1CB]">
                        <span>
                          <b>HTTP Status:</b> {l.http_status ?? "—"}
                        </span>
                        {l.telegram_message_id != null && (
                          <span>
                            <b>Telegram Message ID:</b>{" "}
                            <code className="font-mono text-[#F2F0E9]">{l.telegram_message_id}</code>
                          </span>
                        )}
                      </div>
                      {failureReason && isFailureRow && (
                        <div className="rounded-lg border border-amber-500/40 bg-amber-950/50 px-2.5 py-1.5 text-amber-200">
                          {failureReason}
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
