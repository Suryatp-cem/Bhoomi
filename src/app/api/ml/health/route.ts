export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { fetchMlService, getMlServiceUrl } from "@/lib/mlClient";

export async function GET() {
  const url = getMlServiceUrl();
  try {
    const res = await fetchMlService("/health", {}, 10000);
    const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const irModel = (j.irrigation_model as { loaded?: boolean; error?: string } | undefined) ?? undefined;
    const loaded = irModel?.loaded === true;
    return NextResponse.json({
      ok: res.ok && loaded,
      service_reachable: res.ok,
      irrigation_model_loaded: loaded,
      error: !res.ok
        ? "ML service returned an error."
        : !loaded
          ? (irModel?.error || "Irrigation ML bundle is not loaded.")
          : null,
      url,
    });
  } catch (e) {
    const msg =
      e instanceof Error && e.name === "AbortError"
        ? "ML service health check timed out."
        : `ML service not reachable at ${url}. Start it with: npm run ml (or npm run dev:all).`;
    return NextResponse.json({
      ok: false,
      service_reachable: false,
      irrigation_model_loaded: false,
      error: msg,
      url,
    });
  }
}
