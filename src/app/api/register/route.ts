export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import db, { hashPassword } from "@/lib/db";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { name, mobile, password, village, district, state, preferredLanguage } = body;
    if (![name, mobile, password, village, district, state].every(Boolean)) {
      return NextResponse.json({ ok: false, error: "missing" }, { status: 400 });
    }
    if (!/^[6-9]\d{9}$/.test(String(mobile))) {
      return NextResponse.json({ ok: false, error: "mobile" }, { status: 400 });
    }
    if (String(password).length < 4) {
      return NextResponse.json({ ok: false, error: "password" }, { status: 400 });
    }
    const existing = db.prepare("SELECT id FROM farmers WHERE mobile=?").get(mobile);
    if (existing) return NextResponse.json({ ok: false, error: "exists" }, { status: 409 });
    const { hash, salt } = hashPassword(String(password));
    const info = db.prepare(
      "INSERT INTO farmers (name,mobile,password_hash,salt,village,district,state,preferred_language,created_at) VALUES (?,?,?,?,?,?,?,?,?)"
    ).run(name, mobile, hash, salt, village, district, state, preferredLanguage || "ml", new Date().toISOString());
    return NextResponse.json({ ok: true, farmerId: Number(info.lastInsertRowid), name });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
