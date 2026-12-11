"use client";

import {
  useCallback, useEffect, useState,
} from "react";
import {
  Sun, Cloud, Wind, Droplet, Leaf, BarChart3,
  CheckCircle2, Clock, Zap, Save, Bot, X, Loader2,
  Activity, Cpu, Droplets, Users, AlertTriangle,
  Clock as ClockIcon, TrendingUp, TrendingDown, RefreshCw, Filter,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { Lang } from "@/types";
import { irrigationUiDict, normalizeDisplayStatus } from "@/translations/irrigationUi";
import { SessionGuard } from "@/components/SessionGuard";
import { AppShell } from "@/components/layout/AppShell";
import { FarmSelector } from "@/components/FarmSelector";
import { WateringPlanChart } from "@/components/WateringPlanChart";
import { BhoomiAiChatbot } from "@/components/BhoomiAiChatbot";
import { SarvamTranslateBar } from "@/components/SarvamVoiceControls";
import { computeUsableWaterCapacity, localDateYmd } from "@/lib/waterBalance";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

type FarmRecord = {
  id: number;
  farm_name: string;
  crop_name: string | null;
  growth_stage: string | null;
  soil_type: string | null;
  farm_area: number | null;
  area_unit: string | null;
  location: string | null;
};

type SensorReading = {
  id: number;
  moisture: number | null;
  temperature: number | null;
  humidity: number | null;
  soil_temperature: number | null;
  air_temperature: number | null;
  rainfall: number | null;
  recorded_at: string;
  source: string | null;
  status: string | null;
};

type WeatherData = {
  air_temperature?: number;
  air_humidity?: number;
  wind_speed?: number;
  rainfall_today?: number;
  forecast_rainfall_24h?: number;
  forecast_temperature?: number;
  et0_mm?: number;
  source?: string;
  fetched_at?: string;
  location?: string;
  missing?: string[];
};

type AssessmentExplanation = {
  why_decision: string;
  soil_condition: string;
  crop_requirement: string;
  weather_summary: string;
  rain_forecast_note: string;
  available_water_summary: string;
  recommended_quantity_summary: string;
  deficit_summary: string;
  next_steps: string[];
};

type RainAdjustmentInfo = {
  action: "postpone" | "reduce" | "maintain";
  forecastAvailable?: boolean;
  forecastRainMm: number;
  effectiveForecastRainMm?: number;
  adjustedGrossLitres?: number;
  postponeDate?: string | null;
  explanation: string;
  forecastCaveat: string;
};

type Assessment = {
  decision: string;
  priority: string;
  headline: string;
  summary: string;
  next_check: string;
  explanation?: AssessmentExplanation;
  ml: {
    ok: boolean;
    classifier?: string;
    regressor?: string;
    irrigation_required?: boolean | null;
    irrigation_probability?: number | null;
    irrigation_probability_pct?: number | null;
    irrigation_amount_mm?: number | null;
    water_litres?: number | null;
    threshold?: number | null;
    warnings?: string[];
    missing: string[];
    core_missing?: string[];
    missing_features?: string[];
    error?: string | null;
    code?: string | null;
    note?: string | null;
    source?: string | null;
    confidence?: number | null;
    prediction_source?: string | null;
  };
  fao: {
    available: boolean;
    et0_mm?: number | null;
    kc?: number | null;
    etc_mm?: number | null;
    effective_rain_mm?: number | null;
    net_irrigation_mm?: number | null;
    gross_irrigation_mm?: number | null;
    gross_litres?: number | null;
    error?: string | null;
    notes: string[];
  };
  water: {
    total_crop_water_requirement_mm?: number | null;
    total_crop_water_requirement_basis?: string | null;
    effective_rainfall_mm?: number | null;
    existing_soil_water_mm?: number | null;
    existing_soil_water_basis?: string | null;
    net_irrigation_requirement_mm?: number | null;
    recommended_mm?: number | null;
    recommended_litres?: number | null;
    scheduled_mm?: number | null;
    scheduled_litres?: number | null;
    actual_available_water_litres?: number | null;
    water_deficit_litres?: number | null;
    water_deficit_mm?: number | null;
    basis: string;
    explanation: string[];
    assumption: string;
  };
  reasons: Array<{
    key: string;
    title: string;
    value: string | null;
    unit: string | null;
    relevance: string;
    source: string;
    color: "red" | "amber" | "green" | "gray";
  }>;
  inputs: {
    farm: Record<string, unknown>;
    ml_inputs_required: string[];
    advanced_inputs_provided: Record<string, unknown>;
  };
  computed_at: string;
};

type ScheduleSlot = {
  id?: number;
  farm_record_id: number;
  farm_name: string | null;
  crop_name: string | null;
  growth_stage: string | null;
  scheduled_date: string;
  scheduled_time: string;
  end_time: string;
  duration_minutes: number;
  water_quantity_mm: number;
  water_quantity_litres: number;
  flow_rate_lpm: number | null;
  priority: string;
  status: string;
  reason: string;
  weather_consideration: string | null;
  pump_name: string | null;
  irrigation_method: string | null;
};

type OptimizationResult = {
  ok: boolean;
  farm_record_id?: number;
  optimize_date: string;
  lookahead_days: number;
  slots: ScheduleSlot[];
  count: number;
  summary: string;
  daily_frequency: number;
  total_water_litres: number;
  total_duration_minutes: number;
  water_available_litres: number | null;
  remaining_water_litres?: number | null;
  water_deficit_litres: number | null;
  irrigation_method: string | null;
  flow_rate_lpm: number | null;
  rain_adjustment?: RainAdjustmentInfo;
  constraints: Record<string, unknown>;
};

type WaterAvailability = {
  water_source: string | null;
  available_water_qty: number | null;
  water_storage_capacity: number | null;
  tank_water_level: number | null;
  daily_water_supply_l: number | null;
  water_flow_rate_lpm: number | null;
  available_pumping_hours_per_day: number | null;
  max_daily_pumping_litres?: number | null;
  water_application_rate_mm_h: number | null;
  irrigation_system_type: string | null;
  irrigation_efficiency: number | null;
  pump_capacity_hp: number | null;
  water_availability_status: string | null;
  water_availability_percentage: number | null;
  updated_at?: string | null;
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function toLocalDateString(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    const kolkataOffsetMs = 5.5 * 60 * 60 * 1000;
    const local = new Date(d.getTime() + kolkataOffsetMs);
    const y = local.getFullYear();
    const m = String(local.getMonth() + 1).padStart(2, "0");
    const day = String(local.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  } catch { return String(iso); }
}

function fmtNum(v: number | null | undefined, d = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toFixed(d);
}

function formatDuration(mins: number | null | undefined): string {
  if (mins == null || !Number.isFinite(mins)) return "—";
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
}

function shortSlotNote(slot: { reason?: string; weather_consideration?: string | null; scheduled_time?: string }): string {
  const raw = String(slot.reason ?? "").trim();
  const isMorning = parseInt(String(slot.scheduled_time ?? "06:00").slice(0, 2), 10) < 12;
  const cleanReason = raw
    ? raw.replace(/\s*\([^)]*\)\s*/g, " ").split(/[.—]/)[0].trim()
    : (isMorning ? "Morning watering" : "Evening watering");
  const w = String(slot.weather_consideration ?? "");
  const rainMatch = w.match(/(\d+(?:\.\d+)?)\s*mm/i);
  const rainTag = rainMatch ? `Rain: ${rainMatch[1]} mm` : "";
  return [cleanReason, rainTag].filter(Boolean).join(" · ");
}

function areaToAcres(area: number | null, unit: string | null): number | null {
  if (!area || area <= 0) return null;
  const u = (unit || "acres").toLowerCase();
  if (u === "hectare" || u === "hectares") return area * 2.47105;
  if (u === "sqm" || u === "m2" || u === "square meter") return area / 4046.86;
  if (u === "cents" || u === "cent") return area / 100;
  return area;
}

function decisionColor(d: string): string {
  switch (d) {
    case "irrigate": return "border-red-200 bg-red-50 text-red-800";
    case "irrigate_soon": return "border-amber-200 bg-amber-50 text-amber-800";
    case "delay_rain": return "border-blue-200 bg-blue-50 text-blue-800";
    case "excess_moisture": return "border-red-200 bg-red-50 text-red-800";
    case "no_action": return "border-green-200 bg-green-50 text-green-800";
    case "insufficient_data": return "border-gray-200 bg-gray-50 text-gray-800";
    default: return "border-[var(--forest)]/15 bg-[var(--forest)]/10 text-[var(--forest)]";
  }
}

function priorityColor(p: string): string {
  switch (p) {
    case "critical": return "bg-red-100 text-red-800 border-red-200";
    case "high": return "bg-orange-100 text-orange-800 border-orange-200";
    case "moderate": return "bg-amber-100 text-amber-800 border-amber-200";
    case "low": return "bg-green-100 text-green-800 border-green-200";
    default: return "bg-gray-100 text-gray-600 border-gray-200";
  }
}

function decisionLabel(d: string): string {
  switch (d) {
    case "irrigate": return "Irrigation Required";
    case "irrigate_soon": return "Irrigate Soon";
    case "delay_rain": return "Delay — Rain Expected";
    case "excess_moisture": return "Excess Soil Moisture";
    case "monitor": return "Monitor Field";
    case "no_action": return "No Irrigation Required";
    case "insufficient_data": return "Insufficient Data";
    default: return "Assessment Pending";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Initial state
// ─────────────────────────────────────────────────────────────────────────────

function initialInputs(): Record<string, string | number | null> {
  return {
    farm_record_id: null,
    farm_name: "",
    crop_name: "",
    growth_stage: "",
    soil_type: "",
    farm_area: "",
    area_unit: "cents",
    location: "",

    soil_moisture: null,
    soil_temperature: null,
    soil_ph: null,
    soil_ec: null,
    soil_nitrogen: null,
    soil_phosphorus: null,
    soil_potassium: null,
    soil_organic_matter: null,
    soil_texture: "",
    soil_depth_cm: null,
    soil_drainage: "",
    water_holding_capacity_mm: null,
    field_capacity_pct: null,
    permanent_wilting_point_pct: null,

    air_temperature: null,
    air_humidity: null,
    wind_speed: null,
    rainfall_today: null,
    forecast_rainfall_24h: null,
    forecast_temperature: null,
    et0_mm: null,
    weather_source: "",

    water_source: "",
    available_water_qty: null,
    water_storage_capacity: null,
    tank_water_level: null,
    daily_water_supply_l: null,
    water_flow_rate_lpm: null,
    available_pumping_hours_per_day: null,
    water_application_rate_mm_h: null,
    water_availability_status: "",
    irrigation_system_type: "",
    irrigation_efficiency: null,
    pump_capacity_hp: null,

    timestamp: new Date().toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────────────────────

function Page() {
  const { lang, setLang, t } = useI18n();
  const ui = irrigationUiDict[lang] ?? irrigationUiDict.en;

  const [farms, setFarms] = useState<FarmRecord[]>([]);
  const [selectedFarmId, setSelectedFarmId] = useState<number | null>(null);
  const [assessing, setAssessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [inputs, setInputs] = useState<Record<string, string | number | null>>(initialInputs());

  const [weatherData, setWeatherData] = useState<WeatherData | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const [sensorData, setSensorData] = useState<SensorReading | null>(null);
  const [sensorLoading, setSensorLoading] = useState(false);

  const primary = farms.find((f) => f.id === selectedFarmId) ?? null;

  const [irrigationHistory, setIrrigationHistory] = useState<{
    id?: number | null;
    last_irrigation_date: string | null;
    last_irrigation_time: string | null;
    last_irrigation_quantity_mm: number | null;
    last_irrigation_quantity_l?: number | null;
    last_irrigation_duration_min: number | null;
    irrigation_method: string | null;
    irrigation_type: string | null;
    status: string | null;
    source: string | null;
    notes: string | null;
    not_irrigated_yet: boolean;
    elapsed_hours_since_last_irrigation: number | null;
    elapsed_days_since_last_irrigation?: number | null;
  } | null>(null);
  const [historyEvents, setHistoryEvents] = useState<Array<{
    uid: string;
    id: number | null;
    origin: string;
    date: string | null;
    time: string | null;
    duration_min: number | null;
    water_volume_mm: number | null;
    water_quantity_litres: number | null;
    method: string | null;
    irrigation_type: string | null;
    status: string;
    source: string;
    category: string;
    category_label: string;
    notes: string | null;
    not_irrigated_yet: boolean;
  }>>([]);
  const [historyForm, setHistoryForm] = useState({
    id: null as number | null,
    last_irrigation_date: "",
    last_irrigation_start_time: "",
    duration_min: "",
    water_volume_mm: "",
    water_quantity_l: "",
    irrigation_method: "",
    irrigation_type: "",
    status: "completed",
    notes: "",
    not_irrigated_yet: false,
  });
  const [historySaving, setHistorySaving] = useState(false);

  const [waterAvailability, setWaterAvailability] = useState<WaterAvailability | null>(null);
  const [waterExists, setWaterExists] = useState(false);
  const [waterLoading, setWaterLoading] = useState(false);
  const [waterForm, setWaterForm] = useState({
    water_source: "",
    available_water_qty: "",
    water_storage_capacity: "",
    tank_water_level: "",
    daily_water_supply_l: "",
    water_flow_rate_lpm: "",
    available_pumping_hours_per_day: "",
    water_application_rate_mm_h: "",
    irrigation_system_type: "",
    irrigation_efficiency: "",
    pump_capacity_hp: "",
  });

  const [result, setResult] = useState<Assessment | null>(null);
  const [scheduleResult, setScheduleResult] = useState<OptimizationResult | null>(null);
  const [schedLoading, setSchedLoading] = useState(false);
  const [schedLoadingExisting, setSchedLoadingExisting] = useState(false);

  // ML service status
  const [mlServiceStatus, setMlServiceStatus] = useState<{ ok: boolean; error?: string }>({ ok: false });

  // Overdue schedules
  const [overdueSchedules, setOverdueSchedules] = useState<Array<{
    id: number; farm_record_id?: number | null; crop_name?: string | null;
    scheduled_date: string; scheduled_time: string;
    missed_reason?: string | null; next_action?: string | null; water_litres?: number;
  }>>([]);

  // Performance stats
  const [performanceStats, setPerformanceStats] = useState<{
    stats: {
      total_scheduled: number; completed: number; not_done: number;
      overdue: number; rescheduled?: number; pending?: number;
      completion_rate: number; planned_water_litres: number;
      actual_water_used_litres: number | null;
    };
  } | null>(null);

  // Missed irrigation recommendations
  const [missedRecommendations, setMissedRecommendations] = useState<{
    guidance?: { title?: string; steps?: string[] };
  } | null>(null);
  const [showMissedModal, setShowMissedModal] = useState(false);
  const [missedSlot, setMissedSlot] = useState<ScheduleSlot | null>(null);
  const [missedReason, setMissedReason] = useState<string>("other");
  const [missedLoading, setMissedLoading] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState<string>("");
  const [rescheduleTime, setRescheduleTime] = useState<string>("06:00");

  // ─────────────────────────────────────────────────────────────────────────
  // Load farms + check ML health on mount
  // ─────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cropsRes, mlRes] = await Promise.all([
          fetch("/api/crop-history", { cache: "no-store" }),
          fetch("/api/ml/health", { cache: "no-store" }),
        ]);
        const j = await cropsRes.json().catch(() => ({}));
        const mj = await mlRes.json().catch(() => ({}));
        if (cancelled) return;
        if (j.ok && Array.isArray(j.crops)) setFarms(j.crops);
        setMlServiceStatus({ ok: mj.ok === true, error: mj.error || undefined });
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // ─────────────────────────────────────────────────────────────────────────
  // Load sensor data (never overwrite non-null weather values with nulls)
  // ─────────────────────────────────────────────────────────────────────────
  const loadSensorData = useCallback(async (_farmerId: number, farmRecordId: number) => {
    setSensorLoading(true);
    try {
      const res = await fetch(`/api/sensor/latest?farmRecordId=${farmRecordId}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (j.ok && j.reading) {
        setSensorData(j.reading);
        setInputs((p) => ({
          ...p,
          soil_moisture: j.reading.moisture ?? p.soil_moisture,
          soil_temperature: j.reading.soil_temperature ?? p.soil_temperature,
          air_temperature: j.reading.air_temperature ?? p.air_temperature,
          air_humidity: j.reading.humidity ?? p.air_humidity,
          rainfall_today: j.reading.rainfall ?? p.rainfall_today,
        }));
      } else {
        setSensorData(null);
      }
    } catch { setSensorData(null); } finally { setSensorLoading(false); }
  }, []);

  // ─────────────────────────────────────────────────────────────────────────
  // Fetch weather
  // ─────────────────────────────────────────────────────────────────────────
  const fetchWeatherForFarm = useCallback(async (farm: FarmRecord | null) => {
    if (!farm?.id) {
      setWeatherData(null);
      setWeatherLoading(false);
      setWeatherError(null);
      return;
    }
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const res = await fetch(`/api/weather/model-inputs?farmRecordId=${encodeURIComponent(String(farm.id))}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) {
        setWeatherData(null);
        setWeatherError(typeof j.error === "string" ? j.error : "Weather data unavailable. You can enter weather values manually below.");
        return;
      }
      setWeatherData({
        air_temperature: typeof j.current_temperature === "number" ? j.current_temperature : (typeof j.forecast_temperature === "number" ? j.forecast_temperature : undefined),
        air_humidity: typeof j.current_humidity === "number" ? j.current_humidity : undefined,
        wind_speed: typeof j.current_wind_speed === "number" ? j.current_wind_speed : undefined,
        rainfall_today: typeof j.current_rainfall_mm === "number" ? j.current_rainfall_mm : undefined,
        forecast_rainfall_24h: typeof j.forecast_rainfall_mm === "number" ? j.forecast_rainfall_mm : undefined,
        forecast_temperature: typeof j.forecast_temperature === "number" ? j.forecast_temperature : undefined,
        et0_mm: typeof j.et0_mm === "number" ? j.et0_mm : undefined,
        source: j.weather_source || j.et0_source || "Weather service",
        fetched_at: j.fetched_at || j.et0_date || new Date().toISOString(),
        location: farm.location ?? undefined,
        missing: Array.isArray(j.missing) ? j.missing : [],
      });

      setInputs((p) => ({
        ...p,
        air_temperature: j.current_temperature ?? j.forecast_temperature ?? p.air_temperature,
        air_humidity: j.current_humidity ?? p.air_humidity,
        wind_speed: j.current_wind_speed ?? p.wind_speed,
        rainfall_today: j.current_rainfall_mm ?? p.rainfall_today,
        forecast_rainfall_24h: j.forecast_rainfall_mm ?? p.forecast_rainfall_24h,
        forecast_temperature: j.forecast_temperature ?? p.forecast_temperature,
        et0_mm: j.et0_mm ?? p.et0_mm,
        weather_source: j.weather_source || j.et0_source || p.weather_source,
      }));

      if (Array.isArray(j.missing) && j.missing.length > 0) {
        setWeatherError(`Missing weather inputs (${j.missing.join(", ")}) — you may fill them manually or run ML with built-in imputation.`);
      }
    } catch {
      setWeatherData(null);
      setWeatherError("Failed to fetch weather data. You can enter values manually below.");
    } finally {
      setWeatherLoading(false);
    }
  }, []);

  // ─────────────────────────────────────────────────────────────────────────
  // Load irrigation history
  // ─────────────────────────────────────────────────────────────────────────
  const loadIrrigationHistory = useCallback(async (farmRecordId: number) => {
    try {
      const res = await fetch(`/api/irrigation-history?farmRecordId=${encodeURIComponent(String(farmRecordId))}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      setHistoryEvents(Array.isArray(j.events) ? j.events : []);
      if (j.ok && j.history) {
        const h = j.history;
        setIrrigationHistory(h);
        setHistoryForm({
          id: h.id ?? null,
          last_irrigation_date: h.last_irrigation_date ?? "",
          last_irrigation_start_time: h.last_irrigation_time ?? "",
          duration_min: h.last_irrigation_duration_min != null ? String(h.last_irrigation_duration_min) : "",
          water_volume_mm: h.last_irrigation_quantity_mm != null ? String(h.last_irrigation_quantity_mm) : "",
          water_quantity_l: h.last_irrigation_quantity_l != null ? String(h.last_irrigation_quantity_l) : "",
          irrigation_method: h.irrigation_method ?? "",
          irrigation_type: h.irrigation_type ?? "",
          status: h.status ?? "completed",
          notes: h.notes ?? "",
          not_irrigated_yet: Boolean(h.not_irrigated_yet),
        });
        setInputs((p) => ({
          ...p,
          last_irrigation_date: h.not_irrigated_yet ? null : (h.last_irrigation_date ?? null),
          last_irrigation_quantity_mm: h.not_irrigated_yet ? null : (h.last_irrigation_quantity_mm ?? null),
          last_irrigation_duration_min: h.not_irrigated_yet ? null : (h.last_irrigation_duration_min ?? null),
        }));
      } else {
        setIrrigationHistory(null);
        setHistoryForm({ id: null, last_irrigation_date: "", last_irrigation_start_time: "", duration_min: "", water_volume_mm: "", water_quantity_l: "", irrigation_method: "", irrigation_type: "", status: "completed", notes: "", not_irrigated_yet: false });
        setInputs((p) => ({ ...p, last_irrigation_date: null, last_irrigation_quantity_mm: null, last_irrigation_duration_min: null }));
      }
    } catch {
      setIrrigationHistory(null);
      setHistoryEvents([]);
    }
  }, []);

  // ─────────────────────────────────────────────────────────────────────────
  // Load water availability
  // ─────────────────────────────────────────────────────────────────────────
  const loadExistingSchedule = useCallback(async (farmRecordId: number) => {
    setSchedLoadingExisting(true);
    try {
      const todayDate = new Date();
      const today = localDateYmd(todayDate);
      const futureDate = new Date(todayDate);
      futureDate.setDate(futureDate.getDate() + 7);
      const toDate = localDateYmd(futureDate);
      const res = await fetch(`/api/irrigation-schedule?farmRecordId=${encodeURIComponent(String(farmRecordId))}&from_date=${today}&to_date=${toDate}&limit=40`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      const rawRows = (j.ok && Array.isArray(j.schedules) ? j.schedules : []) as Array<Record<string, unknown>>;
      const latestRun = (j.ok && j.latest_run && typeof j.latest_run === "object" ? j.latest_run : null) as Record<string, unknown> | null;

      if (rawRows.length === 0 && !latestRun) {
        setScheduleResult(null);
        return;
      }

      const farmMatch = farms.find((x) => x.id === farmRecordId) ?? null;
      const slots: ScheduleSlot[] = rawRows.map((r) => {
        const st = String(r.scheduled_time ?? "06:00").slice(0,5);
        const noteStr = String(r.notes ?? "");
        const noteEnd = noteStr.match(/end_time=([^;]+)/)?.[1];
        const noteDur = noteStr.match(/duration_min=([^;]+)/)?.[1];
        const noteFlow = noteStr.match(/flow_rate_lpm=([^;]+)/)?.[1];
        const noteMeth = noteStr.match(/method=([^;]+)/)?.[1];
        const end = String(r.end_time ?? noteEnd ?? r.scheduled_time ?? "06:00").slice(0,5);
        return {
          id: Number(r.id),
          farm_record_id: farmRecordId,
          farm_name: farmMatch?.farm_name ?? null,
          crop_name: (r.crop_name as string | null) ?? null,
          growth_stage: (r.growth_stage as string | null) ?? null,
          scheduled_date: String(r.scheduled_date).slice(0,10),
          scheduled_time: st,
          end_time: end,
          duration_minutes: Number(r.duration_minutes ?? noteDur ?? 0),
          water_quantity_mm: Number(r.irrigation_amount_mm ?? 0),
          water_quantity_litres: Number(r.water_litres ?? 0),
          flow_rate_lpm: r.flow_rate_lpm != null ? Number(r.flow_rate_lpm) : (noteFlow ? Number(noteFlow) : null),
          priority: String(r.priority ?? "none"),
          status: String(r.status ?? "scheduled"),
          reason: String(r.reason ?? ""),
          weather_consideration: (r.weather_consideration as string | null) ?? (r.weather_adjustment_reason as string | null) ?? null,
          pump_name: null,
          irrigation_method: (r.irrigation_method as string | null) ?? (noteMeth || null),
        };
      });
      const activeDateSlots = slots.filter((s) => s.scheduled_date === today && normalizeDisplayStatus(s.status) !== "rescheduled");
      const summarySourceSlots = activeDateSlots.length > 0 ? activeDateSlots : slots.filter((s) => normalizeDisplayStatus(s.status) !== "rescheduled");
      const totalWater = summarySourceSlots.reduce((a: number, s) => a + (Number(s.water_quantity_litres) || 0), 0);
      const totalDuration = summarySourceSlots.reduce((a: number, s) => a + (Number(s.duration_minutes) || 0), 0);

      const rainActionRaw = latestRun?.rain_action as string | null | undefined;
      const rainAdj: RainAdjustmentInfo | undefined =
        rainActionRaw === "postpone" || rainActionRaw === "reduce" || rainActionRaw === "maintain"
          ? {
              action: rainActionRaw,
              forecastRainMm: Number(latestRun?.forecast_rain_mm ?? 0),
              effectiveForecastRainMm: Number(latestRun?.effective_rain_mm ?? 0),
              explanation: String(latestRun?.rain_explanation ?? ""),
              forecastCaveat: "Forecast rainfall is only a weather prediction and has NOT occurred yet. Verify actual rain and soil moisture before skipping permanently.",
            }
          : undefined;

      setScheduleResult({
        ok: true,
        farm_record_id: farmRecordId,
        optimize_date: String(latestRun?.optimize_date_str ?? today),
        lookahead_days: 1,
        slots,
        count: slots.length,
        summary: String(latestRun?.summary ?? `Loaded ${slots.length} saved irrigation session(s).`),
        daily_frequency: summarySourceSlots.length,
        total_water_litres: slots.length > 0 ? totalWater : Number(latestRun?.total_water_litres ?? 0),
        total_duration_minutes: slots.length > 0 ? totalDuration : Number(latestRun?.total_duration_minutes ?? 0),
        water_available_litres: latestRun?.water_available_litres != null ? Number(latestRun.water_available_litres) : null,
        remaining_water_litres: latestRun?.remaining_water_litres != null ? Number(latestRun.remaining_water_litres) : null,
        water_deficit_litres: latestRun?.water_deficit_litres != null ? Number(latestRun.water_deficit_litres) : null,
        irrigation_method: (latestRun?.irrigation_method as string | null) ?? null,
        flow_rate_lpm: latestRun?.flow_rate_lpm != null ? Number(latestRun.flow_rate_lpm) : null,
        rain_adjustment: rainAdj,
        constraints: (latestRun?.constraints && typeof latestRun.constraints === "object" ? latestRun.constraints : {}) as Record<string, unknown>,
      } as OptimizationResult);
    } catch { /* ignore */ } finally { setSchedLoadingExisting(false); }
  }, [farms]);

  const loadWaterAvailability = useCallback(async (farmRecordId: number) => {
    setWaterLoading(true);
    try {
      const res = await fetch(`/api/water-availability?farmRecordId=${encodeURIComponent(String(farmRecordId))}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (j.ok && j.water) {
        const w = j.water as WaterAvailability;
        setWaterExists(true);
        setWaterAvailability(w);
        setWaterForm({
          water_source: w.water_source ?? "",
          available_water_qty: w.available_water_qty != null ? String(w.available_water_qty) : "",
          water_storage_capacity: w.water_storage_capacity != null ? String(w.water_storage_capacity) : "",
          tank_water_level: w.tank_water_level != null ? String(w.tank_water_level) : "",
          daily_water_supply_l: w.daily_water_supply_l != null ? String(w.daily_water_supply_l) : "",
          water_flow_rate_lpm: w.water_flow_rate_lpm != null ? String(w.water_flow_rate_lpm) : "",
          available_pumping_hours_per_day: w.available_pumping_hours_per_day != null ? String(w.available_pumping_hours_per_day) : "",
          water_application_rate_mm_h: w.water_application_rate_mm_h != null ? String(w.water_application_rate_mm_h) : "",
          irrigation_system_type: w.irrigation_system_type ?? "",
          irrigation_efficiency: w.irrigation_efficiency != null ? String(w.irrigation_efficiency) : "",
          pump_capacity_hp: w.pump_capacity_hp != null ? String(w.pump_capacity_hp) : "",
        });
        setInputs((p) => ({
          ...p,
          water_source: w.water_source ?? null,
          available_water_qty: w.available_water_qty ?? null,
          water_storage_capacity: w.water_storage_capacity ?? null,
          tank_water_level: w.tank_water_level ?? null,
          water_availability_status: w.water_availability_status ?? null,
          irrigation_system_type: w.irrigation_system_type ?? null,
          irrigation_efficiency: w.irrigation_efficiency ?? null,
          water_flow_rate_lpm: w.water_flow_rate_lpm ?? null,
          daily_water_supply_l: w.daily_water_supply_l ?? null,
          available_pumping_hours_per_day: w.available_pumping_hours_per_day ?? null,
          water_application_rate_mm_h: w.water_application_rate_mm_h ?? null,
          pump_capacity_hp: w.pump_capacity_hp ?? null,
        }));
      } else {
        setWaterExists(false);
        setWaterAvailability(null);
        setWaterForm({ water_source: "", available_water_qty: "", water_storage_capacity: "", tank_water_level: "", daily_water_supply_l: "", water_flow_rate_lpm: "", available_pumping_hours_per_day: "", water_application_rate_mm_h: "", irrigation_system_type: "", irrigation_efficiency: "", pump_capacity_hp: "" });
      }
    } catch { setWaterAvailability(null); setWaterExists(false); } finally { setWaterLoading(false); }
  }, []);

  // ─────────────────────────────────────────────────────────────────────────
  // Check ML service health (via Next.js server proxy)
  // ─────────────────────────────────────────────────────────────────────────
  const checkMlServiceHealth = useCallback(async () => {
    try {
      const res = await fetch("/api/ml/health", { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      setMlServiceStatus({ ok: j.ok === true, error: j.error || undefined });
    } catch {
      setMlServiceStatus({ ok: false, error: "Could not check ML service health." });
    }
  }, []);

  // ─────────────────────────────────────────────────────────────────────────
  // Load overdue schedules
  // ─────────────────────────────────────────────────────────────────────────
  const loadOverdueSchedules = useCallback(async (farmRecordId?: number) => {
    try {
      const q = farmRecordId ? `?farmRecordId=${encodeURIComponent(String(farmRecordId))}` : "";
      const res = await fetch(`/api/irrigation-schedule/overdue${q}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        setOverdueSchedules(j.overdue ?? []);
      }
    } catch { /* ignore */ }
  }, []);

  // ─────────────────────────────────────────────────────────────────────────
  // Load performance stats
  // ─────────────────────────────────────────────────────────────────────────
  const loadPerformanceStats = useCallback(async (farmRecordId?: number) => {
    try {
      const url = farmRecordId
        ? `/api/irrigation-schedule/stats?farmRecordId=${encodeURIComponent(String(farmRecordId))}&period=30d`
        : `/api/irrigation-schedule/stats?period=30d`;
      const res = await fetch(url, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        setPerformanceStats(j);
      }
    } catch { /* ignore */ }
  }, []);

  const handleSelectFarm = useCallback((farmId: number | null) => {
    setSelectedFarmId(farmId);
    setResult(null);
    setScheduleResult(null);
    setWeatherData(null);
    setWeatherError(null);
    setSensorData(null);
    setIrrigationHistory(null);
    setHistoryEvents([]);
    setWaterAvailability(null);
    setWaterExists(false);
    setOverdueSchedules([]);
    setPerformanceStats(null);
    setError(null);
    setSuccess(null);
    setHistoryForm({
      id: null,
      last_irrigation_date: "",
      last_irrigation_start_time: "",
      duration_min: "",
      water_volume_mm: "",
      water_quantity_l: "",
      irrigation_method: "",
      irrigation_type: "",
      status: "completed",
      notes: "",
      not_irrigated_yet: false,
    });
    setWaterForm({
      water_source: "",
      available_water_qty: "",
      water_storage_capacity: "",
      tank_water_level: "",
      daily_water_supply_l: "",
      water_flow_rate_lpm: "",
      available_pumping_hours_per_day: "",
      water_application_rate_mm_h: "",
      irrigation_system_type: "",
      irrigation_efficiency: "",
      pump_capacity_hp: "",
    });

    if (farmId === null) {
      setInputs(initialInputs());
      return;
    }

    const f = farms.find((x) => x.id === farmId);
    if (!f) return;

    setInputs({
      ...initialInputs(),
      farm_record_id: f.id,
      farm_name: f.farm_name ?? "",
      crop_name: f.crop_name ?? "",
      growth_stage: f.growth_stage ?? "",
      soil_type: f.soil_type ?? "",
      farm_area: f.farm_area != null ? String(f.farm_area) : "",
      area_unit: f.area_unit ?? "acres",
      location: f.location ?? "",
    });

    void loadSensorData(farmId, f.id);
    void fetchWeatherForFarm(f);
    void loadIrrigationHistory(farmId);
    void loadWaterAvailability(farmId);
    void loadExistingSchedule(farmId);
    void loadOverdueSchedules(farmId);
    void loadPerformanceStats(farmId);
  }, [farms, loadSensorData, fetchWeatherForFarm, loadIrrigationHistory, loadWaterAvailability, loadExistingSchedule, loadOverdueSchedules, loadPerformanceStats]);

  // ─────────────────────────────────────────────────────────────────────────
  // Save water availability
  // ─────────────────────────────────────────────────────────────────────────
  const saveWaterAvailability = async (mode: "save" | "update" = "save") => {
    if (!selectedFarmId) return;
    setWaterLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const payload = {
        farm_record_id: selectedFarmId,
        water_source: waterForm.water_source || null,
        available_water_qty: waterForm.available_water_qty === "" ? null : Number(waterForm.available_water_qty),
        water_storage_capacity: waterForm.water_storage_capacity === "" ? null : Number(waterForm.water_storage_capacity),
        tank_water_level: waterForm.tank_water_level === "" ? null : Number(waterForm.tank_water_level),
        daily_water_supply_l: waterForm.daily_water_supply_l === "" ? null : Number(waterForm.daily_water_supply_l),
        water_flow_rate_lpm: waterForm.water_flow_rate_lpm === "" ? null : Number(waterForm.water_flow_rate_lpm),
        available_pumping_hours_per_day: waterForm.available_pumping_hours_per_day === "" ? null : Number(waterForm.available_pumping_hours_per_day),
        water_application_rate_mm_h: waterForm.water_application_rate_mm_h === "" ? null : Number(waterForm.water_application_rate_mm_h),
        irrigation_system_type: waterForm.irrigation_system_type || null,
        irrigation_efficiency: waterForm.irrigation_efficiency === "" ? null : Number(waterForm.irrigation_efficiency),
        pump_capacity_hp: waterForm.pump_capacity_hp === "" ? null : Number(waterForm.pump_capacity_hp),
      };
      const res = await fetch("/api/water-availability", {
        method: mode === "update" ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        setSuccess(j.message || "Water availability saved successfully.");
        setWaterExists(true);
        if (j.water) {
          setWaterAvailability(j.water);
        }
        await loadWaterAvailability(selectedFarmId);
      } else {
        setError(j.error || "Failed to save water availability.");
      }
    } catch { setError("Failed to save water availability."); } finally { setWaterLoading(false); }
  };

  const saveIrrigationHistory = async (mode: "create" | "update" = "create") => {
    if (!selectedFarmId) return;
    setHistorySaving(true);
    setError(null);
    setSuccess(null);
    try {
      const payload = {
        farm_record_id: selectedFarmId,
        mode,
        id: historyForm.id,
        last_irrigation_date: historyForm.last_irrigation_date,
        last_irrigation_start_time: historyForm.last_irrigation_start_time,
        duration_min: historyForm.duration_min === "" ? null : Number(historyForm.duration_min),
        water_volume_mm: historyForm.water_volume_mm === "" ? null : Number(historyForm.water_volume_mm),
        water_quantity_l: historyForm.water_quantity_l === "" ? null : Number(historyForm.water_quantity_l),
        irrigation_method: historyForm.irrigation_method || null,
        irrigation_type: historyForm.irrigation_type || null,
        status: historyForm.status || "completed",
        notes: historyForm.notes || null,
        not_irrigated_yet: historyForm.not_irrigated_yet,
      };
      const res = await fetch("/api/irrigation-history", {
        method: mode === "update" ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        setSuccess(j.message || "Last irrigation details saved.");
        await loadIrrigationHistory(selectedFarmId);
      } else {
        setError(j.error || "Failed to save irrigation history.");
      }
    } catch {
      setError("Failed to save irrigation history.");
    } finally {
      setHistorySaving(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────
  // Field setter
  // ─────────────────────────────────────────────────────────────────────────
  const setField = (k: string, v: string | number | null) => {
    setInputs((p) => ({ ...p, [k]: v }));
  };

  // ─────────────────────────────────────────────────────────────────────────
  // Run assessment
  // ─────────────────────────────────────────────────────────────────────────
  const runAssessment = async () => {
    if (!selectedFarmId) { setError("Please select a farm."); return; }
    setAssessing(true); setError(null); setResult(null); setScheduleResult(null);

    const body: Record<string, unknown> = {
      ...inputs,
      ...waterForm,
      farm_record_id: selectedFarmId,
      timestamp: inputs.timestamp || new Date().toISOString(),
      last_irrigation_date: historyForm.not_irrigated_yet ? null : (historyForm.last_irrigation_date || null),
      last_irrigation_quantity_mm: historyForm.not_irrigated_yet ? null : (historyForm.water_volume_mm === "" ? null : Number(historyForm.water_volume_mm)),
      last_irrigation_duration_min: historyForm.not_irrigated_yet ? null : (historyForm.duration_min === "" ? null : Number(historyForm.duration_min)),
    };

    const numFields: string[] = [
      "farm_area","soil_moisture","soil_temperature","soil_ph","soil_ec","soil_nitrogen","soil_phosphorus",
      "soil_potassium","soil_organic_matter","soil_depth_cm","water_holding_capacity_mm","field_capacity_pct",
      "permanent_wilting_point_pct","air_temperature","air_humidity","wind_speed","solar_radiation",
      "cloud_cover","atmospheric_pressure","rainfall_today","forecast_rainfall_24h","forecast_temperature",
      "et0_mm","dew_point","available_water_qty","water_storage_capacity","tank_water_level",
      "daily_water_supply_l","water_flow_rate_lpm","available_pumping_hours_per_day","water_application_rate_mm_h",
      "irrigation_efficiency","pump_capacity_hp",
      "last_irrigation_quantity_mm","last_irrigation_duration_min",
    ];
    for (const fld of numFields) {
      const v = body[fld];
      if (v !== "" && v !== null && v !== undefined) body[fld] = Number(v);
      else body[fld] = null;
    }

    try {
      const res = await fetch("/api/irrigation-assess", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body), cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) {
        setError(j.error || "Assessment failed.");
      } else {
        const assessed = j as Assessment;
        setResult(assessed);
        if (assessed.ml?.ok) {
          setMlServiceStatus({ ok: true });
        } else if (assessed.ml?.code === "ml_unavailable") {
          setMlServiceStatus({ ok: false, error: assessed.ml.error || undefined });
        }
        void generateSchedule({ silent: true, assessment: assessed });
      }
    } catch (e) {
      setError("Could not reach the assessment service.");
    } finally { setAssessing(false); }
  };

  // ─────────────────────────────────────────────────────────────────────────
  // Generate optimized schedule
  // ─────────────────────────────────────────────────────────────────────────
  const generateSchedule = async (opts?: { silent?: boolean; assessment?: Assessment | null }) => {
    if (!selectedFarmId) {
      if (!opts?.silent) setError("Please select a farm before generating a schedule.");
      return;
    }
    setSchedLoading(true);
    if (!opts?.silent) setError(null);
    const activeAssessment = opts?.assessment !== undefined ? opts.assessment : result;
    try {
      const res = await fetch("/api/irrigation-schedule/optimize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          farm_record_id: selectedFarmId,
          assessment: activeAssessment ?? undefined,
          water: waterForm,
        }),
        cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) {
        if (!opts?.silent) setError(j.error || "Schedule optimization failed.");
        return;
      }
      setScheduleResult(j as OptimizationResult);
      if (selectedFarmId) {
        void loadIrrigationHistory(selectedFarmId);
        void loadOverdueSchedules(selectedFarmId);
        void loadPerformanceStats(selectedFarmId);
      }
      if (!opts?.silent) {
        if (Array.isArray(j.slots) && j.slots.length === 0 && Array.isArray(j.constraints?.missing_info) && j.constraints.missing_info.length > 0) {
          setError(j.summary || `Missing required inputs: ${j.constraints.missing_info.join(", ")}.`);
        } else {
          setSuccess(j.summary || "Irrigation schedule generated.");
        }
      }
    } catch {
      if (!opts?.silent) setError("Schedule optimization service unavailable.");
    } finally { setSchedLoading(false); }
  };

  const tI = (key: string, fb: string) => (t as Record<string, unknown>)[key] as string ?? fb;

  // ─────────────────────────────────────────────────────────────────────────
  // Derived values
  // ─────────────────────────────────────────────────────────────────────────
  const schedResult = scheduleResult;
  const todayYmd = localDateYmd();
  const activePlanDate =
    schedResult?.slots.some((s) => s.scheduled_date === todayYmd && normalizeDisplayStatus(s.status) !== "rescheduled")
      ? todayYmd
      : (schedResult?.slots.find((s) => normalizeDisplayStatus(s.status) !== "rescheduled")?.scheduled_date ?? todayYmd);
  const chartSlots =
    schedResult?.slots.filter(
      (s) => s.scheduled_date === activePlanDate && normalizeDisplayStatus(s.status) !== "rescheduled",
    ) ?? [];
  const usableDailyWaterL =
    schedResult?.water_available_litres ??
    result?.water?.actual_available_water_litres ??
    computeUsableWaterCapacity({
      availableWaterQty: waterAvailability?.available_water_qty,
      tankWaterLevel: waterAvailability?.tank_water_level,
      dailyWaterSupplyL: waterAvailability?.daily_water_supply_l,
      maxDailyPumpingL: waterAvailability?.max_daily_pumping_litres,
    });
  const remainingUsableWaterL =
    schedResult?.remaining_water_litres ??
    (usableDailyWaterL != null && schedResult != null
      ? Math.max(0, usableDailyWaterL - schedResult.total_water_litres)
      : null);
  const summaryDeficitL =
    schedResult?.water_deficit_litres ?? result?.water?.water_deficit_litres ?? 0;

  // ─────────────────────────────────────────────────────────
  // Update schedule status (complete/skip/reschedule/not_done)
  // ─────────────────────────────────────────────────────────
  const updateScheduleStatus = async (slot: { id?: number }, action: "completed" | "skipped" | "not_yet" | "not_done" | "overdue", missedReason?: string) => {
    if (!selectedFarmId) return;
    setSchedLoading(true);
    try {
      const scheduleId = slot.id;
      if (!scheduleId) {
        setError("Schedule record ID not found.");
        return;
      }

      const body: Record<string, unknown> = { status: action === "not_yet" ? "scheduled" : action };
      if (action === "not_done" && missedReason) {
        body.missed_reason = missedReason;
      }

      const updateRes = await fetch(`/api/irrigation-schedule/${scheduleId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
      });
      const updateJ = await updateRes.json().catch(() => ({}));
      if (updateJ.ok) {
        setSuccess(`Session marked as ${action}.`);
        await loadExistingSchedule(selectedFarmId);
        await loadIrrigationHistory(selectedFarmId);
        await loadOverdueSchedules(selectedFarmId);
        await loadPerformanceStats(selectedFarmId);
        if (action === "completed") {
          await loadWaterAvailability(selectedFarmId);
        }
      } else {
        setError(updateJ.error || "Failed to update schedule status.");
      }
    } catch {
      setError("Failed to update schedule status.");
    } finally {
      setSchedLoading(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────
  // Missed irrigation: open modal, load recommendations, reschedule
  // ─────────────────────────────────────────────────────────────────────────
  const openMissedModal = (slot: { id?: number; crop_name?: string | null; scheduled_date?: string | null; scheduled_time?: string | null; farm_record_id?: number | null }) => {
    const tmr = new Date();
    tmr.setDate(tmr.getDate() + 1);
    setMissedSlot({
      id: slot.id,
      farm_record_id: slot.farm_record_id ?? selectedFarmId ?? 0,
      farm_name: primary?.farm_name ?? null,
      crop_name: slot.crop_name ?? primary?.crop_name ?? null,
      growth_stage: primary?.growth_stage ?? null,
      scheduled_date: slot.scheduled_date ?? localDateYmd(),
      scheduled_time: String(slot.scheduled_time ?? "06:00").slice(0, 5),
      end_time: String(slot.scheduled_time ?? "06:00").slice(0, 5),
      duration_minutes: 0,
      water_quantity_mm: 0,
      water_quantity_litres: 0,
      flow_rate_lpm: null,
      priority: "moderate",
      status: "missed",
      reason: "",
      weather_consideration: null,
      pump_name: null,
      irrigation_method: null,
    });
    setMissedReason("other");
    setMissedRecommendations(null);
    setRescheduleDate(localDateYmd(tmr));
    setRescheduleTime(String(slot.scheduled_time ?? "06:00").slice(0, 5));
    setShowMissedModal(true);
  };

  const loadMissedRecommendations = async (reason: string) => {
    if (!missedSlot?.id) return;
    setMissedReason(reason);
    setMissedLoading(true);
    try {
      const res = await fetch("/api/irrigation-schedule/missed-recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schedule_id: missedSlot.id, missed_reason: reason }),
        cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        setMissedRecommendations(j);
      } else {
        setError(j.error || "Failed to load recommendations.");
      }
    } catch {
      setError("Failed to load recommendations.");
    } finally {
      setMissedLoading(false);
    }
  };

  const markMissed = async () => {
    if (!missedSlot?.id) return;
    setMissedLoading(true);
    try {
      const res = await fetch(`/api/irrigation-schedule/${missedSlot.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "not_done", missed_reason: missedReason }),
        cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        setSuccess("Session marked as not done.");
        setShowMissedModal(false);
        if (selectedFarmId) {
          await loadExistingSchedule(selectedFarmId);
          await loadOverdueSchedules(selectedFarmId);
          await loadPerformanceStats(selectedFarmId);
        }
      } else {
        setError(j.error || "Failed to mark session.");
      }
    } catch {
      setError("Failed to mark session.");
    } finally {
      setMissedLoading(false);
    }
  };

  const rescheduleMissed = async () => {
    if (!missedSlot?.id) return;
    if (!rescheduleDate) {
      setError("Please choose a new date.");
      return;
    }
    setMissedLoading(true);
    try {
      const res = await fetch(`/api/irrigation-schedule/${missedSlot.id}/reschedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheduled_date: rescheduleDate,
          scheduled_time: rescheduleTime || "06:00",
          notes: `Rescheduled from session #${missedSlot.id}`,
        }),
        cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        setSuccess("Irrigation session rescheduled.");
        setShowMissedModal(false);
        if (selectedFarmId) {
          await loadExistingSchedule(selectedFarmId);
          await loadOverdueSchedules(selectedFarmId);
          await loadPerformanceStats(selectedFarmId);
        }
      } else {
        setError(j.error || "Failed to reschedule session.");
      }
    } catch {
      setError("Failed to reschedule session.");
    } finally {
      setMissedLoading(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────

  return (
    <SessionGuard>
      <AppShell title="Multi-Factor Irrigation Assessment">
        <div className="space-y-6">
          {/* Header */}
          <div className="card rounded-2xl p-6 border-[var(--forest)]">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-black text-[var(--forest)]">
                  Multi-Factor Irrigation Assessment
                </h1>
                <p className="mt-1 text-sm text-[var(--ink)]/70">
                  Soil, crop, weather and water-availability based decision support
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold border ${mlServiceStatus.ok ? "bg-green-100 text-green-800 border-green-200" : "bg-amber-100 text-amber-800 border-amber-200"}`}>
                  <Cpu className="h-3.5 w-3.5" />
                  {mlServiceStatus.ok ? "ML Model Ready" : "ML Service Offline"}
                </span>
                {!mlServiceStatus.ok && (
                  <button
                    type="button"
                    onClick={() => void checkMlServiceHealth()}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--forest)]/20 px-2.5 py-1 text-xs font-semibold text-[var(--forest)] hover:bg-[var(--cream)]"
                  >
                    <RefreshCw className="h-3 w-3" /> Retry
                  </button>
                )}
                <select
                  value={lang}
                  onChange={(e) => setLang(e.target.value as Lang)}
                  className="field text-sm"
                  aria-label={t.common.language}
                >
                  <option value="en">English</option>
                  <option value="kn">ಕನ್ನಡ</option>
                  <option value="hi">हिन्दी</option>
                </select>
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              {error}
            </div>
          )}
          {success && (
            <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
              {success}
            </div>
          )}

          {/* Farm Selection */}
          <FarmSelector
            farms={farms}
            selectedFarmId={selectedFarmId}
            onSelect={(id) => handleSelectFarm(id)}
          />

          {/* Assessment Form */}
          <form onSubmit={(e) => { e.preventDefault(); void runAssessment(); }} className="space-y-6">

            {/* Farm & Crop Information */}
            <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--obsidian-card-hi)] p-5">
              <div className="flex items-center gap-2 mb-4">
                <Users className="h-5 w-5 text-[var(--forest)]" />
                <h3 className="font-bold text-[var(--forest)]">Farm & Crop Information</h3>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
                {[
                  ["Farm Name", primary?.farm_name ?? (inputs.farm_name || "—")],
                  ["Crop", primary?.crop_name ?? (inputs.crop_name || "—")],
                  ["Growth Stage", primary?.growth_stage ?? (inputs.growth_stage || "—")],
                  ["Soil Type", primary?.soil_type ?? (inputs.soil_type || "—")],
                  [
                    "Field Area",
                    primary?.farm_area != null
                      ? `${primary.farm_area} ${primary.area_unit ?? ""}`.trim()
                      : inputs.farm_area
                        ? `${inputs.farm_area} ${inputs.area_unit ?? ""}`.trim()
                        : "—",
                  ],
                  ["Location", primary?.location ?? (inputs.location || "—")],
                ].map(([label, value], i) => (
                  <div key={i} className="rounded-lg border border-[var(--forest)]/10 p-3 bg-[var(--cream)]/20">
                    <div className="text-xs font-bold uppercase text-[var(--ink)]/75">{label}</div>
                    <div className="font-bold text-[var(--ink)] mt-1">{value}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* Soil Conditions */}
            <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--obsidian-card-hi)] p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Droplet className="h-5 w-5 text-[var(--forest)]" />
                  <h3 className="font-bold text-[var(--forest)]">Soil Conditions</h3>
                </div>
                {sensorLoading && <span className="text-xs text-[var(--ink)]/50">Loading sensor data…</span>}
                {!sensorLoading && sensorData && (
                  <span className="text-xs text-[var(--forest)]/70 font-bold">
                    Latest: {new Date(sensorData.recorded_at).toLocaleString()}
                  </span>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {[
                  { label: "Soil Moisture", key: "soil_moisture", unit: "%", value: inputs.soil_moisture },
                  { label: "Soil Temperature", key: "soil_temperature", unit: "°C", value: inputs.soil_temperature },
                  { label: "Soil pH", key: "soil_ph", unit: "pH", value: inputs.soil_ph },
                  { label: "Soil EC", key: "soil_ec", unit: "dS/m", value: inputs.soil_ec },
                  { label: "Nitrogen", key: "soil_nitrogen", unit: "mg/kg", value: inputs.soil_nitrogen },
                  { label: "Phosphorus", key: "soil_phosphorus", unit: "mg/kg", value: inputs.soil_phosphorus },
                  { label: "Potassium", key: "soil_potassium", unit: "mg/kg", value: inputs.soil_potassium },
                  { label: "Organic Matter", key: "soil_organic_matter", unit: "%", value: inputs.soil_organic_matter },
                  { label: "Soil Depth", key: "soil_depth_cm", unit: "cm", value: inputs.soil_depth_cm },
                  { label: "Field Capacity", key: "field_capacity_pct", unit: "%", value: inputs.field_capacity_pct },
                  { label: "Wilting Point", key: "permanent_wilting_point_pct", unit: "%", value: inputs.permanent_wilting_point_pct },
                ].map((field) => {
                  const v = field.value != null ? String(field.value) : "";
                  return (
                    <div key={field.label} className="flex flex-col gap-1">
                      <label className="text-xs text-[var(--ink)]/70">{field.label}</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={v}
                          onChange={(e) => setField(field.key, e.target.value)}
                          className="field w-full rounded-lg border border-[var(--forest)]/20 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--forest)]"
                        />
                        <span className="text-[10px] text-[var(--ink)]/50">{field.unit}</span>
                      </div>
                      {sensorData && field.key === "soil_moisture" && sensorData.moisture != null && (
                        <p className="text-[10px] text-[var(--forest)]/70 font-medium">From latest sensor reading</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Weather Conditions */}
            <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--obsidian-card-hi)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2">
                  <Cloud className="h-5 w-5 text-[var(--forest)]" />
                  <h3 className="font-bold text-[var(--forest)]">Weather Conditions</h3>
                </div>
                <div className="flex items-center gap-2">
                  {weatherLoading ? (
                    <Loader2 className="h-4 w-4 text-[var(--forest)] animate-spin" />
                  ) : weatherData && weatherData.source ? (
                    <div className="flex items-center gap-1 text-[10px] font-bold text-[var(--forest)]/70">
                      <Sun className="h-3 w-3" />
                      {weatherData.source} · {toLocalDateString(weatherData.fetched_at)}
                    </div>
                  ) : (
                    <span className="text-xs text-[var(--ink)]/50">Select a farm with a location to auto-load weather.</span>
                  )}
                  {primary && (
                    <button
                      type="button"
                      onClick={() => void fetchWeatherForFarm(primary)}
                      disabled={weatherLoading}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--forest)]/20 px-2.5 py-1 text-xs font-semibold text-[var(--forest)] hover:bg-[var(--cream)]"
                    >
                      <RefreshCw className="h-3 w-3" /> Refresh
                    </button>
                  )}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7">
                {[
                  { label: "Air Temperature", key: "air_temperature" as const, unit: "°C" },
                  { label: "Humidity", key: "air_humidity" as const, unit: "%" },
                  { label: "Wind Speed", key: "wind_speed" as const, unit: "m/s" },
                  { label: "Rain Today", key: "rainfall_today" as const, unit: "mm" },
                  { label: "Forecast Rain 24h", key: "forecast_rainfall_24h" as const, unit: "mm" },
                  { label: "Forecast Temp", key: "forecast_temperature" as const, unit: "°C" },
                  { label: "ET₀", key: "et0_mm" as const, unit: "mm/day" },
                ].map((f) => {
                  const raw = weatherData?.[f.key] ?? inputs[f.key];
                  const numVal = raw !== "" && raw != null ? Number(raw) : NaN;
                  const hasValue = Number.isFinite(numVal);
                  return (
                    <div key={f.key} className="rounded-lg border border-[var(--forest)]/10 p-3 flex flex-col justify-between bg-[var(--cream)]/20">
                      <div className="text-xs font-bold uppercase text-[var(--ink)]/75">{f.label}</div>
                      <div className={`font-bold mt-1 ${hasValue ? "text-[var(--ink)]" : "text-[var(--ink)]/65"}`}>
                        {hasValue ? `${numVal.toFixed(1)} ${f.unit}` : "—"}
                      </div>
                    </div>
                  );
                })}
              </div>
              {weatherError && (
                <div className="mt-3 p-3 rounded-lg border border-amber-100 bg-amber-50">
                  <p className="text-xs text-amber-800">{weatherError}</p>
                </div>
              )}
            </section>

            {/* Last Irrigation Details */}
            <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--obsidian-card-hi)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2">
                  <Clock className="h-5 w-5 text-[var(--forest)]" />
                  <h3 className="font-bold text-[var(--forest)]">Last Irrigation Details</h3>
                </div>
                <div className="flex items-center gap-2">
                  {irrigationHistory?.source === "system_generated" && (
                    <span className="text-[10px] font-bold uppercase rounded-full px-2 py-1 bg-amber-100 text-amber-800 border border-amber-200">Demo Data</span>
                  )}
                  {irrigationHistory?.source === "farmer_entered" && (
                    <span className="text-[10px] font-bold uppercase rounded-full px-2 py-1 bg-green-100 text-green-800 border border-green-200">Saved</span>
                  )}
                </div>
              </div>

              {irrigationHistory && (
                <div className="mb-4 rounded-lg border border-[var(--forest)]/15 bg-[var(--cream)]/30 p-3 text-xs text-[var(--ink)]/80 flex flex-wrap gap-4">
                  <span><b>Saved Last Irrigation:</b> {irrigationHistory.not_irrigated_yet ? "Not irrigated yet" : `${irrigationHistory.last_irrigation_date ?? "—"} ${irrigationHistory.last_irrigation_time ?? ""}`}</span>
                  {!irrigationHistory.not_irrigated_yet && irrigationHistory.elapsed_hours_since_last_irrigation != null && (
                    <span><b>Elapsed:</b> {irrigationHistory.elapsed_hours_since_last_irrigation.toFixed(1)} hrs ({(irrigationHistory.elapsed_hours_since_last_irrigation / 24).toFixed(1)} days)</span>
                  )}
                  {!irrigationHistory.not_irrigated_yet && irrigationHistory.last_irrigation_quantity_l != null && (
                    <span><b>Water Applied:</b> {Math.round(irrigationHistory.last_irrigation_quantity_l).toLocaleString("en-IN")} L</span>
                  )}
                  {!irrigationHistory.not_irrigated_yet && irrigationHistory.last_irrigation_quantity_mm != null && (
                    <span><b>Depth:</b> {irrigationHistory.last_irrigation_quantity_mm.toFixed(1)} mm</span>
                  )}
                </div>
              )}

              <label className="flex items-center gap-2 text-sm text-[var(--ink)] mb-4">
                <input
                  type="checkbox"
                  checked={historyForm.not_irrigated_yet}
                  onChange={(e) => setHistoryForm((p) => ({ ...p, not_irrigated_yet: e.target.checked }))}
                />
                I have not irrigated this farm yet.
              </label>

              {!historyForm.not_irrigated_yet && (
                <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                  <label className="text-xs text-[var(--ink)]/70">Last Irrigation Date
                    <input type="date" className="field mt-1 w-full" value={historyForm.last_irrigation_date} onChange={(e)=>setHistoryForm(p=>({...p,last_irrigation_date:e.target.value}))} />
                  </label>
                  <label className="text-xs text-[var(--ink)]/70">Start Time
                    <input type="time" className="field mt-1 w-full" value={historyForm.last_irrigation_start_time} onChange={(e)=>setHistoryForm(p=>({...p,last_irrigation_start_time:e.target.value}))} />
                  </label>
                  <label className="text-xs text-[var(--ink)]/70">Duration (minutes)
                    <input type="number" min="0" className="field mt-1 w-full" value={historyForm.duration_min} onChange={(e)=>setHistoryForm(p=>({...p,duration_min:e.target.value}))} />
                  </label>
                  <label className="text-xs text-[var(--ink)]/70">Water Quantity Applied (litres)
                    <input type="number" min="0" step="1" className="field mt-1 w-full" value={historyForm.water_quantity_l} onChange={(e)=>setHistoryForm(p=>({...p,water_quantity_l:e.target.value}))} />
                  </label>
                  <label className="text-xs text-[var(--ink)]/70">Water Depth (mm, optional)
                    <input type="number" min="0" step="0.1" className="field mt-1 w-full" value={historyForm.water_volume_mm} onChange={(e)=>setHistoryForm(p=>({...p,water_volume_mm:e.target.value}))} />
                  </label>
                  <label className="text-xs text-[var(--ink)]/70">Irrigation Method
                    <select className="field mt-1 w-full" value={historyForm.irrigation_method} onChange={(e)=>setHistoryForm(p=>({...p,irrigation_method:e.target.value}))}>
                      <option value="">Select</option>
                      {["Drip","Sprinkler","Surface","Flood","Manual","Furrow","Basin","Other"].map(m=><option key={m} value={m.toLowerCase()}>{m}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-[var(--ink)]/70">Irrigation Type
                    <select className="field mt-1 w-full" value={historyForm.irrigation_type} onChange={(e)=>setHistoryForm(p=>({...p,irrigation_type:e.target.value}))}>
                      <option value="">Select</option>
                      {["Regular","Supplemental","Deficit","Pre-sowing","Flush","Emergency","Other"].map(m=><option key={m} value={m.toLowerCase()}>{m}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-[var(--ink)]/70">Irrigation Status
                    <select className="field mt-1 w-full" value={historyForm.status} onChange={(e)=>setHistoryForm(p=>({...p,status:e.target.value}))}>
                      <option value="completed">Completed</option>
                      <option value="skipped">Skipped</option>
                    </select>
                  </label>
                  <label className="text-xs text-[var(--ink)]/70 sm:col-span-2 md:col-span-3 lg:col-span-4">Optional Notes
                    <textarea className="field mt-1 w-full" rows={2} value={historyForm.notes} onChange={(e)=>setHistoryForm(p=>({...p,notes:e.target.value}))} />
                  </label>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button type="button" onClick={()=>void saveIrrigationHistory("create")} disabled={historySaving || !selectedFarmId} className="inline-flex items-center gap-2 rounded-lg bg-[var(--forest)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                  {historySaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Save Last Irrigation
                </button>
                {historyForm.id != null && (
                  <button type="button" onClick={()=>void saveIrrigationHistory("update")} disabled={historySaving || !selectedFarmId} className="inline-flex items-center gap-2 rounded-lg border border-[var(--forest)] px-4 py-2 text-sm font-bold text-[var(--forest)] hover:bg-[var(--cream)] disabled:opacity-50">
                    Update Existing Record
                  </button>
                )}
              </div>
            </section>

            {/* Water Availability */}
            <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--obsidian-card-hi)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2">
                  <Zap className="h-5 w-5 text-[var(--forest)]" />
                  <h3 className="font-bold text-[var(--forest)]">Water Availability</h3>
                </div>
                <div className="flex items-center gap-2">
                  {waterExists && <span className="text-[10px] font-bold uppercase rounded-full px-2 py-1 bg-green-100 text-green-800 border border-green-200">Saved</span>}
                  {waterLoading ? <Loader2 className="h-4 w-4 text-[var(--forest)] animate-spin" /> : null}
                </div>
              </div>

              {waterAvailability && (
                <div className="mb-4 rounded-lg border border-[var(--forest)]/15 bg-[var(--cream)]/30 p-3 text-xs text-[var(--ink)]/80 flex flex-wrap gap-4">
                  <span><b>Source:</b> {waterAvailability.water_source || "—"}</span>
                  <span><b>Available Water:</b> {waterAvailability.available_water_qty != null ? `${waterAvailability.available_water_qty.toLocaleString("en-IN")} L` : "—"}</span>
                  <span><b>Tank Availability:</b> {waterAvailability.water_availability_percentage != null ? `${waterAvailability.water_availability_percentage.toFixed(1)}%` : "—"}</span>
                  <span><b>System:</b> {waterAvailability.irrigation_system_type || "—"} {waterAvailability.irrigation_efficiency != null ? `(${waterAvailability.irrigation_efficiency}% eff.)` : ""}</span>
                  <span><b>Flow:</b> {waterAvailability.water_flow_rate_lpm != null ? `${waterAvailability.water_flow_rate_lpm} L/min` : "—"}</span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                <label className="text-xs text-[var(--ink)]/70">Water Source
                  <select className="field mt-1 w-full" value={waterForm.water_source} onChange={(e)=>setWaterForm(p=>({...p,water_source:e.target.value}))}>
                    <option value="">Select</option>
                    {[
                      ["borewell", "Borewell"],
                      ["open_well", "Open well"],
                      ["pond", "Pond"],
                      ["river", "River"],
                      ["canal", "Canal"],
                      ["rainwater_harvesting", "Rainwater harvesting"],
                      ["storage_tank", "Storage tank"],
                      ["other", "Other"],
                    ].map(([val, label])=><option key={val} value={val}>{label}</option>)}
                    {waterForm.water_source && !["borewell","open_well","pond","river","canal","rainwater_harvesting","storage_tank","other"].includes(waterForm.water_source) && (
                      <option value={waterForm.water_source}>{waterForm.water_source}</option>
                    )}
                  </select>
                </label>
                <label className="text-xs text-[var(--ink)]/70">Available Water (L)
                  <input type="number" min="0" className="field mt-1 w-full" value={waterForm.available_water_qty} onChange={(e)=>setWaterForm(p=>({...p,available_water_qty:e.target.value}))} />
                </label>
                <label className="text-xs text-[var(--ink)]/70">Storage Capacity (L)
                  <input type="number" min="0" className="field mt-1 w-full" value={waterForm.water_storage_capacity} onChange={(e)=>setWaterForm(p=>({...p,water_storage_capacity:e.target.value}))} />
                </label>
                <label className="text-xs text-[var(--ink)]/70">Current Tank Water Level (L)
                  <input type="number" min="0" className="field mt-1 w-full" value={waterForm.tank_water_level} onChange={(e)=>setWaterForm(p=>({...p,tank_water_level:e.target.value}))} />
                </label>
                <label className="text-xs text-[var(--ink)]/70">Daily Water Supply (L)
                  <input type="number" min="0" className="field mt-1 w-full" value={waterForm.daily_water_supply_l} onChange={(e)=>setWaterForm(p=>({...p,daily_water_supply_l:e.target.value}))} />
                </label>
                <label className="text-xs text-[var(--ink)]/70">Irrigation System
                  <select className="field mt-1 w-full" value={waterForm.irrigation_system_type} onChange={(e)=>setWaterForm(p=>({...p,irrigation_system_type:e.target.value}))}>
                    <option value="">Select</option>
                    {[
                      ["drip", "Drip"],
                      ["sprinkler", "Sprinkler"],
                      ["surface", "Surface"],
                      ["flood", "Flood"],
                      ["manual", "Manual"],
                      ["furrow", "Furrow"],
                      ["basin", "Basin"],
                      ["other", "Other"],
                    ].map(([val, label])=><option key={val} value={val}>{label}</option>)}
                  </select>
                </label>
                <label className="text-xs text-[var(--ink)]/70">Irrigation Efficiency (%)
                  <input type="number" min="0" max="100" className="field mt-1 w-full" value={waterForm.irrigation_efficiency} onChange={(e)=>setWaterForm(p=>({...p,irrigation_efficiency:e.target.value}))} />
                </label>
                <label className="text-xs text-[var(--ink)]/70">Application Rate (mm/hour)
                  <input type="number" min="0" step="0.1" className="field mt-1 w-full" value={waterForm.water_application_rate_mm_h} onChange={(e)=>setWaterForm(p=>({...p,water_application_rate_mm_h:e.target.value}))} />
                </label>
                <label className="text-xs text-[var(--ink)]/70">Pump Capacity (HP)
                  <input type="number" min="0" step="0.1" className="field mt-1 w-full" value={waterForm.pump_capacity_hp} onChange={(e)=>setWaterForm(p=>({...p,pump_capacity_hp:e.target.value}))} />
                </label>
                <label className="text-xs text-[var(--ink)]/70">Water Flow Rate (L/min)
                  <input type="number" min="0" step="0.1" className="field mt-1 w-full" value={waterForm.water_flow_rate_lpm} onChange={(e)=>setWaterForm(p=>({...p,water_flow_rate_lpm:e.target.value}))} />
                </label>
                <label className="text-xs text-[var(--ink)]/70">Available Pumping Hours / Day
                  <input type="number" min="0" max="24" step="0.5" className="field mt-1 w-full" value={waterForm.available_pumping_hours_per_day} onChange={(e)=>setWaterForm(p=>({...p,available_pumping_hours_per_day:e.target.value}))} />
                </label>
                <div className="rounded-lg border border-[var(--forest)]/10 p-3">
                  <div className="text-xs font-bold uppercase text-[var(--ink)]/75">Tank Availability (%)</div>
                  <div className="font-bold text-[var(--ink)]">
                    {(() => {
                      if (waterForm.tank_water_level === "" || waterForm.water_storage_capacity === "") return "—";
                      const lvl = Number(waterForm.tank_water_level);
                      const cap = Number(waterForm.water_storage_capacity);
                      if (!Number.isFinite(lvl) || !Number.isFinite(cap) || cap <= 0) return "—";
                      return `${Math.min(100, Math.max(0, (lvl / cap) * 100)).toFixed(1)}%`;
                    })()}
                  </div>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                {!waterExists ? (
                  <button type="button" onClick={()=>void saveWaterAvailability("save")} disabled={waterLoading || !selectedFarmId} className="inline-flex items-center gap-2 rounded-lg bg-[var(--forest)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                    {waterLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Save Water Availability
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={()=>void saveWaterAvailability("save")} disabled={waterLoading || !selectedFarmId} className="inline-flex items-center gap-2 rounded-lg bg-[var(--forest)] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                      {waterLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                      Save
                    </button>
                    <button type="button" onClick={()=>void saveWaterAvailability("update")} disabled={waterLoading || !selectedFarmId} className="inline-flex items-center gap-2 rounded-lg border border-[var(--forest)] px-4 py-2 text-sm font-bold text-[var(--forest)] hover:bg-[var(--cream)] disabled:opacity-50">
                      Update Water Availability
                    </button>
                  </>
                )}
                {!waterAvailability && <span className="text-xs text-[var(--ink)]/60">No saved water availability for this farm yet.</span>}
              </div>
            </section>

            {/* Analyze Button */}
            <div className="flex justify-center">
              <button
                type="submit"
                disabled={assessing || !selectedFarmId}
                className={`inline-flex items-center justify-center gap-2 rounded-xl px-8 py-3 text-base font-bold shadow transition-all ${assessing || !selectedFarmId ? "opacity-50 cursor-not-allowed" : "bg-[var(--forest)] text-white hover:brightness-110"}`}
              >
                {assessing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Activity className="h-5 w-5" />}
                {assessing ? "Analyzing…" : "Analyze Irrigation Requirements"}
              </button>
            </div>
          </form>

              {/* Results */}
              {result && (
    <section className="space-y-6">
      {/* ML Service Status Indicator */}
      {!mlServiceStatus.ok && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-700 flex-shrink-0" />
            <div>
              <div className="text-xs font-bold text-red-700 uppercase">ML Service Unavailable</div>
              <div className="text-sm text-[var(--ink)]/70">
                {mlServiceStatus.error || "Could not reach the ML prediction service. Start the FastAPI service at http://127.0.0.1:8000 and retry the assessment."}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Assessment Result Card */}
      <section className={`rounded-2xl border-2 p-6 shadow-lg mb-6 ${decisionColor(result.decision)}`}>
        <div className="flex items-start justify-between gap-4 mb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <h2 className={`text-2xl font-black ${result.decision === "no_action" || result.decision === "excess_moisture" || result.decision === "insufficient_data" ? "text-[var(--ink)]" : ""}`}>
                {decisionLabel(result.decision)}
              </h2>
              {result.ml?.confidence != null && (
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold border ${priorityColor(result.priority ?? "none")}`}>
                  ML Confidence: {(result.ml.confidence * 100).toFixed(0)}%
                </span>
              )}
            </div>
            <p className={`mt-1 text-sm ${result.decision === "no_action" || result.decision === "excess_moisture" || result.decision === "insufficient_data" ? "text-[var(--ink)]/80" : "opacity-90"}`}>
              {result.summary}
            </p>
            <div className="mt-3 flex items-center gap-3 text-xs text-[var(--ink)]/60">
              <span>Assessed: {new Date(result.computed_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</span>
              <span>•</span>
              <span>Next check: {toLocalDateString(result.next_check)}</span>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${priorityColor(result.priority ?? "none")}`}>
              {result.priority ?? "—"}
            </span>
          </div>
        </div>

        {/* ML Model Details */}
        <div className="mt-4 rounded-lg border p-4 bg-[var(--obsidian-card-hi)]">
          <div className="flex items-start gap-3">
            <div className="flex-shrink-0 h-8 w-8 rounded-full bg-blue-100 flex items-center justify-center">
              <Cpu className="h-4 w-4 text-blue-700" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold text-[var(--ink)]/70 uppercase">
                ML Prediction ({result.ml?.classifier ?? "LightGBM"} + {result.ml?.regressor ?? "Extra Trees"})
              </div>
              <div className="text-sm font-semibold mt-0.5">{result.ml?.prediction_source ?? "—"}</div>
              {result.ml?.ok && (
                <div className="mt-2 grid gap-2 sm:grid-cols-3 text-xs">
                  <div className="rounded border p-2 bg-[var(--cream)]/30">
                    <span className="text-[var(--ink)]/60">Probability:</span>{" "}
                    <b>{result.ml.irrigation_probability_pct != null ? `${result.ml.irrigation_probability_pct.toFixed(1)}%` : (result.ml.confidence != null ? `${(result.ml.confidence * 100).toFixed(1)}%` : "—")}</b>
                    {result.ml.threshold != null ? ` (threshold ${(result.ml.threshold * 100).toFixed(0)}%)` : ""}
                  </div>
                  <div className="rounded border p-2 bg-[var(--cream)]/30">
                    <span className="text-[var(--ink)]/60">Regressor Amount:</span>{" "}
                    <b>{result.ml.irrigation_amount_mm != null ? `${result.ml.irrigation_amount_mm.toFixed(1)} mm` : "—"}</b>
                  </div>
                  <div className="rounded border p-2 bg-[var(--cream)]/30">
                    <span className="text-[var(--ink)]/60">Estimated Volume:</span>{" "}
                    <b>{result.ml.water_litres != null ? `${Math.round(result.ml.water_litres).toLocaleString("en-IN")} L` : "—"}</b>
                  </div>
                </div>
              )}
              {result.ml?.warnings && result.ml.warnings.length > 0 && (
                <ul className="mt-2 list-disc list-inside text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 space-y-0.5">
                  {result.ml.warnings.map((w, idx) => <li key={idx}>{w}</li>)}
                </ul>
              )}
              {result.ml?.note && (
                <p className="mt-1.5 text-[11px] text-[var(--ink)]/55">{result.ml.note}</p>
              )}
              {result.ml?.ok === false && (
                <div className="text-xs text-red-700 mt-1">
                  {result.ml.error || "ML service unavailable."}
                  {result.ml.core_missing && result.ml.core_missing.length > 0 && (
                    <span className="block mt-1 font-semibold">Missing required fields: {result.ml.core_missing.join(", ")}</span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Water Balance Summary */}
        {result.water && (
          <section className="mt-6 rounded-xl border bg-[var(--obsidian-card-hi)] p-5">
            <div className="flex items-start gap-3 mb-4">
              <div className="flex-shrink-0 h-9 w-9 rounded-full bg-blue-100 flex items-center justify-center">
                <Droplet className="h-5 w-5 text-blue-700" />
              </div>
              <div>
                <h4 className="font-bold text-lg text-[var(--ink)]">Water Balance</h4>
                <p className="text-sm text-[var(--ink)]/60">
                  How much water your crop needs vs what is available vs what is scheduled.
                </p>
              </div>
            </div>

            {/* Water balance cards grid */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mb-4">
              {result.water.total_crop_water_requirement_mm != null && (
                <div className="rounded-lg border p-3 bg-[var(--cream)]/30">
                  <div className="text-xs font-bold text-[var(--ink)]/70 uppercase">Total Crop Water Need</div>
                  <div className="text-xl font-black">{result.water.total_crop_water_requirement_mm.toFixed(1)} mm</div>
                  <div className="text-xs text-[var(--ink)]/50 mt-1">{result.water.total_crop_water_requirement_basis ?? ""}</div>
                </div>
              )}
              <div className="rounded-lg border p-3 bg-[var(--cream)]/30">
                <div className="text-xs font-bold text-[var(--ink)]/70 uppercase">Effective Rainfall</div>
                <div className="text-xl font-black">{fmtNum(result.water.effective_rainfall_mm ?? 0, 1)} mm</div>
                <div className="text-xs text-[var(--ink)]/50 mt-1">Rain that contributes to crop water need</div>
              </div>
              <div className="rounded-lg border p-3 bg-[var(--cream)]/30">
                <div className="text-xs font-bold text-[var(--ink)]/70 uppercase">Available Soil Water</div>
                <div className="text-xl font-black">{fmtNum(result.water.existing_soil_water_mm ?? 0, 1)} mm</div>
                <div className="text-xs text-[var(--ink)]/50 mt-1">{result.water.existing_soil_water_basis ?? "estimated"}</div>
              </div>
              {result.water.net_irrigation_requirement_mm != null && (
                <div className="rounded-lg border p-3 bg-[var(--cream)]/30">
                  <div className="text-xs font-bold text-[var(--ink)]/70 uppercase">Net Irrigation Need</div>
                  <div className="text-xl font-black text-red-700">{result.water.net_irrigation_requirement_mm.toFixed(1)} mm</div>
                  <div className="text-xs text-[var(--ink)]/50 mt-1">Total − rain − soil water</div>
                </div>
              )}
            </div>

            {/* Recommended vs Available vs Scheduled */}
            <div className="grid gap-3 sm:grid-cols-3 mb-4">
              <div className="rounded-lg border p-3 bg-blue-50">
                <div className="text-xs font-bold text-blue-700 uppercase">Recommended</div>
                <div className="text-xl font-black text-blue-700">
                  {result.water.recommended_mm?.toFixed(1) ?? "—"} mm
                </div>
                <div className="text-[10px] text-blue-600 mt-1">
                  {result.water.recommended_litres?.toLocaleString("en-IN") ?? "—"} L
                </div>
                <div className="text-[10px] text-[var(--ink)]/50 mt-1">{result.water.basis}</div>
              </div>
              <div className="rounded-lg border p-3 bg-emerald-50">
                <div className="text-xs font-bold text-emerald-700 uppercase">Available Water</div>
                <div className="text-xl font-black text-emerald-700">
                  {result.water.actual_available_water_litres != null
                    ? result.water.actual_available_water_litres.toLocaleString("en-IN") + " L"
                    : "—"}
                </div>
                <div className="text-[10px] text-emerald-600 mt-1">
                  Min of available / tank / daily supply
                </div>
              </div>
              <div className="rounded-lg border p-3 bg-orange-50">
                <div className="text-xs font-bold text-orange-700 uppercase">Scheduled</div>
                <div className="text-xl font-black text-orange-700">
                  {result.water.scheduled_litres != null
                    ? result.water.scheduled_litres.toLocaleString("en-IN") + " L"
                    : "—"}
                </div>
                <div className="text-[10px] text-orange-600 mt-1">
                  Min of recommended vs available
                </div>
              </div>
            </div>

            {/* Water Deficit */}
            {result.water.water_deficit_litres != null && result.water.water_deficit_litres > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4">
                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 h-5 w-5 rounded-full bg-red-100 flex items-center justify-center mt-0.5">
                    <AlertTriangle className="h-3 w-3 text-red-700" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-red-800">Water Deficit</div>
                    <div className="text-lg font-black text-red-700 mt-0.5">
                      {result.water.water_deficit_litres.toLocaleString("en-IN")} L
                      ({result.water.water_deficit_mm?.toFixed(1) ?? "—"} mm)
                    </div>
                    <div className="text-sm text-[var(--ink)]/60 mt-1">
                      Remaining water not covered by available supply.
                    </div>
                  </div>
                </div>
              </div>
            )}
            {result.water.water_deficit_litres != null && result.water.water_deficit_litres === 0 && (
              <div className="rounded-lg border border-green-200 bg-green-50 p-4">
                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 h-5 w-5 rounded-full bg-green-100 flex items-center justify-center mt-0.5">
                    <CheckCircle2 className="h-3 w-3 text-green-700" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-green-800">Water Requirement Fully Covered</div>
                    <div className="text-lg font-black text-green-700 mt-0.5">
                      Available water meets the recommended requirement.
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Assessment Factors */}
        <div className="mt-6">
          <h4 className="font-bold text-[var(--forest)] mb-3">Assessment Factors</h4>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {result.reasons.map((r, i) => (
              <div key={r.key} className="rounded-lg border p-4 bg-[var(--obsidian-card-hi)]">
                <div className="flex items-start justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${r.color === "red" ? "bg-red-100 text-red-800 border-red-200" : r.color === "amber" ? "bg-amber-100 text-amber-800 border-amber-200" : r.color === "green" ? "bg-green-100 text-green-800 border-green-200" : "bg-gray-100 text-gray-600 border-gray-200"}`}>
                      {r.color}
                    </span>
                    <span className="text-xs font-bold text-[var(--ink)]/70 uppercase">{r.title}</span>
                  </div>
                  <span className="text-[10px] text-[var(--ink)]/50">{r.color}</span>
                </div>
                <div className="text-sm text-[var(--ink)] mb-1">{r.relevance}</div>
                {r.value != null && (
                  <div className="flex items-baseline gap-1">
                    <span className="font-bold text-lg">{r.value}</span>
                    <span className="text-xs text-[var(--ink)]/50">{r.unit ?? ""}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>
    </section>
  )}

              {/* Feature 4: Detailed Irrigation Explanation */}
              {result?.explanation && (
                <section className="rounded-xl border border-[var(--forest)]/15 bg-[var(--obsidian-card-hi)] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Bot className="h-5 w-5 text-[var(--forest)]" />
                      <h3 className="text-lg font-black text-[var(--forest)]">{ui.explanation.title}</h3>
                    </div>
                  </div>
                  <SarvamTranslateBar
                    defaultVoiceLang={lang}
                    sourceText={[
                      `${result.headline}. ${result.summary}`,
                      result.explanation.why_decision,
                      result.explanation.soil_condition,
                      result.explanation.crop_requirement,
                      result.explanation.weather_summary,
                      result.explanation.rain_forecast_note,
                      result.explanation.available_water_summary,
                      result.explanation.recommended_quantity_summary,
                      result.explanation.deficit_summary,
                      ...(result.explanation.next_steps || []),
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  />
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                    <div className="rounded-lg border border-[var(--forest)]/10 bg-[var(--cream)]/25 p-3">
                      <div className="text-xs font-bold text-[var(--forest)] uppercase">{ui.explanation.whyHeading}</div>
                      <p className="mt-1 text-[var(--ink)]/85">{result.explanation.why_decision}</p>
                    </div>
                    <div className="rounded-lg border border-[var(--forest)]/10 bg-[var(--cream)]/25 p-3">
                      <div className="text-xs font-bold text-[var(--forest)] uppercase">{ui.explanation.soilHeading}</div>
                      <p className="mt-1 text-[var(--ink)]/85">{result.explanation.soil_condition}</p>
                    </div>
                    <div className="rounded-lg border border-[var(--forest)]/10 bg-[var(--cream)]/25 p-3">
                      <div className="text-xs font-bold text-[var(--forest)] uppercase">{ui.explanation.cropHeading}</div>
                      <p className="mt-1 text-[var(--ink)]/85">{result.explanation.crop_requirement}</p>
                    </div>
                    <div className="rounded-lg border border-[var(--forest)]/10 bg-[var(--cream)]/25 p-3">
                      <div className="text-xs font-bold text-[var(--forest)] uppercase">{ui.explanation.weatherHeading}</div>
                      <p className="mt-1 text-[var(--ink)]/85">{result.explanation.weather_summary}</p>
                      <p className="mt-1 text-xs text-blue-800 font-semibold">{result.explanation.rain_forecast_note}</p>
                    </div>
                    <div className="rounded-lg border border-[var(--forest)]/10 bg-[var(--cream)]/25 p-3">
                      <div className="text-xs font-bold text-[var(--forest)] uppercase">{ui.explanation.availableHeading}</div>
                      <p className="mt-1 text-[var(--ink)]/85">{result.explanation.available_water_summary}</p>
                    </div>
                    <div className="rounded-lg border border-[var(--forest)]/10 bg-[var(--cream)]/25 p-3">
                      <div className="text-xs font-bold text-[var(--forest)] uppercase">{ui.explanation.recommendedHeading}</div>
                      <p className="mt-1 text-[var(--ink)]/85">{result.explanation.recommended_quantity_summary}</p>
                      <div className="mt-2 text-xs font-bold text-[var(--forest)] uppercase">{ui.explanation.deficitHeading}</div>
                      <p className="mt-0.5 text-xs text-[var(--ink)]/80">{result.explanation.deficit_summary}</p>
                    </div>
                  </div>
                  {result.explanation.next_steps?.length > 0 && (
                    <div className="rounded-lg border border-[var(--leaf)]/30 bg-[var(--leaf-light)]/50 p-3">
                      <div className="text-xs font-bold text-[var(--forest)] uppercase mb-1">{ui.explanation.nextStepsHeading}</div>
                      <ul className="list-disc list-inside text-sm text-[var(--ink)]/85 space-y-0.5">
                        {result.explanation.next_steps.map((step, i) => <li key={i}>{step}</li>)}
                      </ul>
                    </div>
                  )}
                </section>
              )}

              {/* Generate Schedule */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button type="button" onClick={()=>void generateSchedule()} disabled={schedLoading || !selectedFarmId} className="inline-flex items-center gap-2 rounded-xl bg-[var(--forest)] px-6 py-3 text-sm font-bold text-white disabled:opacity-50 shadow">
                  {schedLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                  {ui.timetable.generateBtn}
                </button>
                {!result && <span className="text-xs text-[var(--ink)]/60">Run assessment first to generate a schedule.</span>}
              </div>

              {/* Feature 3: Rain-Aware Irrigation Adjustment Banner */}
              {schedResult?.rain_adjustment && (
                <div className={`rounded-xl border p-4 ${
                  schedResult.rain_adjustment.action === "postpone"
                    ? "border-blue-200 bg-blue-50 text-blue-900"
                    : schedResult.rain_adjustment.action === "reduce"
                      ? "border-amber-200 bg-amber-50 text-amber-900"
                      : "border-emerald-200 bg-emerald-50 text-emerald-900"
                }`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2 font-bold text-sm">
                      <Cloud className="h-4 w-4 shrink-0" />
                      <span>{ui.rain.title}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                      <span className="rounded-full bg-[var(--obsidian-card-hi)]/80 px-2.5 py-0.5 border border-current/20">
                        {ui.rain.forecastLabel}: {schedResult.rain_adjustment.forecastRainMm} mm
                      </span>
                      <span className="rounded-full bg-[var(--obsidian-card-hi)]/80 px-2.5 py-0.5 border border-current/20">
                        {schedResult.rain_adjustment.action === "postpone"
                          ? ui.rain.postponeBadge
                          : schedResult.rain_adjustment.action === "reduce"
                            ? ui.rain.reduceBadge
                            : ui.rain.maintainBadge}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm">{schedResult.rain_adjustment.explanation}</p>
                  <p className="mt-1 text-xs font-semibold opacity-85">
                    {ui.rain.caveatPrefix} {schedResult.rain_adjustment.forecastCaveat}
                  </p>
                </div>
              )}

              {/* Feature 2: Missed / Overdue Irrigation Alert with Next Action */}
              {overdueSchedules.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <AlertTriangle className="h-4 w-4 text-red-700" />
                    <span className="font-bold text-red-800 text-sm">
                      {overdueSchedules.length} — {ui.missedAlert.title}
                    </span>
                  </div>
                  <p className="text-xs text-red-800/80 mb-3">{ui.missedAlert.subtitle}</p>
                  <div className="space-y-2 text-sm">
                    {overdueSchedules.map((s) => (
                      <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--obsidian-card-hi)]/90 border border-red-200 p-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-bold bg-red-100 text-red-800 rounded-full px-2 py-0.5">
                              {ui.statusLabels.missed}
                            </span>
                            <span className="font-semibold text-[var(--ink)]">
                              {s.crop_name ?? "Crop"} — {toLocalDateString(s.scheduled_date)} {String(s.scheduled_time ?? "").slice(0, 5)}
                            </span>
                            {s.water_litres != null && s.water_litres > 0 && (
                              <span className="text-xs text-[var(--ink)]/65">
                                ({Math.round(s.water_litres).toLocaleString("en-IN")} L)
                              </span>
                            )}
                          </div>
                          {s.next_action && (
                            <p className="mt-1 text-xs text-[var(--ink)]/75">{s.next_action}</p>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => openMissedModal(s)}
                            disabled={schedLoading}
                            className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                          >
                            {ui.missedAlert.rescheduleNow}
                          </button>
                          <button
                            type="button"
                            onClick={() => void updateScheduleStatus({ id: s.id }, "completed")}
                            disabled={schedLoading}
                            className="rounded-lg bg-green-700 px-3 py-1 text-xs font-bold text-white hover:bg-green-800 disabled:opacity-50"
                          >
                            {ui.missedAlert.markCompleted}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 24-Hour Watering Plan */}
              <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--obsidian-card-hi)] p-5">
                <div className="flex items-center gap-2 mb-4">
                  <BarChart3 className="h-5 w-5 text-[var(--forest)]" />
                  <h3 className="font-bold text-[var(--forest)]">{ui.timetable.waterPlan24h}</h3>
                </div>

                {schedResult && chartSlots.length > 0 ? (
                  <>
                    <WateringPlanChart slots={chartSlots} />
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                      <div className="rounded-lg border p-2"><span className="text-[var(--ink)]/55">Sessions:</span> <b>{schedResult?.daily_frequency ?? 0}/day</b></div>
                      <div className="rounded-lg border p-2"><span className="text-[var(--ink)]/55">Total water:</span> <b>{Math.round(schedResult.total_water_litres).toLocaleString("en-IN")} L</b></div>
                      <div className="rounded-lg border p-2"><span className="text-[var(--ink)]/55">Total duration:</span> <b>{formatDuration(schedResult.total_duration_minutes)}</b></div>
                      <div className="rounded-lg border p-2"><span className="text-[var(--ink)]/55">Usable water:</span> <b>{usableDailyWaterL != null ? Math.round(usableDailyWaterL).toLocaleString("en-IN")+" L" : "—"}</b></div>
                    </div>
                    {summaryDeficitL > 0 && (
                      <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                        Water deficit: {Math.round(summaryDeficitL).toLocaleString("en-IN")} L. Schedule limited to usable water capacity.
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center min-h-52 text-center rounded-lg border-2 border-dashed border-[var(--forest)]/15 bg-[var(--cream)]/20 p-6">
                    {schedLoading || schedLoadingExisting ? <Loader2 className="h-6 w-6 animate-spin text-[var(--forest)] mb-2" /> : <Droplets className="h-8 w-8 text-[var(--ink)]/35 mb-2" />}
                    <p className="text-sm font-semibold text-[var(--ink)]">
                      {result?.decision === "no_action" || result?.decision === "excess_moisture"
                        ? ui.timetable.noNeeded
                        : schedResult?.rain_adjustment?.action === "postpone"
                          ? ui.rain.postponeBadge
                          : ui.timetable.noSchedule}
                    </p>
                    <p className="text-xs text-[var(--ink)]/60 mt-1 max-w-xl">
                      {schedResult?.rain_adjustment?.action === "postpone"
                        ? schedResult.rain_adjustment.explanation
                        : result?.decision === "excess_moisture"
                          ? "Soil moisture is too high. No irrigation schedule was generated."
                          : result?.decision === "no_action"
                            ? "Current assessment indicates no irrigation is required."
                            : result?.decision === "insufficient_data"
                              ? "Provide required soil/weather inputs and run assessment before generating schedule."
                              : "Run assessment and click Generate Irrigation Schedule for the selected farm."}
                    </p>
                    {schedResult?.constraints?.missing_info ? (
                      <p className="text-xs text-amber-700 mt-2">Missing: {(schedResult.constraints.missing_info as string[]).join(", ")}</p>
                    ) : null}
                  </div>
                )}
              </section>

              {/* Daily Irrigation Summary + Completion Status Breakdown */}
              <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--obsidian-card-hi)] p-5 space-y-4">
                <h3 className="font-bold text-[var(--forest)]">{ui.timetable.dailySummary}</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                  <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">{ui.timetable.frequency}</div><div className="font-bold">{schedResult ? `${schedResult.daily_frequency} session(s)/day` : "—"}</div></div>
                  <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">{ui.timetable.totalScheduled}</div><div className="font-bold">{schedResult ? `${Math.round(schedResult.total_water_litres).toLocaleString("en-IN")} L` : "—"}</div></div>
                  <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">{ui.timetable.totalDuration}</div><div className="font-bold">{schedResult ? formatDuration(schedResult.total_duration_minutes) : "—"}</div></div>
                  <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">{ui.timetable.usableWater}</div><div className="font-bold">{usableDailyWaterL != null ? `${Math.round(usableDailyWaterL).toLocaleString("en-IN")} L` : "—"}</div></div>
                  <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">{ui.timetable.remainingWater}</div><div className="font-bold">{remainingUsableWaterL != null ? `${Math.round(remainingUsableWaterL).toLocaleString("en-IN")} L` : "—"}</div></div>
                  <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">{ui.timetable.deficit}</div><div className={`font-bold ${summaryDeficitL > 0 ? "text-red-700" : ""}`}>{`${Math.round(summaryDeficitL).toLocaleString("en-IN")} L`}</div></div>
                </div>

                {performanceStats?.stats && (
                  <div className="pt-3 border-t border-[var(--forest)]/10">
                    <div className="text-xs font-bold uppercase text-[var(--forest)] mb-2">{ui.timetable.completionSummaryTitle}</div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5 text-xs">
                      <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5"><span className="text-amber-800">{ui.timetable.pendingCount}:</span> <b className="text-amber-900">{performanceStats.stats.pending ?? 0}</b></div>
                      <div className="rounded-lg bg-green-50 border border-green-200 p-2.5"><span className="text-green-800">{ui.timetable.completedCount}:</span> <b className="text-green-900">{performanceStats.stats.completed ?? 0}</b></div>
                      <div className="rounded-lg bg-red-50 border border-red-200 p-2.5"><span className="text-red-800">{ui.timetable.missedCount}:</span> <b className="text-red-900">{performanceStats.stats.not_done ?? 0}</b></div>
                      <div className="rounded-lg bg-blue-50 border border-blue-200 p-2.5"><span className="text-blue-800">{ui.timetable.rescheduledCount}:</span> <b className="text-blue-900">{performanceStats.stats.rescheduled ?? 0}</b></div>
                      <div className="rounded-lg bg-[var(--cream)] border border-[var(--forest)]/15 p-2.5"><span className="text-[var(--ink)]/70">{ui.timetable.completionRate}:</span> <b className="text-[var(--forest)]">{performanceStats.stats.completion_rate ?? 0}%</b></div>
                    </div>
                  </div>
                )}
              </section>

              {/* Smart Irrigation Timetable */}
              {schedResult && (
                <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--obsidian-card-hi)] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div className="flex items-center gap-2">
                      <Activity className="h-5 w-5 text-[var(--forest)]" />
                      <h3 className="font-bold text-[var(--forest)]">{ui.timetable.heading} — {primary?.farm_name ?? "Selected Farm"}</h3>
                    </div>
                    <div className="text-xs text-[var(--ink)]/60">{ui.timetable.selectedFarmOnly}</div>
                  </div>
                  {schedResult.slots.length > 0 ? (
                    <>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-[var(--forest)]/10 text-xs">
                              <th className="text-left pb-2 pr-3 text-[var(--ink)]/70">{ui.timetable.date}</th>
                              <th className="text-left pb-2 pr-3 text-[var(--ink)]/70">{ui.timetable.session}</th>
                              <th className="text-left pb-2 pr-3 text-[var(--ink)]/70">{ui.timetable.timeWindow}</th>
                              <th className="text-left pb-2 pr-3 text-[var(--ink)]/70">{ui.timetable.duration}</th>
                              <th className="text-left pb-2 pr-3 text-[var(--ink)]/70">{ui.timetable.waterLitres}</th>
                              <th className="text-left pb-2 pr-3 text-[var(--ink)]/70">{ui.timetable.method}</th>
                              <th className="text-left pb-2 pr-3 text-[var(--ink)]/70">{ui.timetable.status}</th>
                              <th className="text-left pb-2 pr-3 text-[var(--ink)]/70">{ui.timetable.reason}</th>
                              <th className="text-left pb-2 text-[var(--ink)]/70">{ui.timetable.actions}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--forest)]/10">
                            {schedResult.slots.map((slot, idx) => {
                              const normStatus = normalizeDisplayStatus(slot.status);
                              const isMorning = parseInt(String(slot.scheduled_time).slice(0, 2), 10) < 12;
                              const statusColor =
                                normStatus === "completed"
                                  ? "bg-green-100 text-green-800 border-green-200"
                                  : normStatus === "missed"
                                    ? "bg-red-100 text-red-800 border-red-200"
                                    : normStatus === "rescheduled"
                                      ? "bg-blue-100 text-blue-800 border-blue-200"
                                      : "bg-amber-100 text-amber-800 border-amber-200";
                              return (
                                <tr key={`${slot.id ?? "slot"}-${slot.farm_record_id}-${slot.scheduled_date}-${slot.scheduled_time}-${idx}`}>
                                  <td className="py-2.5 pr-3 whitespace-nowrap text-[var(--ink)]/80">{toLocalDateString(slot.scheduled_date)}</td>
                                  <td className="py-2.5 pr-3 whitespace-nowrap">
                                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${isMorning ? "bg-amber-50 text-amber-800 border border-amber-200" : "bg-indigo-50 text-indigo-800 border border-indigo-200"}`}>
                                      {isMorning ? ui.timetable.morning : ui.timetable.evening}
                                    </span>
                                  </td>
                                  <td className="py-2.5 pr-3 whitespace-nowrap text-[var(--ink)]/80">{slot.scheduled_time}–{slot.end_time}</td>
                                  <td className="py-2.5 pr-3 whitespace-nowrap text-[var(--ink)]/80">{formatDuration(slot.duration_minutes)}</td>
                                  <td className="py-2.5 pr-3 whitespace-nowrap">
                                    <div className="font-semibold text-[var(--forest)]">{Math.round(slot.water_quantity_litres).toLocaleString("en-IN")} L</div>
                                    <div className="text-[10px] text-[var(--ink)]/55">{slot.water_quantity_mm.toFixed(1)} mm</div>
                                  </td>
                                  <td className="py-2.5 pr-3 whitespace-nowrap text-[var(--ink)]/70">{slot.irrigation_method ?? "—"}</td>
                                  <td className="py-2.5 pr-3 whitespace-nowrap">
                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusColor}`}>
                                      {ui.statusLabels[normStatus]}
                                    </span>
                                  </td>
                                  <td className="py-2.5 pr-3 text-[var(--ink)]/75 text-xs max-w-[220px] truncate" title={[slot.reason, slot.weather_consideration].filter(Boolean).join(" — ")}>
                                    {shortSlotNote(slot)}
                                  </td>
                                  <td className="py-2.5 whitespace-nowrap">
                                    <div className="flex gap-1.5 flex-wrap">
                                      {(normStatus === "pending" || normStatus === "missed") && (
                                        <button
                                          type="button"
                                          onClick={() => void updateScheduleStatus(slot, "completed")}
                                          disabled={schedLoading}
                                          className="px-2 py-1 text-[10px] font-bold bg-green-100 text-green-800 rounded hover:bg-green-200 disabled:opacity-50"
                                        >
                                          {ui.timetable.completeBtn}
                                        </button>
                                      )}
                                      {normStatus === "pending" && (
                                        <button
                                          type="button"
                                          onClick={() => openMissedModal(slot)}
                                          disabled={schedLoading}
                                          className="px-2 py-1 text-[10px] font-bold bg-red-100 text-red-700 rounded hover:bg-red-200 disabled:opacity-50"
                                        >
                                          {ui.timetable.missedBtn}
                                        </button>
                                      )}
                                      {(normStatus === "pending" || normStatus === "missed") && (
                                        <button
                                          type="button"
                                          onClick={() => openMissedModal(slot)}
                                          disabled={schedLoading}
                                          className="px-2 py-1 text-[10px] font-bold bg-blue-100 text-blue-800 rounded hover:bg-blue-200 disabled:opacity-50"
                                        >
                                          {ui.timetable.rescheduleBtn}
                                        </button>
                                      )}
                                      {normStatus === "completed" && (
                                        <span className="text-[10px] font-bold text-green-700">{ui.timetable.completedTag} ✓</span>
                                      )}
                                      {normStatus === "rescheduled" && (
                                        <span className="text-[10px] font-bold text-blue-700">{ui.timetable.rescheduledTag}</span>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <>
                        <p className="mt-3 text-[10px] text-[var(--ink)]/50">
                          {schedResult.summary}
                        </p>
                        {schedResult.constraints.water_insufficient && (
                          <div className="mt-2 p-3 rounded-lg border border-red-200 bg-red-50">
                            <p className="text-sm text-red-800">
                              ⚠ Water deficit: {schedResult.water_deficit_litres?.toLocaleString("en-IN")} L.
                              The requested irrigation cannot be fully supplied with available water.
                            </p>
                          </div>
                        )}
                        {schedResult.constraints.missing_info && (
                          <div className="mt-2 p-3 rounded-lg border border-amber-200 bg-amber-50">
                            <p className="text-sm text-amber-800">
                              ⚠ Missing information: {(schedResult.constraints.missing_info as string[] ?? []).join(", ")}.
                              Some calculations may be incomplete.
                            </p>
                          </div>
                        )}
                      </>
                    </>
                  ) : (
                    <div className="rounded-lg border-2 border-dashed border-[var(--forest)]/20 bg-[var(--cream)]/30 p-6 text-center">
                      <p className="text-sm text-[var(--ink)]/60">{schedResult.summary}</p>
                    </div>
                  )}
                </section>
              )}

              {/* Performance Summary */}
              {performanceStats && (
                <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--obsidian-card-hi)] p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <TrendingUp className="h-5 w-5 text-[var(--forest)]" />
                    <h3 className="font-bold text-[var(--forest)]">Irrigation Performance Summary (30 days)</h3>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">Total Sessions</div><div className="font-bold">{performanceStats.stats.total_scheduled}</div></div>
                    <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">Completed</div><div className="font-bold text-green-700">{performanceStats.stats.completed}</div></div>
                    <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">Not Done</div><div className="font-bold text-red-700">{performanceStats.stats.not_done}</div></div>
                    <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">Overdue</div><div className="font-bold text-orange-700">{performanceStats.stats.overdue}</div></div>
                    <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">Completion Rate</div><div className="font-bold">{performanceStats.stats.completion_rate}%</div></div>
                    <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">Planned Water</div><div className="font-bold">{Math.round(performanceStats.stats.planned_water_litres).toLocaleString("en-IN")} L</div></div>
                    <div className="rounded-lg border p-3"><div className="text-xs text-[var(--ink)]/55">Actual Water Used</div><div className="font-bold">{Math.round(performanceStats.stats.actual_water_used_litres ?? 0).toLocaleString("en-IN")} L</div></div>
                  </div>
                </section>
              )}


              {/* Irrigation History */}
              <section className="rounded-xl border border-[var(--forest)]/10 bg-[var(--obsidian-card-hi)] p-5">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <Clock className="h-5 w-5 text-[var(--forest)]" />
                    <h3 className="font-bold text-[var(--forest)]">Irrigation History — {primary?.farm_name ?? "Selected Farm"}</h3>
                  </div>
                  <span className="text-xs text-[var(--ink)]/55">Distinguishes actual, planned, completed, skipped & demo records</span>
                </div>

                {historyEvents.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-[var(--forest)]/10 text-left text-xs text-[var(--ink)]/60">
                          <th className="pb-2 pr-3">Record Type</th>
                          <th className="pb-2 pr-3">Date & Time</th>
                          <th className="pb-2 pr-3">Quantity</th>
                          <th className="pb-2 pr-3">Duration</th>
                          <th className="pb-2 pr-3">Method</th>
                          <th className="pb-2 pr-3">Status</th>
                          <th className="pb-2">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--forest)]/10">
                        {historyEvents.map((ev) => {
                          const badgeCls =
                            ev.category === "farmer_actual"
                              ? "bg-green-100 text-green-800 border-green-200"
                              : ev.category === "system_planned"
                                ? "bg-blue-100 text-blue-800 border-blue-200"
                                : ev.category === "completed_schedule" || ev.category === "completed_irrigation"
                                  ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                                  : ev.category === "demo_data"
                                    ? "bg-amber-100 text-amber-800 border-amber-200"
                                    : "bg-red-100 text-red-800 border-red-200";
                          return (
                            <tr key={ev.uid}>
                              <td className="py-2 pr-3 whitespace-nowrap">
                                <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeCls}`}>
                                  {ev.category_label}
                                </span>
                              </td>
                              <td className="py-2 pr-3 whitespace-nowrap">{ev.not_irrigated_yet ? "Not irrigated yet" : `${ev.date ?? "—"} ${ev.time ?? ""}`}</td>
                              <td className="py-2 pr-3 whitespace-nowrap">
                                {ev.water_quantity_litres != null ? `${Math.round(ev.water_quantity_litres).toLocaleString("en-IN")} L` : "—"}
                                {ev.water_volume_mm != null ? ` (${ev.water_volume_mm.toFixed(1)} mm)` : ""}
                              </td>
                              <td className="py-2 pr-3 whitespace-nowrap">{ev.duration_min != null ? `${ev.duration_min} min` : "—"}</td>
                              <td className="py-2 pr-3 whitespace-nowrap">{ev.method ?? "—"}</td>
                              <td className="py-2 pr-3 whitespace-nowrap font-semibold">{ev.status}</td>
                              <td className="py-2 text-xs text-[var(--ink)]/70">{ev.notes ?? "—"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-[var(--ink)]/60">No irrigation history recorded for this farm yet.</p>
                )}
              </section>
        </div>

        {/* Missed / Reschedule Modal */}
        {showMissedModal && missedSlot && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-lg rounded-2xl bg-[var(--obsidian-card-hi)] p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-[var(--forest)]">{ui.modal.title}</h3>
                <button type="button" onClick={() => setShowMissedModal(false)} className="text-[var(--ink)]/60 hover:text-[var(--ink)]">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <p className="text-xs text-[var(--ink)]/70">
                {missedSlot.crop_name ?? "Field"} · {toLocalDateString(missedSlot.scheduled_date)} {missedSlot.scheduled_time}
              </p>
              <label className="block text-xs font-semibold text-[var(--ink)]/70">{ui.modal.reasonLabel}
                <select
                  className="field mt-1 w-full"
                  value={missedReason}
                  onChange={(e) => void loadMissedRecommendations(e.target.value)}
                >
                  <option value="water_unavailable">Water unavailable</option>
                  <option value="equipment_problem">Equipment / pump problem</option>
                  <option value="weather">Rain / Weather</option>
                  <option value="no_time">No time / Labor unavailable</option>
                  <option value="other">Other</option>
                </select>
              </label>
              {missedRecommendations?.guidance && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <div className="font-bold mb-1">{missedRecommendations.guidance.title ?? "Guidance"}</div>
                  <ul className="list-disc list-inside space-y-0.5">
                    {(missedRecommendations.guidance.steps ?? []).map((st: string, i: number) => <li key={i}>{st}</li>)}
                  </ul>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-[var(--ink)]/70">{ui.modal.dateLabel}
                  <input type="date" className="field mt-1 w-full" value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} />
                </label>
                <label className="text-xs text-[var(--ink)]/70">{ui.modal.timeLabel}
                  <input type="time" className="field mt-1 w-full" value={rescheduleTime} onChange={(e) => setRescheduleTime(e.target.value)} />
                </label>
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowMissedModal(false)} className="rounded-lg border border-[var(--forest)]/20 px-3 py-2 text-xs font-bold text-[var(--ink)]/70">
                  {ui.modal.cancelBtn}
                </button>
                <button type="button" onClick={() => void markMissed()} disabled={missedLoading} className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                  {ui.modal.markMissedBtn}
                </button>
                <button type="button" onClick={() => void rescheduleMissed()} disabled={missedLoading || !rescheduleDate} className="rounded-lg bg-[var(--forest)] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                  {ui.modal.rescheduleBtn}
                </button>
              </div>
            </div>
          </div>
        )}

        <BhoomiAiChatbot
          farmRecordId={selectedFarmId}
          farmName={primary?.farm_name ?? null}
          cropType={primary?.crop_name ?? (typeof inputs.crop_name === "string" && inputs.crop_name ? inputs.crop_name : null)}
          farm={primary}
          soilMoisture={inputs.soil_moisture !== "" && inputs.soil_moisture != null ? Number(inputs.soil_moisture) : sensorData?.moisture ?? null}
          features={inputs}
          result={result}
          weatherData={weatherData}
          scheduleResult={scheduleResult}
          overdueSchedules={overdueSchedules}
          historyEvents={historyEvents}
          waterAvailability={waterAvailability}
        />
      </AppShell>
    </SessionGuard>
  );
}

export default Page;
