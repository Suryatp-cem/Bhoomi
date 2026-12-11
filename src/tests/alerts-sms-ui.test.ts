import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DeliveryHistoryTable,
  TelegramDeliveryChannelBox,
  TelegramStatusOverviewCard,
  type AlertDeliveryLogItem,
} from "../components/AlertsSmsSections";
import type { TelegramStatusSummary } from "../lib/smsUi";

const BASE_TELEGRAM: TelegramStatusSummary = {
  configured: true,
  botUsername: "BhoomiFarmAlertsBot",
  botDeepLink: "https://t.me/BhoomiFarmAlertsBot",
  linked: false,
  chatIdMasked: null,
  telegramUsername: null,
  telegramFirstName: null,
  connectedAt: null,
  notificationsEnabled: true,
  state: "not_linked",
  lastDeliveryStatus: null,
  error: null,
};

function makeTelegramLog(overrides: Partial<AlertDeliveryLogItem>): AlertDeliveryLogItem {
  return {
    id: 101,
    farm_record_id: 2,
    channel: "telegram",
    alert_code: "test_telegram",
    severity: "info",
    recipient: "812***901",
    message: "BHOOMI TEST",
    status: "sent",
    delivery_status: "delivered",
    telegram_message_id: 42,
    http_status: 200,
    provider_response: "Delivered via @BhoomiFarmAlertsBot (message_id: 42)",
    created_at: "2026-12-11T12:00:00.000Z",
    ...overrides,
  };
}

describe("Alerts Telegram Status & Delivery UI", () => {
  it("renders unlinked Telegram status with Connect Telegram and Open Telegram Bot actions", () => {
    const cardHtml = renderToStaticMarkup(
      React.createElement(TelegramStatusOverviewCard, { telegramStatus: BASE_TELEGRAM })
    );
    expect(cardHtml).toContain("Telegram Bot");
    expect(cardHtml).toContain("Not Linked");
    expect(cardHtml).toContain("@BhoomiFarmAlertsBot");

    const boxHtml = renderToStaticMarkup(
      React.createElement(TelegramDeliveryChannelBox, {
        telegramStatus: BASE_TELEGRAM,
        telegramEnabled: false,
        connecting: false,
        checkingLink: false,
        pendingDeepLink: "https://t.me/BhoomiFarmAlertsBot?start=abc123",
        onToggleEnabled: () => undefined,
        onConnectTelegram: () => undefined,
        onCheckConnection: () => undefined,
        onDisconnect: () => undefined,
      })
    );
    expect(boxHtml).toContain("Connect Telegram");
    expect(boxHtml).toContain("Open Telegram Bot");
    expect(boxHtml).toContain("https://t.me/BhoomiFarmAlertsBot?start=abc123");
    expect(boxHtml).toContain("Check Connection");
  });

  it("renders connected Telegram status with masked chat ID and Disconnect action", () => {
    const connected: TelegramStatusSummary = {
      ...BASE_TELEGRAM,
      linked: true,
      chatIdMasked: "812***901",
      telegramUsername: "@ramesh_farm",
      connectedAt: "2026-12-11T11:50:00.000Z",
      state: "connected",
    };

    const cardHtml = renderToStaticMarkup(
      React.createElement(TelegramStatusOverviewCard, { telegramStatus: connected })
    );
    expect(cardHtml).toContain("Connected");
    expect(cardHtml).toContain("@ramesh_farm");
    expect(cardHtml).toContain("812***901");

    const boxHtml = renderToStaticMarkup(
      React.createElement(TelegramDeliveryChannelBox, {
        telegramStatus: connected,
        telegramEnabled: true,
        connecting: false,
        checkingLink: false,
        pendingDeepLink: null,
        onToggleEnabled: () => undefined,
        onConnectTelegram: () => undefined,
        onCheckConnection: () => undefined,
        onDisconnect: () => undefined,
      })
    );
    expect(boxHtml).toContain("Disconnect");
    expect(boxHtml).toContain("812***901");
  });

  it("renders failed Telegram delivery logs clearly while redacting any bot token", () => {
    const failedHtml = renderToStaticMarkup(
      React.createElement(DeliveryHistoryTable, {
        logs: [
          makeTelegramLog({
            id: 205,
            status: "failed",
            delivery_status: "failed",
            telegram_message_id: null,
            http_status: 403,
            provider_response:
              "Error calling https://api.telegram.org/bot9006015142:SECRETTOKENVALUE1234567890/sendMessage: Forbidden: bot was blocked by the user",
          }),
        ],
        expandedLogId: 205,
        onToggleExpand: () => undefined,
        formatAlertCodeLabel: (code) => (code === "test_telegram" ? "Test Telegram" : code),
      })
    );

    expect(failedHtml).toContain("telegram");
    expect(failedHtml).toContain("Test Telegram");
    expect(failedHtml).toContain("Failed");
    expect(failedHtml).toContain("bot was blocked or stopped in Telegram");
    expect(failedHtml).not.toContain("SECRETTOKENVALUE1234567890");
    expect(failedHtml).toContain("bot[REDACTED]");
  });

  it("renders delivered Telegram message ID in expanded history row", () => {
    const okHtml = renderToStaticMarkup(
      React.createElement(DeliveryHistoryTable, {
        logs: [makeTelegramLog({ id: 301, telegram_message_id: 9876 })],
        expandedLogId: 301,
        onToggleExpand: () => undefined,
        formatAlertCodeLabel: () => "Low Soil Moisture",
      })
    );

    expect(okHtml).toContain("Delivered");
    expect(okHtml).toContain("Telegram Message ID:");
    expect(okHtml).toContain("9876");
  });
});
