"use client";

import React, { useState } from "react";
import { AlertTriangle, Droplets, Loader2, Sparkles } from "lucide-react";

export type TrainedModelPrefill = {
  cropType?: string | null;
  growthStage?: string | null;
  soilType?: string | null;
  soilMoisture?: number | null;
  soilTemperature?: number | null;
  airTemperature?: number | null;
  airHumidity?: number | null;
  rainfallMm?: number | null;
  windSpeed?: number | null;
};

type IrrigationResponse = {
  ok: true;
  irrigation_required: boolean;
  irrigation_probability_pct: number;
  irrigation_amount_mm: number;
  water_litres: number;
  field_area_acres: number;
  threshold: number;
  classifier: string;
  regressor: string;
  in_training_range: boolean;
  warnings: string[];
  features_used: Record<string, unknown>;
  note: string;
};

type NumericKey =
  | "field_area_acres"
  | "soil_moisture"
  | "soil_temperature"
  | "air_temperature"
  | "air_humidity"
  | "rainfall_mm"
  | "forecast_rainfall_mm"
  | "wind_speed"
  | "forecast_temperature"
  | "et0_mm";

const NUMERIC_FIELDS: { key: NumericKey; label: string; unit: string; step: number }[] = [
  { key: "field_area_acres", label: "Field area", unit: "acres", step: 0.1 },
  { key: "soil_moisture", label: "Soil moisture", unit: "%", step: 0.1 },
  { key: "soil_temperature", label: "Soil temperature", unit: "°C", step: 0.1 },
  { key: "air_temperature", label: "Air temperature", unit: "°C", step: 0.1 },
  { key: "air_humidity", label: "Air humidity", unit: "%", step: 1 },
  { key: "rainfall_mm", label: "Current rainfall", unit: "mm", step: 0.1 },
  { key: "forecast_rainfall_mm", label: "Forecast rainfall", unit: "mm", step: 0.1 },
  { key: "wind_speed", label: "Wind speed", unit: "m/s", step: 0.1 },
  { key: "forecast_temperature", label: "Forecast temperature", unit: "°C", step: 0.1 },
  { key: "et0_mm", label: "Reference ET0", unit: "mm", step: 0.1 },
];

function fmt(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}

