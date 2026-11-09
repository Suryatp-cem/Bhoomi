export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import db, { verifyPassword } from "@/lib/db";

export async function POST(req: Request) {
  try {
    const { mobile, password } = await req.json();
    if (!mobile || !password) return NextResponse.json({ ok: false, error: "missing" }, { status: 400 });
    const row = db.prepare("SELECT id,name,mobile,password_hash,salt FROM farmers WHERE mobile=?").get(mobile) as { id:number; name:string; mobile:string; password_hash:string; salt:string } | undefined;
    if (!row) return NextResponse.json({ ok: false, error: "not_found" }, { status: 401 });
    if (!verifyPassword(String(password), row.salt, row.password_hash)) {
      return NextResponse.json({ ok: false, error: "invalid" }, { status: 401 });
    }
    return NextResponse.json({ ok: true, farmerId: row.id, name: row.name, mobile: row.mobile });
  } catch {
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
