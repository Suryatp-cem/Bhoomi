export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { fetchMlService } from "@/lib/mlClient";

const V2_CLASSIFIER_FEATURES = [
  "zone_id",
  "soil_moisture",
  "soil_temperature_0-7cm",
  "soil_temperature_7-18cm",
  "ec",
  "ph",
  "weather_temp",
  "weather_humidity",
  "weather_rain",
  "weather_pressure",
  "weather_wind_speed",
  "weather_radiation",
] as const;

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    // Build the feature payload for the v2 classifier (12 features).
    // zone_id is a string (categorical); all others are numeric or null.
    const features: Record<string, string | number | null> = {};
    for (const f of V2_CLASSIFIER_FEATURES) {
      const v = body?.[f];
      if (v === null || v === undefined || v === "") {
        features[f] = null;
        continue;
      }
      if (f === "zone_id") {
        features[f] = String(v);
      } else {
        const n = typeof v === "number" ? v : Number(v);
        features[f] = Number.isFinite(n) ? n : null;
      }
    }

    // Require at least one provided feature
    const anyProvided = V2_CLASSIFIER_FEATURES.some((f) => features[f] != null);
    if (!anyProvided) {
      return NextResponse.json(
        { ok: false, error: "Provide at least one model feature value to run prediction.", code: "no_features" },
        { status: 422 },
      );
    }

    try {
      const mlRes = await fetchMlService("/predict-v2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(features),
      }, 10000);
      const mlJson = await mlRes.json().catch(() => ({} as Record<string, unknown>));
      if (!mlRes.ok || !mlJson?.ok) {
        const detail =
          typeof mlJson?.detail === "string"
            ? mlJson.detail
            : typeof mlJson?.error === "string"
              ? mlJson.error
              : "Prediction request failed.";
        return NextResponse.json({ ok: false, error: detail, code: "ml_error" }, { status: mlRes.ok ? 422 : mlRes.status });
      }
      return NextResponse.json({ ok: true, ...mlJson });
    } catch (e) {
      const msg =
        e instanceof Error && e.name === "AbortError"
          ? "Prediction service timed out."
          : "Could not reach prediction service. Ensure the prediction service is running and configured correctly.";
      return NextResponse.json({ ok: false, error: msg, code: "ml_unavailable" }, { status: 503 });
    }
    } catch {
      return NextResponse.json({ ok: false, error: "Unexpected error while generating v2 prediction." }, { status: 500 });
  }
}
