export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { hashPassword, queryOne } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { mobileLookupCandidates, normalizeMobileE164 } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { name, mobile, password, village, district, state, preferredLanguage, smsConsent } = body;
    if (![name, mobile, password, village, district, state].every(Boolean)) {
      return NextResponse.json({ ok: false, error: "missing" }, { status: 400 });
    }
    const normalizedMobile = normalizeMobileE164(String(mobile));
    if (!normalizedMobile) {
      return NextResponse.json({ ok: false, error: "mobile" }, { status: 400 });
    }
    if (String(password).length < 8) {
      return NextResponse.json({ ok: false, error: "password" }, { status: 400 });
    }
    const candidates = mobileLookupCandidates(normalizedMobile);
    const existing = await queryOne<{ id: number }>(
      "SELECT id FROM farms WHERE mobile = ANY($1::text[])",
      [candidates]
    );
    if (existing) return NextResponse.json({ ok: false, error: "exists" }, { status: 409 });

    const { hash, salt } = hashPassword(String(password));
    const optedIn = Boolean(smsConsent);
    const row = await queryOne<{ id: number }>(
      `INSERT INTO farms (
        farmer_name, mobile, password_hash, salt, farm_name, farm_location,
        village, district, state, farm_area, area_unit, soil_type, crop_name,
        planting_date, growth_stage, preferred_language, sms_opt_in, sms_opt_in_at
      ) VALUES ($1,$2,$3,$4,'','',$5,$6,$7,'','acres','','','', '', $8, $9, $10)
      RETURNING id`,
      [
        String(name).trim(),
        normalizedMobile,
        hash,
        salt,
        String(village).trim(),
        String(district).trim(),
        String(state).trim(),
        preferredLanguage || "en",
        optedIn,
        optedIn ? new Date().toISOString() : null,
      ]
    );
    const farmerId = row?.id as number;
    await createSession(
      { farmerId, name: String(name).trim(), mobile: normalizedMobile },
      { onboarding: true }
    );
    return NextResponse.json({ ok: true, farmerId, name: String(name).trim(), mobile: normalizedMobile });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
