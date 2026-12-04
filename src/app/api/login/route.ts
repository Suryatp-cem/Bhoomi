export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { queryOne, verifyPassword } from "@/lib/db";
import { createSession, registerLoginFailure, isLoginRateLimited, clearLoginFailures } from "@/lib/auth";
import { mobileLookupCandidates } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    const { mobile, password } = await req.json();
    if (!mobile || !password) return NextResponse.json({ ok: false, error: "missing" }, { status: 400 });

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
               req.headers.get("x-real-ip") ||
               "unknown";

    const limit = isLoginRateLimited(String(mobile), ip);
    if (limit.limited) {
      return NextResponse.json(
        { ok: false, error: "Invalid mobile number or password" },
        { status: 429 }
      );
    }

    const candidates = mobileLookupCandidates(String(mobile));
    const row = await queryOne<{ id: number; farmer_name: string; mobile: string; password_hash: string; salt: string }>(
      "SELECT id, farmer_name, mobile, password_hash, salt FROM farms WHERE mobile = ANY($1::text[])",
      [candidates]
    );
    if (!row) {
      registerLoginFailure(String(mobile), ip);
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 401 });
    }
    if (!verifyPassword(String(password), row.salt, row.password_hash)) {
      registerLoginFailure(String(mobile), ip);
      return NextResponse.json({ ok: false, error: "invalid" }, { status: 401 });
    }

    clearLoginFailures(String(mobile), ip);
    await createSession({ farmerId: row.id, name: row.farmer_name, mobile: row.mobile });
    return NextResponse.json({ ok: true, farmerId: row.id, name: row.farmer_name, mobile: row.mobile });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
