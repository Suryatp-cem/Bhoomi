"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  BrainCircuit,
  CheckCircle2,
  CloudRain,
  Droplets,
  History,
  Languages,
  Leaf,
  LineChart,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sprout,
  Sun,
  Thermometer,
  User,
  Waves,
  Wind,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SessionGuard } from "@/components/SessionGuard";
import {
  FEATURE_META,
  GROUP_LABELS,
  GROUP_ORDER,
  ML_MODEL_FEATURES,
  PROVISIONAL_LABEL_RULE,
  PROVISIONAL_MODEL_NOTE,
  clampFeature,
  defaultTimeFeatures,
  formatFeatureValue,
  type MlModelFeature,
} from "@/lib/mlModel";

type FarmRecord = {
  id: number;
  farm_name?: string;
  crop_name?: string;
  location?: string;
  soil_type?: string;
  growth_stage?: string;
};

type PrefillEntry = { value: number | null; source: string; auto: boolean };

type RecordContext = {
  farmId?: number;
  farmRecordId: number;
  farmName?: string;
  cropName?: string | null;
  location?: string | null;
  soilType?: string | null;
  growthStage?: string | null;
  modelFeatures?: Record<string, number | null>;
  featurePrefill?: Record<string, PrefillEntry>;
  soilMoisture?: { value: number | null; source: string; auto: boolean };
  status?: string;
  error?: string | null;
  note?: string;
};

type FeatureState = {
  value: number;
  provided: boolean;
  source: string;
  auto: boolean;
};

type MlResult = {
  ok: boolean;
  prediction?: {
    value?: number | string;
    irrigation_needed?: boolean;
    label?: string;
    probabilities?: Record<string, number> | null;
    label_rule?: string;
  } | null;
  confidence?: number | null;
  missingFeatures?: string[];
  featuresUsed?: Record<string, number | null>;
  features_sent?: Record<string, number | null>;
  provisional_label?: boolean;
  note?: string;
  predictedAt?: string;
  saved?: boolean;
  source?: string;
  scenarioName?: string | null;
  error?: string;
  code?: string;
};

type HistoryItem = {
  id: string;
  farmRecordId: number | null;
  cropType: string | null;
  inputFeatures: Record<string, unknown>;
  prediction: { value: number | null; irrigation_needed: boolean | null; label: string | null };
  confidence: number | null;
  probabilities: Record<string, number> | null;
  missingFeatures: string[];
  provisional_label: boolean;
  note: string | null;
  source: string | null;
  scenarioName: string | null;
  createdAt: string;
};

type ChatMsg = { id: string; role: "user" | "assistant"; content: string; pending?: boolean; error?: boolean };

const SCENARIOS: Array<{
  id: string;
  name: string;
  desc: string;
  icon: React.ReactNode;
  apply: () => { features: Partial<Record<MlModelFeature, { value?: number; provided?: boolean }>>; soilMoisture?: number | null };
}> = [
  {
    id: "dry",
    name: "Dry Field",
    desc: "Low moisture, warm air, no rain",
    icon: <Sun className="h-4 w-4" />,
    apply: () => ({
      soilMoisture: 15,
      features: {
        "soil_temperature_0-7cm": { value: 32, provided: true },
        "soil_temperature_7-18cm": { value: 30, provided: true },
        weather_temp: { value: 34, provided: true },
        weather_humidity: { value: 35, provided: true },
        weather_rain: { value: 0, provided: true },
        water_vol_past_4h: { value: 0, provided: true },
        weather_radiation: { value: 700, provided: true },
      },
    }),
  },
  {
    id: "wet",
    name: "Wet Field",
    desc: "High moisture, recent water/rain",
    icon: <Droplets className="h-4 w-4" />,
    apply: () => ({
      soilMoisture: 75,
      features: {
        "soil_temperature_0-7cm": { value: 24, provided: true },
        "soil_temperature_7-18cm": { value: 23, provided: true },
        weather_temp: { value: 26, provided: true },
        weather_humidity: { value: 78, provided: true },
        weather_rain: { value: 12, provided: true },
        water_vol_past_4h: { value: 15, provided: true },
      },
    }),
  },
  {
    id: "moderate",
    name: "Moderate Soil Moisture",
    desc: "Mid-range moisture, mild weather",
    icon: <Leaf className="h-4 w-4" />,
    apply: () => ({
      soilMoisture: 45,
      features: {
        "soil_temperature_0-7cm": { value: 27, provided: true },
        weather_temp: { value: 29, provided: true },
        weather_humidity: { value: 55, provided: true },
        weather_rain: { value: 0, provided: true },
        water_vol_past_4h: { value: 0, provided: true },
      },
    }),
  },
  {
    id: "hot",
    name: "Hot Weather",
    desc: "High temperature and radiation",
    icon: <Thermometer className="h-4 w-4" />,
    apply: () => ({
      soilMoisture: 28,
      features: {
        weather_temp: { value: 39, provided: true },
        "soil_temperature_0-7cm": { value: 35, provided: true },
        weather_humidity: { value: 30, provided: true },
        weather_radiation: { value: 950, provided: true },
        weather_rain: { value: 0, provided: true },
      },
    }),
  },
  {
    id: "recent_rain",
    name: "Recent Rainfall",
    desc: "Noticeable rain recorded recently",
    icon: <CloudRain className="h-4 w-4" />,
    apply: () => ({
      soilMoisture: 60,
      features: {
        weather_rain: { value: 25, provided: true },
        water_vol_past_4h: { value: 10, provided: true },
        weather_humidity: { value: 85, provided: true },
        weather_temp: { value: 24, provided: true },
      },
    }),
  },
  {
    id: "low_humidity",
    name: "Low Humidity",
    desc: "Dry air conditions",
    icon: <Wind className="h-4 w-4" />,
    apply: () => ({
      soilMoisture: 30,
      features: {
        weather_humidity: { value: 20, provided: true },
        weather_temp: { value: 33, provided: true },
        weather_rain: { value: 0, provided: true },
      },
    }),
  },
  {
    id: "very_dry",
    name: "Very Dry Soil",
    desc: "Very low soil moisture",
    icon: <AlertTriangle className="h-4 w-4" />,
    apply: () => ({
      soilMoisture: 8,
      features: {
        "soil_temperature_0-7cm": { value: 34, provided: true },
        weather_temp: { value: 36, provided: true },
        weather_humidity: { value: 25, provided: true },
        weather_rain: { value: 0, provided: true },
        water_vol_past_4h: { value: 0, provided: true },
      },
    }),
  },
  {
    id: "high_moisture",
    name: "High Soil Moisture",
    desc: "Very wet soil conditions",
    icon: <Waves className="h-4 w-4" />,
    apply: () => ({
      soilMoisture: 88,
      features: {
        "soil_temperature_0-7cm": { value: 22, provided: true },
        weather_humidity: { value: 82, provided: true },
        weather_rain: { value: 5, provided: true },
      },
    }),
  },
  {
    id: "cloudy",
    name: "Cloudy Weather",
    desc: "Lower radiation and cooler air",
    icon: <CloudRain className="h-4 w-4" />,
    apply: () => ({
      soilMoisture: 40,
      features: {
        weather_radiation: { value: 120, provided: true },
        weather_temp: { value: 24, provided: true },
        weather_humidity: { value: 70, provided: true },
        weather_rain: { value: 0, provided: true },
      },
    }),
  },
  {
    id: "custom",
    name: "Custom Conditions",
    desc: "Keep current values; adjust manually",
    icon: <SlidersHorizontal className="h-4 w-4" />,
    apply: () => ({ features: {} }),
  },
];

