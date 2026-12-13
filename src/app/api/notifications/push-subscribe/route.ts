export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import { getOrCreateVapidConfig } from "@/lib/notifications";

export async function GET() {
  const farmer = await getSessionFarmer();
  if (!farmer) {
    return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
  }
  const vapid = await getOrCreateVapidConfig();
  const rows = await query<{ id: number; endpoint: string; created_at: string }>(
    `SELECT id, endpoint, created_at::text FROM push_subscriptions WHERE farmer_id = $1 ORDER BY created_at DESC`,
    [farmer.farmerId]
  ).catch(() => []);

  return NextResponse.json({
    ok: true,
    vapidConfigured: vapid.configured,
    vapidValid: vapid.configured && vapid.keyPairValid && vapid.subjectValid,
    vapidError: vapid.error,
    vapidPublicKey: vapid.configured && vapid.keyPairValid ? vapid.publicKey : null,
    subscriptionCount: rows.length,
    endpoints: rows.map((r) => {
      try {
        return new URL(r.endpoint).host;
      } catch {
        return r.endpoint;
      }
    }),
  });
}

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }
    const body = (await req.json().catch(() => ({}))) as {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
    };
    const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
    const p256dh = typeof body.keys?.p256dh === "string" ? body.keys.p256dh.trim() : "";
    const auth = typeof body.keys?.auth === "string" ? body.keys.auth.trim() : "";

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json({ ok: false, error: "Invalid PushSubscription payload." }, { status: 400 });
    }

    const ua = req.headers.get("user-agent") || null;
    await execute(
      `INSERT INTO push_subscriptions (farmer_id, endpoint, p256dh, auth, user_agent)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint)
       DO UPDATE SET farmer_id = EXCLUDED.farmer_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
      [farmer.farmerId, endpoint, p256dh, auth, ua]
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "42P01") {
      return NextResponse.json({ ok: false, error: "Run: npm run migrate" }, { status: 503 });
    }
    return NextResponse.json({ ok: false, error: "Failed to save push subscription." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }
    const body = (await req.json().catch(() => ({}))) as { endpoint?: string };
    const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
    if (endpoint) {
      await execute(`DELETE FROM push_subscriptions WHERE farmer_id = $1 AND endpoint = $2`, [farmer.farmerId, endpoint]);
    } else {
      await execute(`DELETE FROM push_subscriptions WHERE farmer_id = $1`, [farmer.farmerId]);
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "Failed to remove push subscription." }, { status: 500 });
  }
}
