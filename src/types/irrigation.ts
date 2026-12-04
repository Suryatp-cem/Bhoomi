/**
 * Shared types for the multi-condition irrigation recommendation system.
 * Imported by both the API route and client-side pages.
 */

export type ReasonCard = {
  key: string;
  title: string;
  value: string | number;
  unit?: string;
  relevance: string;
  source: string;
  color: "red" | "amber" | "green" | "gray";
};

export type IrrigationRecommendation = {
  ok: boolean;
  error?: string;

  decision: "irrigate" | "monitor" | "no_action" | "insufficient_data";
  headline: string;
  summary: string;
  confidence_note: string;

  reasons: ReasonCard[];

  ml: {
    available: boolean;
    irrigation_required: boolean | null;
    irrigation_probability: number | null;
    irrigation_amount_mm: number | null;
    water_litres: number | null;
    warnings: string[];
    provider: "ml_service" | "unavailable";
  };

  fao: {
    available: boolean;
    signal: "irrigate" | "monitor" | "adequate" | "unavailable";
    etc_mm_per_day: number | null;
    kc: number | null;
    kc_source: string | null;
    deficit_mm: number | null;
    note: string;
  };

  water_estimate: {
    ml_mm: number | null;
    ml_litres: number | null;
    fao_etc_mm: number | null;
    fao_litres: number | null;
    source: string;
  };

  sensors: {
    moisture: number | null;
    moisture_source: "sensor" | "manual" | "unavailable";
    moisture_trend: "drying" | "stable" | "wetting" | "unknown";
    soil_temperature: number | null;
    air_temperature: number | null;
    humidity: number | null;
    ec: number | null;
    ph: number | null;
    last_reading_at: string | null;
  };

  weather: {
    available: boolean;
    air_temperature: number | null;
    humidity: number | null;
    wind_speed: number | null;
    recent_rain_mm: number | null;
    forecast_rain_mm: number | null;
    forecast_temperature: number | null;
    et0_mm: number | null;
    source: string;
  };

  farm: {
    farm_record_id: number;
    farm_name: string | null;
    crop_name: string | null;
    growth_stage: string | null;
    soil_type: string | null;
    area_acres: number | null;
    location: string | null;
  };

  schedule: {
    pending_id: number | null;
    last_completed_at: string | null;
    days_since_last_irrigation: number | null;
    suggested_frequency_days: number | null;
    suggested_schedule_date: string | null;
    suggested_schedule_time: string;
    next_check_date: string | null;
  };

  inputs_summary: Record<string, string | number | boolean | null>;
};
