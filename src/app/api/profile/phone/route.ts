export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import { mobileLookupCandidates, normalizeMobileE164 } from "@/lib/validation";
import { sendTwilioSms } from "@/lib/notifications";

function hashOtp(farmerId: number, code: string): string {
  const secret = process.env.AUTH_SECRET || "bhoomi-otp-salt";
  return crypto.createHmac("sha256", secret).update(`${farmerId}:${code}`).digest("hex");
}

export async function PUT(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as {
      mobile?: string;
      smsOptIn?: boolean;
    };

    const current = await queryOne<{ mobile: string; mobile_verified: boolean; sms_opt_in: boolean }>(
      `SELECT mobile, COALESCE(mobile_verified, FALSE) AS mobile_verified, COALESCE(sms_opt_in, FALSE) AS sms_opt_in
         FROM farms WHERE id = $1`,
      [farmer.farmerId]
    );
    if (!current) return NextResponse.json({ ok: false, error: "Farmer not found." }, { status: 404 });

    let nextMobile = current.mobile;
    let mobileChanged = false;
    if (typeof body.mobile === "string" && body.mobile.trim()) {
      const normalized = normalizeMobileE164(body.mobile);
      if (!normalized) {
        return NextResponse.json(
          { ok: false, error: "Invalid mobile number. Include country code (e.g. +91XXXXXXXXXX)." },
          { status: 400 }
        );
      }
      const candidates = mobileLookupCandidates(normalized);
      const conflict = await queryOne<{ id: number }>(
        `SELECT id FROM farms WHERE mobile = ANY($1::text[]) AND id <> $2`,
        [candidates, farmer.farmerId]
      );
      if (conflict) {
        return NextResponse.json({ ok: false, error: "This mobile number is already registered to another account." }, { status: 409 });
      }
      mobileChanged = normalized !== current.mobile;
      nextMobile = normalized;
    }

    const nextOptIn = typeof body.smsOptIn === "boolean" ? body.smsOptIn : current.sms_opt_in;
    await execute(
      `UPDATE farms
          SET mobile = $1,
              mobile_verified = CASE WHEN $2 THEN FALSE ELSE mobile_verified END,
              mobile_verified_at = CASE WHEN $2 THEN NULL ELSE mobile_verified_at END,
              mobile_verification_code_hash = CASE WHEN $2 THEN NULL ELSE mobile_verification_code_hash END,
              sms_opt_in = $3,
              sms_opt_in_at = CASE WHEN $3 AND NOT COALESCE(sms_opt_in, FALSE) THEN NOW() ELSE sms_opt_in_at END
        WHERE id = $4`,
      [nextMobile, mobileChanged, nextOptIn, farmer.farmerId]
    );

    if (mobileChanged) {
      const oldCandidates = mobileLookupCandidates(current.mobile);
      await execute(
        `UPDATE alert_notification_settings
            SET sms_phone = $1,
                updated_at = NOW()
          WHERE farmer_id = $2
            AND (sms_phone IS NULL OR sms_phone = ANY($3::text[]))`,
        [nextMobile, farmer.farmerId, oldCandidates]
      ).catch(() => undefined);
    }

    const updated = await queryOne<{
      mobile: string;
      mobile_verified: boolean;
      sms_opt_in: boolean;
    }>(`SELECT mobile, COALESCE(mobile_verified, FALSE) AS mobile_verified, COALESCE(sms_opt_in, FALSE) AS sms_opt_in FROM farms WHERE id = $1`, [
      farmer.farmerId,
    ]);

    return NextResponse.json({ ok: true, farmer: updated });
  } catch {
    return NextResponse.json({ ok: false, error: "Failed to update phone settings." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as {
      action?: "send_code" | "verify_code";
      code?: string;
    };

    const row = await queryOne<{
      mobile: string;
      mobile_verified: boolean;
      mobile_verification_code_hash: string | null;
      mobile_verification_expires_at: string | null;
    }>(
      `SELECT mobile, COALESCE(mobile_verified, FALSE) AS mobile_verified,
              mobile_verification_code_hash, mobile_verification_expires_at::text
         FROM farms WHERE id = $1`,
      [farmer.farmerId]
    );
    if (!row) return NextResponse.json({ ok: false, error: "Farmer not found." }, { status: 404 });

    if (body.action === "send_code") {
      const normalized = normalizeMobileE164(row.mobile);
      if (!normalized) {
        return NextResponse.json(
          { ok: false, error: "Invalid mobile number on account. Update it with country code first." },
          { status: 400 }
        );
      }
      const otp = String(crypto.randomInt(100000, 999999));
      const otpHash = hashOtp(farmer.farmerId, otp);

      const smsRes = await sendTwilioSms(
        normalized,
        `BHOOMI Verification Code: ${otp}. Valid for 10 minutes. Do not share this code.`
      );
      if (smsRes.status !== "sent") {
        return NextResponse.json(
          { ok: false, error: smsRes.detail, status: smsRes.status },
          { status: smsRes.httpStatus ?? 502 }
        );
      }

      await execute(
        `UPDATE farms
            SET mobile = $1,
                mobile_verification_code_hash = $2,
                mobile_verification_expires_at = NOW() + INTERVAL '10 minutes'
          WHERE id = $3`,
        [normalized, otpHash, farmer.farmerId]
      );

      return NextResponse.json({
        ok: true,
        twilioSid: smsRes.twilioSid,
        deliveryStatus: smsRes.deliveryStatus,
        message: `Verification code sent to ${normalized} (${smsRes.deliveryStatus}).`,
      });
    }

    if (body.action === "verify_code") {
      const code = String(body.code ?? "").trim();
      if (!/^\d{6}$/.test(code)) {
        return NextResponse.json({ ok: false, error: "Enter the 6-digit verification code." }, { status: 400 });
      }
      if (!row.mobile_verification_code_hash || !row.mobile_verification_expires_at) {
        return NextResponse.json({ ok: false, error: "No active verification code. Request a new code first." }, { status: 400 });
      }
      if (new Date(row.mobile_verification_expires_at).getTime() < Date.now()) {
        return NextResponse.json({ ok: false, error: "Verification code expired. Request a new code." }, { status: 400 });
      }
      const expectedHash = hashOtp(farmer.farmerId, code);
      if (!crypto.timingSafeEqual(Buffer.from(expectedHash), Buffer.from(row.mobile_verification_code_hash))) {
        return NextResponse.json({ ok: false, error: "Incorrect verification code." }, { status: 400 });
      }

      await execute(
        `UPDATE farms
            SET mobile_verified = TRUE,
                mobile_verified_at = NOW(),
                mobile_verification_code_hash = NULL,
                mobile_verification_expires_at = NULL
          WHERE id = $1`,
        [farmer.farmerId]
      );

      return NextResponse.json({ ok: true, mobile_verified: true });
    }

    return NextResponse.json({ ok: false, error: "Invalid action." }, { status: 400 });
  } catch {
    return NextResponse.json({ ok: false, error: "Verification request failed." }, { status: 500 });
  }
}