function defaultFeatureStates(): Record<MlModelFeature, FeatureState> {
  const t = defaultTimeFeatures();
  const out: Partial<Record<MlModelFeature, FeatureState>> = {};
  for (const f of ML_MODEL_FEATURES) {
    const meta = FEATURE_META[f];
    let value: number = (meta.min + meta.max) / 2;
    if (f === "hour") value = t.hour;
    else if (f === "month") value = t.month;
    else if (f === "day_of_year") value = t.day_of_year;
    else if (f === "zone_id_Zone 1") value = 1;
    else if (f === "zone_id_Zone 2") value = 0;
    else if (f === "zone_id_Zone 4") value = 0;
    else if (f === "weather_humidity") value = 60;
    else if (f === "weather_temp") value = 29;
    else if (f === "soil_temperature_0-7cm") value = 27;
    else if (f === "soil_temperature_7-18cm") value = 26;
    else if (f === "weather_pressure") value = 1012;
    else if (f === "weather_wind_speed") value = 2;
    else if (f === "weather_rain") value = 0;
    else if (f === "weather_radiation") value = 400;
    else if (f === "ec") value = 200;
    else if (f === "ph") value = 6.5;
    else if (f === "water_vol_past_4h") value = 0;
    value = clampFeature(f, value);
    const isTimeOrZone = meta.autoDefault || f.startsWith("zone_id_");
    out[f] = {
      value,
      provided: isTimeOrZone,
      source: isTimeOrZone ? "Default (current time/zone encoding) — auto-derived; adjustable" : "Not provided (model pipeline may impute)",
      auto: isTimeOrZone,
    };
  }
  return out as Record<MlModelFeature, FeatureState>;
}

function applyPrefill(
  base: Record<MlModelFeature, FeatureState>,
  prefill?: Record<string, PrefillEntry> | null,
): Record<MlModelFeature, FeatureState> {
  const next = { ...base } as Record<MlModelFeature, FeatureState>;
  for (const f of ML_MODEL_FEATURES) next[f] = { ...base[f] };
  if (!prefill) return next;
  for (const f of ML_MODEL_FEATURES) {
    const p = prefill[f];
    if (!p) continue;
    if (p.value != null && Number.isFinite(p.value)) {
      next[f] = { value: clampFeature(f, Number(p.value)), provided: true, source: p.source || "Available data", auto: !!p.auto };
    } else {
      next[f] = { ...next[f], provided: next[f].auto, source: p.source || "Not available (model pipeline may impute if not provided)" };
    }
  }
  return next;
}

export default function IrrigationPredictionPage() {
  return (
    <SessionGuard>
      <Page />
    </SessionGuard>
  );
}

