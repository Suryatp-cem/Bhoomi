/**
 * BHOOMI Smart Irrigation — Free Gmail HTTPS Relay (Google Apps Script)
 *
 * Works on Render Free tier because outbound traffic uses HTTPS (port 443),
 * avoiding Render's blocked outbound SMTP ports (25, 465, 587).
 *
 * Setup (2 minutes):
 * 1. Open https://script.google.com and click "New project".
 * 2. Replace Code.gs with this script and optionally set WEBHOOK_SECRET.
 * 3. Click Deploy -> New deployment -> Select type: Web app.
 * 4. Set:
 *      - Execute as: Me
 *      - Who has access: Anyone
 * 5. Click Deploy, authorize Gmail access, and copy the Web App URL ending in /exec.
 * 6. Paste that URL into BHOOMI Alerts -> "Gmail HTTPS Relay" OR set GMAIL_WEBHOOK_URL in Render Environment.
 */

var WEBHOOK_SECRET = ""; // Optional: if set, must match GMAIL_WEBHOOK_SECRET in BHOOMI

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse({ ok: true, service: "bhoomi-gmail-https-relay" });
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
    var data = JSON.parse(raw);

    if (WEBHOOK_SECRET && String(data.secret || "") !== WEBHOOK_SECRET) {
      return jsonResponse({ ok: false, error: "Unauthorized: invalid webhook secret." });
    }

    var to = String(data.to || "").trim();
    var subject = String(data.subject || "[BHOOMI] Farm Alert").trim();
    var text = String(data.text || "").trim();
    var html = data.html ? String(data.html) : "";

    if (!to || to.indexOf("@") === -1) {
      return jsonResponse({ ok: false, error: "Invalid recipient email." });
    }

    var options = { name: "BHOOMI Smart Irrigation" };
    if (html) {
      options.htmlBody = html;
    }

    GmailApp.sendEmail(to, subject, text || "BHOOMI Irrigation Alert", options);
    return jsonResponse({ ok: true, deliveredTo: to });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
