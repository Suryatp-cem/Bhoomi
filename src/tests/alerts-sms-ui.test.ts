import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DeliveryHistoryTable,
  SmsDeliveryChannelBox,
  SmsStatusOverviewCard,
  type AlertDeliveryLogItem,
} from "../components/AlertsSmsSections";
import type { TextbeltStatusSummary, TwilioStatusSummary } from "../lib/smsUi";

const BASE_TEXTBELT: TextbeltStatusSummary = {
  configured: true,
  providerLabel: "Textbelt",
  endpoint: "https://textbelt.com/text",
  usingFreeTestKey: false,
  quotaRemaining: 10,
  state: "ready",
  testRecipientConfigured: true,
  testRecipientMasked: "+91******8576",
  lastDeliveryStatus: null,
  error: null,
};

const BASE_TWILIO: TwilioStatusSummary = {
  configured: true,
  state: "ready",
  senderMasked: "+15******0100",
  testRecipientConfigured: true,
  testRecipientMasked: "+91******8576",
  lastErrorCode: null,
  trialRestricted: false,
  upgradeRequired: false,
  verificationRequired: false,
  error: null,
};

function makeSmsLog(overrides: Partial<AlertDeliveryLogItem>): AlertDeliveryLogItem {
  return {
    id: 1,
    farm_record_id: 2,
    channel: "sms",
    alert_code: "test_sms",
    severity: "info",
    recipient: "+91******8576",
    message: "BHOOMI TEST",
    status: "failed",
    delivery_status: "failed",
    twilio_sid: null,
    http_status: 402,
    provider_response: null,
    created_at: "2026-12-09T12:24:54.328Z",
    ...overrides,
  };
}