function Page() {
  const [records, setRecords] = useState<FarmRecord[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<number | "">("");
  const [recordContext, setRecordContext] = useState<RecordContext | null>(null);
  const [ctxLoading, setCtxLoading] = useState(false);
  const [features, setFeatures] = useState<Record<MlModelFeature, FeatureState>>(() => defaultFeatureStates());
  const [soilMoisture, setSoilMoisture] = useState<number>(40);
  const [soilMoistureProvided, setSoilMoistureProvided] = useState(false);
  const [soilMoistureSource, setSoilMoistureSource] = useState("Not available (context only; not a direct model feature)");
  const [scenario, setScenario] = useState<string | null>(null);
  const [predicting, setPredicting] = useState(false);
  const [result, setResult] = useState<MlResult | null>(null);
  const [predictError, setPredictError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [series, setSeries] = useState<{ moisture: Array<{ t: string; v: number }>; temp: Array<{ t: string; v: number }>; source: "actual" | "demo" | "none" }>({ moisture: [], temp: [], source: "none" });
  const resultRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch("/api/crop-history", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        const recs: FarmRecord[] = j?.ok && Array.isArray(j.crops) ? j.crops : [];
        setRecords(recs);
        if (recs.length === 1) setSelectedRecordId(recs[0].id);
      })
      .catch(() => {});
  }, []);

  const selectedRecord = useMemo(() => records.find((r) => r.id === selectedRecordId) || null, [records, selectedRecordId]);

  const loadContext = useCallback(async () => {
    if (selectedRecordId === "") {
      setRecordContext(null);
      const base = defaultFeatureStates();
      setFeatures(base);
      setSoilMoisture(40);
      setSoilMoistureProvided(false);
      setSoilMoistureSource("Not available (select a farm record to load sensor/weather data)");
      return;
    }
    setCtxLoading(true);
    try {
      const res = await fetch(`/api/ml/predict?farmRecordId=${selectedRecordId}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      const ctx: RecordContext | null = Array.isArray(j?.farms) ? (j.farms.find((f: RecordContext) => f.farmRecordId === selectedRecordId) || j.farms[0] || null) : null;
      setRecordContext(ctx);
      const base = applyPrefill(defaultFeatureStates(), ctx?.featurePrefill || null);
      setFeatures(base);
      const sm = ctx?.soilMoisture;
      if (sm && sm.value != null && Number.isFinite(sm.value)) {
        setSoilMoisture(Number(sm.value));
        setSoilMoistureProvided(true);
        setSoilMoistureSource(sm.source || "sensor_readings.moisture (latest valid)");
      } else {
        setSoilMoisture(40);
        setSoilMoistureProvided(false);
        setSoilMoistureSource(sm?.source || "Not available (not recorded for this farm record)");
      }
      setScenario(null);
    } catch {
      setRecordContext(null);
    } finally {
      setCtxLoading(false);
    }
  }, [selectedRecordId]);

  useEffect(() => { const t = setTimeout(() => { void loadContext(); }, 0); return () => clearTimeout(t); }, [loadContext]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const q = selectedRecordId !== "" ? `?farmRecordId=${selectedRecordId}&limit=50` : `?limit=50`;
      const res = await fetch(`/api/ml/predictions${q}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok && j?.error && !j?.ok) throw new Error(j.error);
      setHistory(Array.isArray(j?.predictions) ? j.predictions : []);
      if (j?.needsMigration) setHistoryError(j.error || "Run migrations to enable prediction history storage.");
    } catch (e) {
      setHistory([]);
      setHistoryError(e instanceof Error ? e.message : "Failed to load prediction history.");
    } finally {
      setHistoryLoading(false);
    }
  }, [selectedRecordId]);

  useEffect(() => { const t = setTimeout(() => { void loadHistory(); }, 0); return () => clearTimeout(t); }, [loadHistory]);

  const loadSeries = useCallback(async () => {
    try {
      const q = selectedRecordId !== "" ? `&farmRecordId=${selectedRecordId}` : "";
      const res = await fetch(`/api/sensors/readings?limit=60${q}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      const readings = (j?.ok && Array.isArray(j.readings) ? j.readings : []) as Array<{ moisture?: number | null; air_temperature?: number | null; temperature?: number | null; soil_temperature?: number | null; recorded_at: string }>;
      const chrono = [...readings].reverse();
      const moisture = chrono.map((r) => (r.moisture != null ? { t: r.recorded_at, v: Number(r.moisture) } : null)).filter(Boolean) as Array<{t:string;v:number}>;
      const temp = chrono.map((r) => {
        const v = r.air_temperature ?? r.temperature ?? r.soil_temperature;
        return v != null ? { t: r.recorded_at, v: Number(v) } : null;
      }).filter(Boolean) as Array<{t:string;v:number}>;
      if (moisture.length || temp.length) {
        setSeries({ moisture, temp, source: "actual" });
      } else {
        const now = Date.now();
        const demoM = [38, 34, 31, 29, 33, 36, 40].map((v, i) => ({ t: new Date(now - (6 - i) * 3600_000).toISOString(), v }));
        const demoT = [29, 30, 31, 33, 32, 30, 28].map((v, i) => ({ t: new Date(now - (6 - i) * 3600_000).toISOString(), v }));
        setSeries({ moisture: demoM, temp: demoT, source: "demo" });
      }
    } catch {
      setSeries({ moisture: [], temp: [], source: "none" });
    }
  }, [selectedRecordId]);

  useEffect(() => { const t = setTimeout(() => { void loadSeries(); }, 0); return () => clearTimeout(t); }, [loadSeries]);

  const setFeatureValue = (key: MlModelFeature, raw: number) => {
    const value = clampFeature(key, raw);
    setFeatures((prev) => ({ ...prev, [key]: { ...prev[key], value, provided: true, source: "Manual (set by user)", auto: false } }));
  };

  const setFeatureProvided = (key: MlModelFeature, provided: boolean) => {
    setFeatures((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        provided,
        source: provided ? (prev[key].auto ? prev[key].source : "Included (manual/current value)") : "Not provided (model pipeline may impute)",
      },
    }));
  };

  const applyScenario = (s: typeof SCENARIOS[number]) => {
    setScenario(s.id);
    const applied = s.apply();
    if (applied.soilMoisture != null && Number.isFinite(applied.soilMoisture)) {
      setSoilMoisture(Number(applied.soilMoisture));
      setSoilMoistureProvided(true);
      setSoilMoistureSource(`Scenario: ${s.name}`);
    }
    if (Object.keys(applied.features).length) {
      setFeatures((prev) => {
        const next = { ...prev };
        for (const [k, v] of Object.entries(applied.features) as Array<[MlModelFeature, { value?: number; provided?: boolean }]>) {
          if (!FEATURE_META[k]) continue;
          const cur = next[k];
          const value = v.value != null ? clampFeature(k, Number(v.value)) : cur.value;
          next[k] = { ...cur, value, provided: v.provided ?? true, source: v.provided === false ? cur.source : `Scenario: ${s.name}`, auto: false };
        }
        return next;
      });
    }
    setPredictError(null);
  };

  const runPrediction = async () => {
    setPredicting(true);
    setPredictError(null);
    try {
      const payloadFeatures: Record<string, number | null> = {};
      for (const f of ML_MODEL_FEATURES) {
        const st = features[f];
        payloadFeatures[f] = st.provided ? st.value : null;
      }
      const body = {
        features: payloadFeatures,
        farmRecordId: selectedRecordId === "" ? undefined : selectedRecordId,
        cropType: selectedRecord?.crop_name || recordContext?.cropName || undefined,
        soilMoisture: soilMoistureProvided ? soilMoisture : undefined,
        source: scenario ? "scenario" : "manual",
        scenarioName: scenario ? (SCENARIOS.find((s) => s.id === scenario)?.name || scenario) : null,
        saveHistory: true,
      };
      const res = await fetch("/api/ml/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.ok === false) {
        setResult(null);
        setPredictError(j?.error || "Prediction failed.");
      } else {
        setResult(j as MlResult);
        setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
        void loadHistory();
      }
    } catch {
      setResult(null);
      setPredictError("Could not reach prediction API.");
    } finally {
      setPredicting(false);
    }
  };

  const featuresPayloadForContext = useMemo(() => {
    const o: Record<string, number | null> = {};
    for (const f of ML_MODEL_FEATURES) o[f] = features[f].provided ? features[f].value : null;
    return o;
  }, [features]);

  return (
    <AppShell title="ML Irrigation Predictor">
      <div className="space-y-6">
        <FarmOverviewSection
          records={records}
          selectedRecordId={selectedRecordId}
          onSelect={setSelectedRecordId}
          record={selectedRecord}
          context={recordContext}
          loading={ctxLoading}
          onReload={loadContext}
        />

        <PredictorSection
          features={features}
          soilMoisture={soilMoisture}
          soilMoistureProvided={soilMoistureProvided}
          soilMoistureSource={soilMoistureSource}
          scenario={scenario}
          predicting={predicting}
          predictError={predictError}
          onFeatureValue={setFeatureValue}
          onFeatureProvided={setFeatureProvided}
          onSoilMoistureChange={(v) => { setSoilMoisture(v); setSoilMoistureProvided(true); setSoilMoistureSource("Manual (set by user)"); }}
          onSoilMoistureProvided={(p) => { setSoilMoistureProvided(p); if (!p) setSoilMoistureSource("Not provided (context unavailable)"); }}
          onApplyScenario={applyScenario}
          onRun={runPrediction}
        />

        <div ref={resultRef}>
          <ResultSection result={result} features={features} soilMoisture={soilMoistureProvided ? soilMoisture : null} scenarioName={scenario ? SCENARIOS.find(s=>s.id===scenario)?.name || null : null} />
        </div>

        <BhoomiAiSection
          result={result}
          features={featuresPayloadForContext}
          soilMoisture={soilMoistureProvided ? soilMoisture : null}
          cropType={selectedRecord?.crop_name || recordContext?.cropName || null}
          farmName={selectedRecord?.farm_name || recordContext?.farmName || null}
          farmRecordId={selectedRecordId === "" ? null : selectedRecordId}
        />

        <HistorySection
          items={history}
          loading={historyLoading}
          error={historyError}
          onReload={loadHistory}
          moistureSeries={series.moisture}
          tempSeries={series.temp}
          seriesSource={series.source}
        />
      </div>
    </AppShell>
  );
}

function FarmOverviewSection({
  records, selectedRecordId, onSelect, record, context, loading, onReload,
}: {
  records: FarmRecord[];
  selectedRecordId: number | "";
  onSelect: (v: number | "") => void;
  record: FarmRecord | null;
  context: RecordContext | null;
  loading: boolean;
  onReload: () => void;
}) {
  return (
    <section className="card overflow-hidden">
      <div className="border-b border-[var(--forest)]/10 bg-gradient-to-r from-green-50 via-white to-emerald-50 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-[var(--forest)]/10 px-3 py-1 text-xs font-bold text-[var(--forest)]">
              <Sprout className="h-4 w-4" /> Farm Overview
            </div>
            <h2 className="mt-2 text-xl font-black text-[var(--forest)] sm:text-2xl">AI/ML Irrigation Prediction Dashboard</h2>
            <p className="mt-1 max-w-3xl text-sm text-[var(--ink)]/75">
              Adjust field conditions with sliders, run the <b>actual trained ML model</b> via the backend, and view real predictions with confidence/probabilities. Model is <b>provisional</b> (label rule: {PROVISIONAL_LABEL_RULE}) and <b>not scientifically validated</b> — decision support only.
            </p>
          </div>
          <button type="button" className="btn-outline text-sm" onClick={onReload} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> {loading ? "Loading..." : "Reload farm data"}
          </button>
        </div>
      </div>
      <div className="grid gap-4 p-5 sm:p-6 lg:grid-cols-3">
        <div className="lg:col-span-1">
          <label className="label">Farm / Crop record</label>
          <select className="field" value={selectedRecordId} onChange={(e) => onSelect(e.target.value ? Number(e.target.value) : "")}>
            <option value="">Select farm record...</option>
            {records.map((r) => (
              <option key={r.id} value={r.id}>{r.farm_name || "Farm"}{r.location ? ` — ${r.location}` : ""}{r.crop_name ? ` (${r.crop_name})` : ""}</option>
            ))}
          </select>
          <p className="mt-2 text-xs text-[var(--ink)]/65">
            Selecting a record loads its latest available sensor/weather values as slider defaults (with sources). You can adjust any value before running prediction.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:col-span-2">
          <InfoTile label="Farm" value={record?.farm_name || context?.farmName || "—"} />
          <InfoTile label="Crop type" value={record?.crop_name || context?.cropName || "—"} />
          <InfoTile label="Location" value={record?.location || context?.location || "—"} />
          <InfoTile label="Soil / Growth stage" value={[record?.soil_type || context?.soilType, record?.growth_stage || context?.growthStage].filter(Boolean).join(" · ") || "—"} />
        </div>
        {selectedRecordId === "" && records.length > 1 && (
          <p className="lg:col-span-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
            Select a farm record to auto-load available sensor/weather inputs. You can still set sliders manually and run predictions.
          </p>
        )}
        {context?.status === "error" && (
          <p className="lg:col-span-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">{context.error || "Could not load farm context."}</p>
        )}
      </div>
    </section>
  );
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-[var(--cream)] p-3">
      <div className="text-xs font-semibold text-[var(--forest)]/80">{label}</div>
      <div className="mt-1 font-bold text-[var(--ink)] break-words">{value}</div>
    </div>
  );
}

function PredictorSection({
  features, soilMoisture, soilMoistureProvided, soilMoistureSource, scenario, predicting, predictError,
  onFeatureValue, onFeatureProvided, onSoilMoistureChange, onSoilMoistureProvided, onApplyScenario, onRun,
}: {
  features: Record<MlModelFeature, FeatureState>;
  soilMoisture: number;
  soilMoistureProvided: boolean;
  soilMoistureSource: string;
  scenario: string | null;
  predicting: boolean;
  predictError: string | null;
  onFeatureValue: (k: MlModelFeature, v: number) => void;
  onFeatureProvided: (k: MlModelFeature, provided: boolean) => void;
  onSoilMoistureChange: (v: number) => void;
  onSoilMoistureProvided: (p: boolean) => void;
  onApplyScenario: (s: typeof SCENARIOS[number]) => void;
  onRun: () => void;
}) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">
            <BrainCircuit className="h-4 w-4" /> ML Irrigation Predictor
          </div>
          <h3 className="mt-2 text-xl font-black text-[var(--forest)]">Field Condition Sliders (all 17 model features)</h3>
          <p className="mt-1 text-sm text-[var(--ink)]/75">
            Drag sliders to set values. Values update immediately and are sent to the <b>actual trained ML model</b> when you run prediction. Features marked unavailable/not provided can be left unprovided (model pipeline may impute) — no silent zero replacement.
          </p>
        </div>
      </div>

      {/* Soil moisture context slider (highlighted) */}
      <div className="mt-5 rounded-2xl border-2 border-emerald-200 bg-gradient-to-r from-emerald-50 to-green-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-black text-[var(--forest)]"><Droplets className="h-4 w-4" /> Soil moisture (%) <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-800">Key context parameter</span></div>
            <p className="mt-0.5 text-xs text-[var(--ink)]/70">Displayed and sent as context (and to Bhoomi AI/history). Not a direct named input of the current 17-feature model, but highly relevant to field condition and the model’s provisional label context.</p>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]/80">
            <input type="checkbox" checked={soilMoistureProvided} onChange={(e) => onSoilMoistureProvided(e.target.checked)} />
            Include value
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-4">
          <div className="text-3xl font-black text-[var(--forest)]">{soilMoistureProvided ? `${Math.round(soilMoisture)}%` : "—"}</div>
          <div className="flex-1 min-w-[220px]">
            <input type="range" min={0} max={100} step={1} value={soilMoisture} onChange={(e) => onSoilMoistureChange(Number(e.target.value))} className="w-full accent-emerald-600" aria-label="Soil moisture percent" />
            <div className="mt-1 flex justify-between text-[11px] text-[var(--ink)]/60"><span>0%</span><span>50%</span><span>100%</span></div>
          </div>
        </div>
        <div className="mt-2 text-xs text-[var(--ink)]/70"><b>Source:</b> {soilMoistureSource}</div>
      </div>

      <div className="mt-6 grid gap-5">
        {GROUP_ORDER.map((group) => (
          <div key={group} className="rounded-2xl border border-[var(--forest)]/10 bg-white p-4">
            <h4 className="text-base font-black text-[var(--forest)]">{GROUP_LABELS[group]}</h4>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {ML_MODEL_FEATURES.filter((f) => FEATURE_META[f].group === group).map((key) => {
                const meta = FEATURE_META[key];
                const st = features[key];
                return (
                  <div key={key} className="rounded-xl bg-[var(--cream)]/70 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-[var(--ink)]">{meta.label}</div>
                        <div className="text-[11px] text-[var(--ink)]/60">Model feature: <code className="font-mono">{meta.key}</code></div>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-black text-[var(--forest)]">
                          {st.provided ? `${formatFeatureValue(key, st.value)}${meta.unit ? ` ${meta.unit}` : ""}` : "—"}
                        </div>
                        <label className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink)]/70">
                          <input type="checkbox" checked={st.provided} onChange={(e) => onFeatureProvided(key, e.target.checked)} />
                          Send to model
                        </label>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={meta.min}
                      max={meta.max}
                      step={meta.step}
                      value={st.value}
                      onChange={(e) => onFeatureValue(key, Number(e.target.value))}
                      className="mt-2 w-full accent-[var(--leaf)]"
                      aria-label={meta.label}
                    />
                    <div className="mt-1 flex justify-between text-[11px] text-[var(--ink)]/55">
                      <span>{meta.min}{meta.unit ? ` ${meta.unit}` : ""}</span>
                      <span>{meta.max}{meta.unit ? ` ${meta.unit}` : ""}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--ink)]/70"><b>Source:</b> {st.source}</div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 rounded-2xl border border-[var(--forest)]/10 bg-gradient-to-r from-white to-green-50 p-4">
        <h4 className="text-base font-black text-[var(--forest)]">Try Different Field Conditions</h4>
        <p className="mt-1 text-sm text-[var(--ink)]/70">Select a scenario to update slider values automatically. No prediction runs until you click <b>RUN ML PREDICTION</b>. All scenarios use the same real trained ML prediction API.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {SCENARIOS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onApplyScenario(s)}
              className={`rounded-xl border p-3 text-left transition ${scenario === s.id ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200" : "border-[var(--forest)]/15 bg-white hover:border-emerald-300 hover:bg-emerald-50/50"}`}
            >
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--forest)]">{s.icon}{s.name}</div>
              <div className="mt-1 text-xs text-[var(--ink)]/70">{s.desc}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={onRun}
          disabled={predicting}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--forest)] px-6 py-3 text-base font-black text-white shadow hover:brightness-110 disabled:opacity-60"
        >
          {predicting ? <Loader2 className="h-5 w-5 animate-spin" /> : <BrainCircuit className="h-5 w-5" />}
          {predicting ? "Running ML prediction..." : "RUN ML PREDICTION"}
        </button>
        <div className="text-xs text-[var(--ink)]/70">
          Sends all 17 model features (exact names/order handled by backend) to the existing prediction API and executes the actual trained model. No hardcoded/fake predictions.
        </div>
      </div>
      {predictError && (
        <p className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">{predictError}</p>
      )}
    </section>
  );
}

