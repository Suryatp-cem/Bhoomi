export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getSessionFarmer } from "@/lib/auth";
import { fetchMlService } from "@/lib/mlClient";

// Core required numeric inputs for the trained LightGBM + Extra Trees bundle.
const REQUIRED_NUMERIC_FIELDS = ["field_area_acres", "soil_moisture"] as const;

// Optional secondary numeric inputs (when omitted/null, handled by the trained bundle's SimpleImputer).
const OPTIONAL_NUMERIC_FIELDS = [
  "soil_temperature",
  "air_temperature",
  "air_humidity",
  "rainfall_mm",
  "forecast_rainfall_mm",
  "wind_speed",
  "forecast_temperature",
  "et0_mm",
] as const;

const CATEGORICAL_FIELDS = ["crop_type", "growth_stage", "soil_type"] as const;

export async function POST(req: Request) {
  try {
    const farmer = await getSessionFarmer();
    if (!farmer) {
      return NextResponse.json({ ok: false, error: "not authenticated" }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const payload: Record<string, string | number | null> = {};

    for (const f of CATEGORICAL_FIELDS) {
      const v = body?.[f];
      if (typeof v !== "string" || v.trim() === "") {
        return NextResponse.json(
          { ok: false, error: `Missing required input: ${f}.`, code: "missing_input" },
          { status: 422 },
        );
      }
      payload[f] = v.trim();
    }

    for (const f of REQUIRED_NUMERIC_FIELDS) {
      const v = body?.[f];
      if (v === null || v === undefined || v === "") {
        return NextResponse.json(
          { ok: false, error: `Missing required input: ${f}.`, code: "missing_input" },
          { status: 422 },
        );
      }
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n)) {
        return NextResponse.json(
          { ok: false, error: `Invalid numeric value for ${f}.`, code: "invalid_input" },
          { status: 422 },
        );
      }
      payload[f] = n;
    }

    for (const f of OPTIONAL_NUMERIC_FIELDS) {
      const v = body?.[f];
      if (v === null || v === undefined || v === "") {
        payload[f] = null;
        continue;
      }
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n)) {
        return NextResponse.json(
          { ok: false, error: `Invalid numeric value for ${f}.`, code: "invalid_input" },
          { status: 422 },
        );
      }
      payload[f] = n;
    }

    if (typeof body?.timestamp === "string" && body.timestamp.trim() !== "") {
      payload.timestamp = body.timestamp.trim();
    }

    try {
      const mlRes = await fetchMlService("/predict-irrigation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }, 15000);
      const mlJson = await mlRes.json().catch(() => ({} as Record<string, unknown>));
      if (!mlRes.ok || !mlJson?.ok) {
        const detail =
          typeof mlJson?.detail === "string"
            ? mlJson.detail
            : typeof mlJson?.error === "string"
              ? mlJson.error
              : "Prediction request failed.";
        return NextResponse.json(
          { ok: false, error: detail, code: "ml_error" },
          { status: mlRes.ok ? 422 : mlRes.status },
        );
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
    return NextResponse.json(
      { ok: false, error: "Unexpected error while generating irrigation prediction." },
      { status: 500 },
    );
  }
}