describe("Alerts SMS Provider & Status UI", () => {
  it("renders Textbelt out-of-quota state cleanly without Twilio labels or leaked keys", () => {
    const outOfQuotaTb: TextbeltStatusSummary = {
      ...BASE_TEXTBELT,
      quotaRemaining: 0,
      state: "out_of_quota",
      error: "Out of quota. Refill at https://textbelt.com/purchase?key=secret_tb_key_123",
    };

    const cardHtml = renderToStaticMarkup(
      React.createElement(SmsStatusOverviewCard, {
        smsProvider: "textbelt",
        textbeltStatus: outOfQuotaTb,
        twilioStatus: { ...BASE_TWILIO, state: "failed" },
      })
    );
    expect(cardHtml).toContain("Textbelt SMS");
    expect(cardHtml).toContain("Out of Quota");
    expect(cardHtml).toContain("Textbelt account has no remaining credits.");
    expect(cardHtml).not.toContain("Twilio SMS");
    expect(cardHtml).not.toContain("secret_tb_key_123");

    const channelHtml = renderToStaticMarkup(
      React.createElement(SmsDeliveryChannelBox, {
        smsProvider: "textbelt",
        textbeltStatus: outOfQuotaTb,
        twilioStatus: BASE_TWILIO,
        smsEnabled: true,
        smsPhone: "",
        smsPhoneMasked: "+91******8576",
        onToggleEnabled: () => undefined,
        onChangePhone: () => undefined,
      })
    );
    expect(channelHtml).toContain("Textbelt SMS");
    expect(channelHtml).toContain("Textbelt account has no remaining credits.");
    expect(channelHtml).not.toContain("Twilio SMS");

    const tableHtml = renderToStaticMarkup(
      React.createElement(DeliveryHistoryTable, {
        logs: [
          makeSmsLog({
            id: 88,
            provider_response:
              'Textbelt rejected request: Out of quota. Refill at https://textbelt.com/purchase?key=secret_tb_key_123 [Response: {"success":false,"error":"Out of quota","quotaRemaining":0}]',
          }),
        ],
        smsProvider: "textbelt",
        expandedLogId: 88,
        onToggleExpand: () => undefined,
        formatAlertCodeLabel: (code) => (code === "test_sms" ? "Test SMS" : code),
      })
    );
    expect(tableHtml).toContain("Textbelt SMS");
    expect(tableHtml).toContain("Failed");
    expect(tableHtml).toContain("+91******8576");
    expect(tableHtml).toContain("Textbelt account has no remaining credits.");
    expect(tableHtml).not.toContain("secret_tb_key_123");
    expect(tableHtml).toContain("[REDACTED]");
  });

  it("renders Textbelt country-restricted state accurately", () => {
    const countryTb: TextbeltStatusSummary = {
      ...BASE_TEXTBELT,
      usingFreeTestKey: true,
      state: "country_restricted",
      error: "Sorry, free SMS are disabled for this country due to abuse.",
    };

    const cardHtml = renderToStaticMarkup(
      React.createElement(SmsStatusOverviewCard, {
        smsProvider: "textbelt",
        textbeltStatus: countryTb,
        twilioStatus: BASE_TWILIO,
      })
    );
    expect(cardHtml).toContain("Textbelt SMS");
    expect(cardHtml).toContain("Country Restricted");
    expect(cardHtml).toContain("Free Textbelt SMS is not available for this destination.");

    const tableHtml = renderToStaticMarkup(
      React.createElement(DeliveryHistoryTable, {
        logs: [
          makeSmsLog({
            id: 89,
            http_status: 200,
            provider_response:
              'Free Textbelt SMS is not available for this destination. [Response: {"success":false,"error":"Sorry, free SMS are disabled for this country due to abuse."}]',
          }),
        ],
        smsProvider: "textbelt",
        expandedLogId: null,
        onToggleExpand: () => undefined,
        formatAlertCodeLabel: () => "Test SMS",
      })
    );
    expect(tableHtml).toContain("Textbelt SMS");
    expect(tableHtml).toContain("Free Textbelt SMS is not available for this destination.");
  });

  it("keeps Textbelt accepted and delivered states strictly distinct", () => {
    const acceptedTb: TextbeltStatusSummary = {
      ...BASE_TEXTBELT,
      quotaRemaining: 9,
      state: "accepted",
      lastDeliveryStatus: "accepted",
    };

    const acceptedCardHtml = renderToStaticMarkup(
      React.createElement(SmsStatusOverviewCard, {
        smsProvider: "textbelt",
        textbeltStatus: acceptedTb,
        twilioStatus: BASE_TWILIO,
      })
    );
    expect(acceptedCardHtml).toContain("Accepted (Unconfirmed)");
    expect(acceptedCardHtml).toContain("carrier delivery not yet confirmed");
    expect(acceptedCardHtml).not.toContain(">Delivered<");

    const acceptedTableHtml = renderToStaticMarkup(
      React.createElement(DeliveryHistoryTable, {
        logs: [
          makeSmsLog({
            id: 90,
            status: "sent",
            delivery_status: "accepted",
            http_status: 200,
            twilio_sid: "textbelt:554433",
            provider_response: "Accepted by Textbelt gateway (textId: 554433; carrier delivery unconfirmed)",
          }),
        ],
        smsProvider: "textbelt",
        expandedLogId: 90,
        onToggleExpand: () => undefined,
        formatAlertCodeLabel: () => "Test SMS",
      })
    );
    expect(acceptedTableHtml).toContain("Accepted (Unconfirmed)");
    expect(acceptedTableHtml).toContain("Textbelt Text ID:");
    expect(acceptedTableHtml).toContain("554433");
    expect(acceptedTableHtml).not.toContain(">Delivered<");

    const deliveredTb: TextbeltStatusSummary = {
      ...BASE_TEXTBELT,
      quotaRemaining: 8,
      state: "delivered",
      lastDeliveryStatus: "delivered",
    };
    const deliveredCardHtml = renderToStaticMarkup(
      React.createElement(SmsStatusOverviewCard, {
        smsProvider: "textbelt",
        textbeltStatus: deliveredTb,
        twilioStatus: BASE_TWILIO,
      })
    );
    expect(deliveredCardHtml).toContain("Textbelt SMS");
    expect(deliveredCardHtml).toContain(">Delivered<");

    const deliveredTableHtml = renderToStaticMarkup(
      React.createElement(DeliveryHistoryTable, {
        logs: [
          makeSmsLog({
            id: 91,
            status: "sent",
            delivery_status: "delivered",
            http_status: 200,
            twilio_sid: "textbelt:554433",
            provider_response: 'Textbelt status DELIVERED (textId: 554433): {"status":"DELIVERED"}',
          }),
        ],
        smsProvider: "textbelt",
        expandedLogId: null,
        onToggleExpand: () => undefined,
        formatAlertCodeLabel: () => "Test SMS",
      })
    );
    expect(deliveredTableHtml).toContain(">Delivered<");
  });

  it("renders Twilio SMS label and trial/failure explanations when SMS_PROVIDER=twilio", () => {
    const trialTw: TwilioStatusSummary = {
      ...BASE_TWILIO,
      state: "trial_restricted",
      lastErrorCode: 572006,
      trialRestricted: true,
      upgradeRequired: true,
    };

    const cardHtml = renderToStaticMarkup(
      React.createElement(SmsStatusOverviewCard, {
        smsProvider: "twilio",
        textbeltStatus: BASE_TEXTBELT,
        twilioStatus: trialTw,
      })
    );
    expect(cardHtml).toContain("Twilio SMS");
    expect(cardHtml).toContain("Trial Restricted");
    expect(cardHtml).toContain("572006");
    expect(cardHtml).not.toContain("Textbelt SMS");

    const tableHtml = renderToStaticMarkup(
      React.createElement(DeliveryHistoryTable, {
        logs: [
          makeSmsLog({
            id: 75,
            http_status: 400,
            provider_response:
              "Twilio Trial restriction (572006): Trial accounts block custom SMS bodies.",
          }),
        ],
        smsProvider: "twilio",
        expandedLogId: 75,
        onToggleExpand: () => undefined,
        formatAlertCodeLabel: () => "Test SMS",
      })
    );
    expect(tableHtml).toContain("Twilio SMS");
    expect(tableHtml).toContain("Twilio Trial blocks custom SMS messages (572006)");
  });
});