function probEntries(probs: Record<string, number> | null | undefined) {
  if (!probs) return [] as Array<{ key: string; label: string; value: number; needed: boolean }>;
  const entries = Object.entries(probs).map(([k, v]) => {
    const num = Number(k);
    const needed = num === 1 || String(k).toLowerCase().includes("1");
    return { key: k, label: needed ? "Irrigation needed" : "Irrigation not needed", value: Number(v) || 0, needed };
  });
  // prefer order: needed, not needed
  return entries.sort((a, b) => (a.needed === b.needed ? 0 : a.needed ? -1 : 1));
}

function ResultSection({
  result, features, soilMoisture, scenarioName,
}: {
  result: MlResult | null;
  features: Record<MlModelFeature, FeatureState>;
  soilMoisture: number | null;
  scenarioName: string | null;
}) {
  if (!result) return null;
  const pred = result.prediction || null;
  const needed = pred?.irrigation_needed === true;
  const confidencePct = result.confidence != null ? result.confidence * 100 : null;
  const probs = probEntries(pred?.probabilities || null);
  const inputsUsed = ML_MODEL_FEATURES.map((f) => ({
    key: f,
    label: FEATURE_META[f].label,
    unit: FEATURE_META[f].unit,
    value: (result.featuresUsed?.[f] ?? result.features_sent?.[f] ?? (features[f].provided ? features[f].value : null)) as number | null,
    provided: (result.featuresUsed?.[f] ?? result.features_sent?.[f] ?? (features[f].provided ? features[f].value : null)) != null,
    source: features[f].source,
  }));

  return (
    <section className={`card overflow-hidden border-2 ${needed ? "border-green-300" : "border-sky-200"}`}>
      <div className={`${needed ? "bg-gradient-to-r from-green-700 via-emerald-600 to-green-600" : "bg-gradient-to-r from-sky-700 via-cyan-600 to-emerald-600"} p-5 text-white sm:p-6`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
              {needed ? <Droplets className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />} Prediction Result (actual trained model)
            </div>
            <h3 className="mt-2 text-2xl font-black sm:text-3xl">
              {pred?.label || (needed ? "IRRIGATION NEEDED" : "IRRIGATION NOT NEEDED")}
            </h3>
            <p className="mt-1 text-sm text-white/90">
              Confidence: <b>{confidencePct == null ? "Not available" : `${confidencePct.toFixed(2)}%`}</b>
              {scenarioName ? <span> · Scenario: {scenarioName}</span> : null}
            </p>
          </div>
          <div className={`rounded-xl px-4 py-3 text-sm font-bold ${needed ? "bg-white/20" : "bg-white/20"}`}>
            <div className="text-white/80 text-xs">Predicted at</div>
            <div>{result.predictedAt ? new Date(result.predictedAt).toLocaleString() : new Date().toLocaleString()}</div>
            {result.saved ? <div className="mt-1 text-xs text-white/90">Saved to prediction history</div> : <div className="mt-1 text-xs text-white/80">Not saved</div>}
          </div>
        </div>
      </div>

      <div className="grid gap-4 p-5 sm:p-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--forest)]/10 bg-white p-4">
            <h4 className="text-sm font-black text-[var(--forest)]">Prediction probabilities</h4>
            {probs.length ? (
              <div className="mt-3 space-y-3">
                {probs.map((p) => (
                  <div key={p.key}>
                    <div className="flex items-center justify-between text-sm font-semibold">
                      <span>{p.label}</span>
                      <span>{(p.value * 100).toFixed(2)}%</span>
                    </div>
                    <div className="mt-1 h-3 overflow-hidden rounded-full bg-gray-200">
                      <div className={`h-full rounded-full ${p.needed ? "bg-green-600" : "bg-sky-500"}`} style={{ width: `${Math.max(0, Math.min(100, p.value * 100))}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-[var(--ink)]/70">Probability breakdown not available from the model/service.</p>
            )}
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <div className="flex items-start gap-2 font-bold"><AlertTriangle className="mt-0.5 h-4 w-4" /> Provisional model notice (not scientifically validated)</div>
            <p className="mt-1">{result.note || PROVISIONAL_MODEL_NOTE}</p>
            <p className="mt-1 text-xs">Label rule (provisional): <code>{pred?.label_rule || PROVISIONAL_LABEL_RULE}</code>. Use as decision support only; verify with field conditions and crop needs.</p>
            {result.missingFeatures && result.missingFeatures.length > 0 && (
              <p className="mt-2 text-xs"><b>Missing features (may be imputed by pipeline):</b> {result.missingFeatures.join(", ")}</p>
            )}
          </div>

          <div className="rounded-xl bg-[var(--cream)] p-4 text-sm">
            <h4 className="font-black text-[var(--forest)]">Context used</h4>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div><span className="font-semibold">Soil moisture (context):</span> {soilMoisture == null ? "Not provided" : `${soilMoisture}%`}</div>
              <div><span className="font-semibold">Model inputs sent:</span> {ML_MODEL_FEATURES.filter(f => (result.featuresUsed?.[f] ?? result.features_sent?.[f] ?? (features[f].provided ? features[f].value : null)) != null).length} / 17 provided</div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--forest)]/10 bg-white p-4">
          <h4 className="text-sm font-black text-[var(--forest)]">Input conditions used (all 17 model features)</h4>
          <div className="mt-2 max-h-[420px] overflow-auto">
            <table className="min-w-full text-xs sm:text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b text-left text-[var(--forest)]">
                  <th className="py-2 pr-2">Feature</th>
                  <th className="py-2 pr-2">Value sent</th>
                  <th className="py-2 pr-2">Source</th>
                </tr>
              </thead>
              <tbody>
                {inputsUsed.map((i) => (
                  <tr key={i.key} className="border-b align-top">
                    <td className="py-2 pr-2"><div className="font-semibold">{i.label}</div><div className="text-[11px] text-[var(--ink)]/60 font-mono">{i.key}{i.unit ? ` (${i.unit})` : ""}</div></td>
                    <td className="py-2 pr-2 font-semibold">{i.value == null ? <span className="text-amber-700">null (impute)</span> : `${formatFeatureValue(i.key as MlModelFeature, i.value)}${i.unit ? ` ${i.unit}` : ""}`}</td>
                    <td className="py-2 pr-2 text-[var(--ink)]/75">{i.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

function BhoomiAiSection({
  result, features, soilMoisture, cropType, farmName, farmRecordId,
}: {
  result: MlResult | null;
  features: Record<string, number | null>;
  soilMoisture: number | null;
  cropType: string | null;
  farmName: string | null;
  farmRecordId: number | null;
}) {
  const [language, setLanguage] = useState<"en" | "hi" | "ml">("en");
  const [messages, setMessages] = useState<ChatMsg[]>([
    { id: "welcome", role: "assistant", content: "I’m Bhoomi AI. Ask about your field or the ML prediction. I can explain the actual model result using the provided field data. (Responses depend on server LLM configuration.)" },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages, busy]);

  const context = useMemo(() => ({
    cropType,
    farmName,
    farmRecordId,
    soilMoisture,
    features,
    mlResult: result,
    prediction: result?.prediction,
    confidence: result?.confidence,
    probabilities: result?.prediction?.probabilities,
  }), [cropType, farmName, farmRecordId, soilMoisture, features, result]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setChatError(null);
    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: "user", content: q };
    const pendingId = `a-${Date.now()}-p`;
    setMessages((m) => [...m, userMsg, { id: pendingId, role: "assistant", content: "Thinking...", pending: true }]);
    setInput("");
    setBusy(true);
    try {
      const history = [...messages, userMsg].filter((m) => !m.pending).slice(-10).map((m) => ({ role: m.role, content: m.content }));
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, messages: history, language, context }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.ok === false) {
        const err = j?.error || "Bhoomi AI could not respond.";
        setMessages((m) => m.map((x) => x.id === pendingId ? { ...x, content: err, pending: false, error: true } : x));
        setChatError(j?.code === "llm_not_configured" ? err : null);
      } else {
        setMessages((m) => m.map((x) => x.id === pendingId ? { id: `a-${Date.now()}`, role: "assistant", content: String(j.answer || ""), pending: false } : x));
      }
    } catch {
      setMessages((m) => m.map((x) => x.id === pendingId ? { ...x, content: "Network/server error while contacting Bhoomi AI.", pending: false, error: true } : x));
    } finally {
      setBusy(false);
    }
  };

  const suggested = [
    "Why is irrigation needed?",
    "Why is irrigation not needed?",
    "Explain my prediction.",
    "What does prediction confidence mean?",
    "How does rainfall affect my farm?",
    "How can I save water?",
    "Explain my farm condition.",
  ];

  const explain = () => {
    const q = result?.prediction
      ? `Explain my current ML irrigation prediction: ${result.prediction.label || (result.prediction.irrigation_needed ? "Irrigation needed" : "Irrigation not needed")} with confidence ${result.confidence != null ? (result.confidence * 100).toFixed(2) + '%' : 'N/A'}. Use the provided soil moisture, weather, and other parameters.`
      : "Explain my current field conditions based on the provided parameters. No ML prediction result is available yet.";
    void send(q);
  };

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-sky-100 px-3 py-1 text-xs font-bold text-sky-900">
            <Bot className="h-4 w-4" /> Bhoomi AI Explanation
          </div>
          <h3 className="mt-2 text-xl font-black text-[var(--forest)]">Bhoomi AI (LLM assistant)</h3>
          <p className="mt-1 text-sm text-[var(--ink)]/75">
            Asks and explanations are sent to the backend LLM integration with your question and actual field/ML context. The assistant explains the <b>actual</b> ML prediction; it must not invent or change the model result.
          </p>
        </div>
        <button
          type="button"
          onClick={explain}
          className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-60"
          disabled={busy}
        >
          <MessageCircle className="h-4 w-4" /> EXPLAIN WITH BHOOMI AI
        </button>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-[var(--forest)]/10 bg-[var(--cream)]/60 p-4 lg:col-span-1">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--forest)]"><Languages className="h-4 w-4" /> Language</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {([{ id: "en", label: "English" }, { id: "ml", label: "Malayalam" }, { id: "hi", label: "Hindi" }] as const).map((l) => (
              <button key={l.id} type="button" onClick={() => setLanguage(l.id)} className={`rounded-lg px-3 py-2 text-sm font-semibold border ${language === l.id ? "bg-sky-700 text-white border-sky-700" : "bg-white border-[var(--forest)]/20 text-[var(--forest)]"}`}>{l.label}</button>
            ))}
          </div>
          <div className="mt-4 text-sm font-bold text-[var(--forest)]">Suggested questions</div>
          <div className="mt-2 flex flex-col gap-2">
            {suggested.map((q) => (
              <button key={q} type="button" onClick={() => void send(q)} disabled={busy} className="rounded-lg border border-sky-200 bg-white px-3 py-2 text-left text-sm hover:bg-sky-50 disabled:opacity-60">{q}</button>
            ))}
          </div>
          <div className="mt-4 rounded-lg bg-white p-3 text-xs text-[var(--ink)]/75">
            <b>Context sent:</b> crop/farm, soil moisture, model feature values, and {result ? "the actual ML prediction + confidence/probabilities" : "no ML prediction yet (run prediction to include it)"}. API keys are used on the server only.
          </div>
          {chatError && <p className="mt-3 rounded-lg bg-amber-100 p-2 text-xs font-semibold text-amber-900">{chatError}</p>}
        </div>

        <div className="flex min-h-[420px] flex-col rounded-xl border border-[var(--forest)]/10 bg-white lg:col-span-2">
          <div className="flex-1 space-y-3 overflow-auto p-4">
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm shadow-sm ${m.role === "user" ? "bg-[var(--forest)] text-white" : m.error ? "bg-red-50 text-red-800 border border-red-200" : "bg-[var(--cream)] text-[var(--ink)] border border-[var(--forest)]/10"}`}>
                  <div className="mb-1 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide opacity-70">
                    {m.role === "user" ? <><User className="h-3 w-3" /> You</> : <><Bot className="h-3 w-3" /> Bhoomi AI</>}
                    {m.pending ? <Loader2 className="ml-1 h-3 w-3 animate-spin" /> : null}
                  </div>
                  <div className="whitespace-pre-wrap">{m.content}</div>
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <form
            className="border-t border-[var(--forest)]/10 p-3"
            onSubmit={(e) => { e.preventDefault(); void send(input); }}
          >
            <div className="flex items-end gap-2">
              <textarea
                className="field min-h-[46px] resize-y"
                rows={2}
                placeholder="Ask about your field or prediction (e.g. Why does my farm need irrigation?)"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }}
              />
              <button type="submit" disabled={busy || !input.trim()} className="inline-flex h-[46px] items-center justify-center gap-2 rounded-xl bg-sky-700 px-4 font-bold text-white disabled:opacity-50">
                <Send className="h-4 w-4" /> Send
              </button>
            </div>
            <p className="mt-2 text-[11px] text-[var(--ink)]/60">LLM responses depend on configured provider (server-side). If not configured, the server returns a clear error; keys are never exposed to the browser.</p>
          </form>
        </div>
      </div>
    </section>
  );
}

function pct(v: number | null | undefined) {
  return v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(1)}%`;
}

function getSoilMoistureFromInputs(input: Record<string, unknown> | null | undefined): number | null {
  if (!input) return null;
  const v = input.soil_moisture_context ?? input.soil_moisture ?? input["Soil Moisture"];
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function HistorySection({
  items, loading, error, onReload, moistureSeries, tempSeries, seriesSource,
}: {
  items: HistoryItem[];
  loading: boolean;
  error: string | null;
  onReload: () => void;
  moistureSeries: Array<{ t: string; v: number }>;
  tempSeries: Array<{ t: string; v: number }>;
  seriesSource: "actual" | "demo" | "none";
}) {
  const actualHistory = items;
  const predSeries = useMemo(() => {
    // chronological for chart
    return [...actualHistory].reverse().map((h) => ({
      t: h.createdAt,
      needed: h.prediction.irrigation_needed === true ? 1 : h.prediction.irrigation_needed === false ? 0 : null,
      confidence: h.confidence,
      label: h.prediction.label || "",
    }));
  }, [actualHistory]);

  // comparison of different field conditions: use actual history if available, else labeled demo
  const comparison = useMemo(() => {
    if (actualHistory.length >= 2) {
      return {
        label: "Actual stored predictions (recent)",
        demo: false,
        rows: actualHistory.slice(0, 6).map((h) => {
          const inp = h.inputFeatures || {};
          return {
            when: new Date(h.createdAt).toLocaleString(),
            moisture: getSoilMoistureFromInputs(inp),
            temp: inp.weather_temp ?? inp["weather_temp"] ?? null,
            rain: inp.weather_rain ?? inp["weather_rain"] ?? null,
            result: h.prediction.label || "—",
            confidence: h.confidence,
            needed: h.prediction.irrigation_needed,
          };
        }),
      };
    }
    return {
      label: "Demonstration comparison (no stored prediction history yet)",
      demo: true,
      rows: [
        { when: "Demo A", moisture: 15, temp: 34, rain: 0, result: "Example: varies by model", confidence: null, needed: null },
        { when: "Demo B", moisture: 45, temp: 29, rain: 0, result: "Example: varies by model", confidence: null, needed: null },
        { when: "Demo C", moisture: 75, temp: 26, rain: 12, result: "Example: varies by model", confidence: null, needed: null },
      ],
    };
  }, [actualHistory]);

  return (
    <section className="space-y-6">
      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
              <History className="h-4 w-4" /> Prediction History
            </div>
            <h3 className="mt-2 text-xl font-black text-[var(--forest)]">Prediction history (actual stored results)</h3>
            <p className="mt-1 text-sm text-[var(--ink)]/75">Previous predictions saved by the app (from real ML model runs). Shows date/time, crop, soil moisture/context, key inputs, result, and confidence.</p>
          </div>
          <button type="button" onClick={onReload} className="btn-outline text-sm" disabled={loading}><RefreshCw className={`h-4 w-4 ${loading?"animate-spin":""}`} /> Refresh</button>
        </div>
        {error && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">{error}</p>}
        {loading ? (
          <p className="mt-4 rounded-xl bg-[var(--leaf-light)] p-4 text-sm font-semibold text-[var(--forest)]">Loading prediction history...</p>
        ) : actualHistory.length === 0 ? (
          <p className="mt-4 rounded-xl bg-[var(--leaf-light)] p-4 text-sm text-[var(--ink)]/80">No stored prediction history yet. Run <b>RUN ML PREDICTION</b> to generate and save actual model results for this account/farm record.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b text-left text-[var(--forest)]">
                  <th className="py-2 pr-3">Date & time</th>
                  <th className="py-2 pr-3">Crop</th>
                  <th className="py-2 pr-3">Soil moisture</th>
                  <th className="py-2 pr-3">Key conditions</th>
                  <th className="py-2 pr-3">Prediction</th>
                  <th className="py-2 pr-3">Confidence</th>
                </tr>
              </thead>
              <tbody>
                {actualHistory.map((h) => {
                  const inp = h.inputFeatures || {};
                  const sm = getSoilMoistureFromInputs(inp);
                  const keyConds = [
                    inp.weather_temp != null ? `Air ${inp.weather_temp}°C` : null,
                    inp.weather_humidity != null ? `Hum ${inp.weather_humidity}%` : null,
                    inp.weather_rain != null ? `Rain ${inp.weather_rain}mm` : null,
                    inp["soil_temperature_0-7cm"] != null ? `Soil ${inp["soil_temperature_0-7cm"]}°C` : null,
                  ].filter(Boolean).join(" · ") || "—";
                  const needed = h.prediction.irrigation_needed === true;
                  return (
                    <tr key={h.id} className="border-b align-top">
                      <td className="py-2 pr-3 whitespace-nowrap">{new Date(h.createdAt).toLocaleString()}</td>
                      <td className="py-2 pr-3">{h.cropType || "—"}</td>
                      <td className="py-2 pr-3">{sm == null ? "—" : `${sm}%`}</td>
                      <td className="py-2 pr-3 text-xs text-[var(--ink)]/80">{keyConds}{h.scenarioName ? <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-900">Scenario: {h.scenarioName}</span> : null}</td>
                      <td className="py-2 pr-3">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${needed ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800"}`}>{h.prediction.label || (needed ? "Irrigation needed" : "Irrigation not needed")}</span>
                      </td>
                      <td className="py-2 pr-3 font-semibold">{pct(h.confidence)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-[var(--ink)]/60">Showing {actualHistory.length} recent stored prediction(s). Provisional model (not scientifically validated).</p>
          </div>
        )}
      </div>

      <div className="card p-5 sm:p-6">
        <div className="inline-flex items-center gap-2 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-900">
          <LineChart className="h-4 w-4" /> Analytics and Graphs
        </div>
        <h3 className="mt-2 text-xl font-black text-[var(--forest)]">Trends and comparisons</h3>
        <p className="mt-1 text-sm text-[var(--ink)]/75">
          Uses actual stored sensor/prediction data when available. Any demonstration data is clearly labeled and is not presented as real measurements.
        </p>

        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-[var(--forest)]/10 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-black text-[var(--forest)]">Soil moisture variations</h4>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${seriesSource === "actual" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900"}`}>
                {seriesSource === "actual" ? "Actual stored sensor data" : "Demonstration data (labeled)"}
              </span>
            </div>
            {seriesSource !== "actual" && <p className="mt-1 text-xs text-amber-800">No stored moisture readings available for this selection — showing labeled demonstration values, not real sensor measurements.</p>}
            <div className="mt-3"><MiniLineChart points={moistureSeries} unit="%" color="#16a34a" empty="No data" /></div>
          </div>

          <div className="rounded-xl border border-[var(--forest)]/10 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-black text-[var(--forest)]">Temperature variations</h4>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${seriesSource === "actual" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900"}`}>
                {seriesSource === "actual" ? "Actual stored sensor data" : "Demonstration data (labeled)"}
              </span>
            </div>
            {seriesSource !== "actual" && <p className="mt-1 text-xs text-amber-800">No stored temperature readings available for this selection — showing labeled demonstration values, not real sensor measurements.</p>}
            <div className="mt-3"><MiniLineChart points={tempSeries} unit="°C" color="#dc2626" empty="No data" /></div>
          </div>

          <div className="rounded-xl border border-[var(--forest)]/10 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-black text-[var(--forest)]">Historical irrigation predictions</h4>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${predSeries.length ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900"}`}>
                {predSeries.length ? "Actual stored predictions" : "No stored predictions yet"}
              </span>
            </div>
            {predSeries.length ? (
              <div className="mt-3 space-y-2">
                <div className="flex items-end gap-1 h-32">
                  {predSeries.slice(-20).map((p, i) => {
                    const h = p.confidence != null ? Math.max(8, Math.round(p.confidence * 100)) : 20;
                    const color = p.needed === 1 ? "bg-red-400" : p.needed === 0 ? "bg-green-500" : "bg-gray-300";
                    return (
                      <div key={i} className="flex flex-1 flex-col items-center justify-end gap-1" title={`${new Date(p.t).toLocaleString()} — ${p.label} (${pct(p.confidence)})`}>
                        <div className={`w-full max-w-[18px] rounded-t ${color}`} style={{ height: `${h}%` }} />
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center gap-4 text-xs text-[var(--ink)]/70">
                  <span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded bg-red-400" /> Needed</span>
                  <span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded bg-green-500" /> Not needed</span>
                  <span>Bar height ~ confidence (actual model results)</span>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-sm text-[var(--ink)]/70">No stored prediction results yet. Run ML predictions to build actual history here.</p>
            )}
          </div>

          <div className="rounded-xl border border-[var(--forest)]/10 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-black text-[var(--forest)]">Comparison of field conditions</h4>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${!comparison.demo ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900"}`}>
                {comparison.demo ? "Demonstration data (labeled)" : "Actual stored predictions"}
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--ink)]/70">{comparison.label}. {comparison.demo ? "Examples are illustrative only, not real results or measurements." : "Recent actual model predictions and their input conditions."}</p>
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full text-xs sm:text-sm">
                <thead><tr className="border-b text-left text-[var(--forest)]"><th className="py-1.5 pr-2">Case / Time</th><th className="py-1.5 pr-2">Soil moisture</th><th className="py-1.5 pr-2">Air temp</th><th className="py-1.5 pr-2">Rain</th><th className="py-1.5 pr-2">Prediction</th></tr></thead>
                <tbody>
                  {comparison.rows.map((r, i) => (
                    <tr key={i} className="border-b">
                      <td className="py-1.5 pr-2 whitespace-nowrap">{r.when}</td>
                      <td className="py-1.5 pr-2">{r.moisture == null ? "—" : `${r.moisture}%`}</td>
                      <td className="py-1.5 pr-2">{r.temp == null ? "—" : `${r.temp}°C`}</td>
                      <td className="py-1.5 pr-2">{r.rain == null ? "—" : `${r.rain} mm`}</td>
                      <td className="py-1.5 pr-2 font-semibold">
                        {comparison.demo ? <span className="text-[var(--ink)]/70">{r.result}</span> : <span className={r.needed ? "text-red-700" : "text-green-700"}>{r.result}{r.confidence != null ? ` (${pct(r.confidence)})` : ""}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function MiniLineChart({ points, unit, color, empty }: { points: Array<{ t: string; v: number }>; unit: string; color: string; empty: string }) {
  if (!points.length) return <p className="text-sm text-[var(--ink)]/60">{empty}</p>;
  const w = 600, h = 160, padL = 36, padR = 10, padT = 10, padB = 24;
  const vals = points.map(p => p.v);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = maxV - minV || 1;
  const y = (v: number) => padT + (h - padT - padB) * (1 - (v - minV) / span);
  const x = (i: number) => padL + (w - padL - padR) * (i / Math.max(1, points.length - 1));
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(2)} ${y(p.v).toFixed(2)}`).join(" ");
  const area = `${d} L ${x(points.length - 1).toFixed(2)} ${(h - padB).toFixed(2)} L ${x(0).toFixed(2)} ${(h - padB).toFixed(2)} Z`;
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="trend chart">
        <line x1={padL} y1={h - padB} x2={w - padR} y2={h - padB} stroke="#cbd5e1" />
        <line x1={padL} y1={padT} x2={padL} y2={h - padB} stroke="#cbd5e1" />
        <text x={4} y={padT + 8} fontSize="10" fill="#475569">{maxV.toFixed(1)}{unit}</text>
        <text x={4} y={h - padB} fontSize="10" fill="#475569">{minV.toFixed(1)}{unit}</text>
        <path d={area} fill={color} opacity="0.12" />
        <path d={d} fill="none" stroke={color} strokeWidth="2.5" />
        {points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.v)} r={3} fill={color}><title>{new Date(p.t).toLocaleString()}: {p.v}{unit}</title></circle>)}
      </svg>
      <div className="mt-1 flex justify-between text-[11px] text-[var(--ink)]/60">
        <span>{new Date(points[0].t).toLocaleString()}</span>
        <span>{new Date(points[points.length - 1].t).toLocaleString()}</span>
      </div>
    </div>
  );
}