export function TrainedIrrigationModel({ prefill }: { prefill?: TrainedModelPrefill | null }) {
  const [values, setValues] = useState<Record<NumericKey, string>>(() => ({
    field_area_acres: "",
    soil_moisture: prefill?.soilMoisture != null ? String(prefill.soilMoisture) : "",
    soil_temperature: prefill?.soilTemperature != null ? String(prefill.soilTemperature) : "",
    air_temperature: prefill?.airTemperature != null ? String(prefill.airTemperature) : "",
    air_humidity: prefill?.airHumidity != null ? String(prefill.airHumidity) : "",
    rainfall_mm: prefill?.rainfallMm != null ? String(prefill.rainfallMm) : "",
    forecast_rainfall_mm: "",
    wind_speed: prefill?.windSpeed != null ? String(prefill.windSpeed) : "",
    forecast_temperature: "",
    et0_mm: "",
  }));
  const [cropType, setCropType] = useState(prefill?.cropType ?? "");
  const [growthStage, setGrowthStage] = useState(prefill?.growthStage ?? "");
  const [soilType, setSoilType] = useState(prefill?.soilType ?? "");
  const [timestamp, setTimestamp] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IrrigationResponse | null>(null);

  const setNum = (k: NumericKey, v: string) => setValues((p) => ({ ...p, [k]: v }));

  const run = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const body: Record<string, unknown> = {
        crop_type: cropType,
        growth_stage: growthStage,
        soil_type: soilType,
      };
      for (const f of NUMERIC_FIELDS) {
        const raw = values[f.key];
        body[f.key] = raw.trim() === "" ? null : Number(raw);
      }
      if (timestamp.trim() !== "") body.timestamp = timestamp.trim();

      const res = await fetch("/api/ml/predict-irrigation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.ok === false) {
        setError(j?.error || "Prediction failed.");
      } else {
        setResult(j as IrrigationResponse);
      }
    } catch {
      setError("Could not reach prediction service.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center gap-2">
        <Sparkles className="h-5 w-5 text-[var(--forest)]" />
        <h2 className="text-lg font-black text-[var(--ink)]">Trained Model Prediction</h2>
      </div>
      <p className="mb-4 text-sm text-gray-600">
        Uses the newly trained LightGBM classifier and Extra Trees regressor. The classifier
        decides whether irrigation is required; the regressor estimates the water amount.
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          <span className="mb-1 block font-semibold">Crop type</span>
          <input
            value={cropType}
            onChange={(e) => setCropType(e.target.value)}
            placeholder="e.g. Banana"
            className="w-full rounded-lg border border-gray-200 px-3 py-2"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-semibold">Growth stage</span>
          <input
            value={growthStage}
            onChange={(e) => setGrowthStage(e.target.value)}
            placeholder="e.g. Vegetative"
            className="w-full rounded-lg border border-gray-200 px-3 py-2"
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-semibold">Soil type</span>
          <input
            value={soilType}
            onChange={(e) => setSoilType(e.target.value)}
            placeholder="e.g. Loam"
            className="w-full rounded-lg border border-gray-200 px-3 py-2"
          />
        </label>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {NUMERIC_FIELDS.map((f) => (
          <label key={f.key} className="text-sm">
            <span className="mb-1 block font-semibold">
              {f.label} <span className="font-normal text-gray-600">({f.unit})</span>
            </span>
            <input
              type="number"
              step={f.step}
              value={values[f.key]}
              onChange={(e) => setNum(f.key, e.target.value)}
              className="w-full rounded-lg border border-gray-200 px-3 py-2"
            />
          </label>
        ))}
        <label className="text-sm">
          <span className="mb-1 block font-semibold">
            Timestamp <span className="font-normal text-gray-600">(optional)</span>
          </span>
          <input
            type="datetime-local"
            value={timestamp}
            onChange={(e) => setTimestamp(e.target.value)}
            className="w-full rounded-lg border border-gray-200 px-3 py-2"
          />
        </label>
      </div>

      <div className="mt-4">
        <button
          type="button"
          onClick={run}
          disabled={loading}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--forest)] px-6 py-3 text-base font-black text-white shadow hover:brightness-110 disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Droplets className="h-5 w-5" />}
          {loading ? "Predicting…" : "Run trained model"}
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-5 space-y-4">
          <div
            className={`rounded-xl border px-4 py-3 ${
              result.irrigation_required
                ? "border-amber-300 bg-amber-50"
                : "border-green-300 bg-green-50"
            }`}
          >
            <p className="text-lg font-black">
              {result.irrigation_required ? "Irrigation Required" : "No Irrigation Required"}
            </p>
            <p className="text-sm text-gray-600">
              Irrigation probability: {fmt(result.irrigation_probability_pct, 2)}% (decision
              threshold {fmt(result.threshold * 100, 0)}%)
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-gray-200 p-3">
              <p className="text-xs text-gray-600">Estimated water requirement</p>
              <p className="text-xl font-black">{fmt(result.irrigation_amount_mm, 2)} mm</p>
            </div>
            <div className="rounded-xl border border-gray-200 p-3">
              <p className="text-xs text-gray-600">Approximate water quantity</p>
              <p className="text-xl font-black">{fmt(result.water_litres, 0)} L</p>
            </div>
            <div className="rounded-xl border border-gray-200 p-3">
              <p className="text-xs text-gray-600">Field area</p>
              <p className="text-xl font-black">{fmt(result.field_area_acres, 2)} acres</p>
            </div>
          </div>

          {result.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
              <p className="mb-1 flex items-center gap-2 text-sm font-bold text-amber-800">
                <AlertTriangle className="h-4 w-4" /> Input outside training range
              </p>
              <ul className="list-disc pl-6 text-sm text-amber-800">
                {result.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-xs text-gray-600">{result.note}</p>

          <details className="rounded-xl border border-gray-200 p-3 text-sm">
            <summary className="cursor-pointer font-semibold">Input conditions used</summary>
            <dl className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-3">
              {Object.entries(result.features_used).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2 border-b border-gray-200 py-1">
                  <dt className="text-gray-600">{k}</dt>
                  <dd className="font-semibold">{v == null ? "—" : String(v)}</dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      )}
    </section>
  );
}