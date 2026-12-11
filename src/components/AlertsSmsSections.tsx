"use client";

import { Fragment } from "react";
import { ChevronDown, ChevronUp, MessageSquare } from "lucide-react";
import {
  deriveSmsStatusDisplay,
  detectLogSmsProvider,
  explainSmsFailureReason,
  formatDeliveryStatusLabel,
  getSmsProviderLabel,
  sanitizeSmsErrorMessage,
  smsStatusBadgeClass,
  type SmsProviderName,
  type TextbeltStatusSummary,
  type TwilioStatusSummary,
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
  twilio_sid: string | null;
  http_status: number | null;
  provider_response: string | null;
  created_at: string;
}

export function SmsStatusOverviewCard({
  smsProvider,
  textbeltStatus,
  twilioStatus,
}: {
  smsProvider: SmsProviderName;
  textbeltStatus: TextbeltStatusSummary;
  twilioStatus: TwilioStatusSummary;
}) {
  const display = deriveSmsStatusDisplay({ smsProvider, textbeltStatus, twilioStatus });
  return (
    <div className="card p-4 flex items-start gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-[var(--forest)]">
        <MessageSquare className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-black text-[var(--forest)]">{display.providerLabel}</span>
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${smsStatusBadgeClass(display.badgeState)}`}>
            {display.badgeLabel}
          </span>
        </div>
        <p className="mt-1 text-xs text-[var(--ink)]/70">{display.summaryText}</p>
      </div>
    </div>
  );
}

export function SmsDeliveryChannelBox({
  smsProvider,
  textbeltStatus,
  twilioStatus,
  smsEnabled,
  smsPhone,
  smsPhoneMasked,
  onToggleEnabled,
  onChangePhone,
}: {
  smsProvider: SmsProviderName;
  textbeltStatus: TextbeltStatusSummary;
  twilioStatus: TwilioStatusSummary;
  smsEnabled: boolean;
  smsPhone: string;
  smsPhoneMasked: string | null | undefined;
  onToggleEnabled: (checked: boolean) => void;
  onChangePhone: (value: string) => void;
}) {
  const display = deriveSmsStatusDisplay({ smsProvider, textbeltStatus, twilioStatus });

  return (
    <div className="rounded-xl border border-[var(--forest)]/15 p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-sm text-[var(--forest)]">
          <MessageSquare className="h-4 w-4" />
          <span>{display.providerLabel}</span>
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${smsStatusBadgeClass(display.badgeState)}`}>
            {display.badgeLabel}
          </span>
        </div>
        <input
          type="checkbox"
          checked={smsEnabled}
          onChange={(e) => onToggleEnabled(e.target.checked)}
          className="h-5 w-5 accent-[var(--forest)]"
          aria-label={`Enable ${display.providerLabel} alerts`}
        />
      </div>

      <input
        type="tel"
        placeholder={smsPhoneMasked ? `Current: ${smsPhoneMasked} (or enter 10-digit / +E.164)` : "Optional field SMS recipient (10-digit or +91...)"}
        className="field text-xs sm:text-sm"
        value={smsPhone}
        onChange={(e) => onChangePhone(e.target.value)}
      />

      {display.warningText && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
          {display.warningText}
        </div>
      )}
    </div>
  );
}

export function DeliveryHistoryTable({
  logs,
  smsProvider,
  expandedLogId,
  onToggleExpand,
  formatAlertCodeLabel,
}: {
  logs: AlertDeliveryLogItem[];
  smsProvider: SmsProviderName;
  expandedLogId: number | null;
  onToggleExpand: (id: number | null) => void;
  formatAlertCodeLabel: (code: string) => string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-xs sm:text-sm">
        <thead>
          <tr className="border-b text-left text-[var(--forest)]">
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
            const isSms = l.channel.toLowerCase() === "sms";
            const rowProvider = isSms
              ? detectLogSmsProvider(l.twilio_sid, l.provider_response, smsProvider)
              : null;
            const rowProviderLabel = rowProvider ? getSmsProviderLabel(rowProvider) : null;
            const isFailureRow =
              effectiveStatus === "failed" ||
              effectiveStatus === "undelivered" ||
              l.status === "failed";
            const failureReason = isSms
              ? explainSmsFailureReason(l.provider_response, rowProvider ?? smsProvider)
              : isFailureRow
                ? sanitizeSmsErrorMessage(l.provider_response)
                : null;
            const safeDetail = sanitizeSmsErrorMessage(l.provider_response);

            return (
              <Fragment key={l.id}>
                <tr
                  onClick={() => onToggleExpand(isOpen ? null : l.id)}
                  className="border-b cursor-pointer hover:bg-[var(--cream)]/40"
                >
                  <td className="py-2.5 pr-3">
                    <div className="font-bold uppercase">{l.channel}</div>
                    {rowProviderLabel && (
                      <div className="text-[11px] font-medium text-[var(--ink)]/65">{rowProviderLabel}</div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">{formatAlertCodeLabel(l.alert_code)}</td>
                  <td className="py-2.5 pr-3">
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${smsStatusBadgeClass(effectiveStatus)}`}>
                      {formatDeliveryStatusLabel(effectiveStatus)}
                    </span>
                    {isFailureRow && failureReason && (
                      <div className="mt-1 max-w-xs text-[11px] font-medium text-red-800">
                        {failureReason}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs">{l.recipient || "–"}</td>
                  <td className="py-2.5 pr-3 whitespace-nowrap text-xs">
                    <span className="inline-flex items-center gap-1">
                      <span>{new Date(l.created_at).toLocaleString()}</span>
                      {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </span>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="border-b bg-[var(--cream)]/40">
                    <td colSpan={5} className="p-3 text-xs space-y-1.5">
                      <div>
                        <b>Provider Detail:</b> {safeDetail || "—"}
                      </div>
                      <div className="flex flex-wrap gap-4 text-[var(--ink)]/75">
                        {rowProviderLabel && (
                          <span><b>Provider:</b> {rowProviderLabel}</span>
                        )}
                        <span><b>HTTP Status:</b> {l.http_status ?? "—"}</span>
                        {l.twilio_sid && (
                          <span>
                            <b>{l.twilio_sid.startsWith("textbelt:") ? "Textbelt Text ID:" : "Twilio Message SID:"}</b>{" "}
                            <code className="font-mono">{l.twilio_sid.replace(/^textbelt:/, "")}</code>
                          </span>
                        )}
                      </div>
                      {failureReason && isFailureRow && (
                        <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-amber-900">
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
