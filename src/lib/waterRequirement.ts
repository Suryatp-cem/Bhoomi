import { geocodeLocation } from "@/lib/weather";
import {
  CONFIGURED_IRRIGATION_EFFICIENCY,
  EFFECTIVE_RAINFALL_METHOD,
  IRRIGATION_EFFICIENCY_REFERENCES,
  convertAreaToSqm,
  findKc,
  normalizeCropKey,
  normalizeKey,
  normalizeStageKey,
  type SourcedValue,
  type ValidationStatus,
} from "@/lib/waterRequirementParams";

export type CalcStatus = "ok" | "partial" | "unavailable";

export interface FarmCropContext {
  farmRecordId: number | null;
  farmName?: string | null;
  cropName?: string | null;
  growthStage?: string | null;
  soilType?: string | null;
  farmArea?: string | number | null;
  areaUnit?: string | null;
  /** Farm/crop record location text (village/district/state etc.) */
  location?: string | null;
  /** Farm profile coordinates (fallback if record has no resolvable coordinates) */
  farmLatitude?: number | null;
  farmLongitude?: number | null;
  /** Farm profile location parts (fallback for geocoding) */
  farmLocationParts?: Array<string | null | undefined>;
}

export interface ResolvedCoordinates {
  lat: number;
  lon: number;
  source: "farm_profile" | "geocoded_record_location" | "geocoded_farm_location";
  label?: string;
}

export interface WaterRequirementInputContext extends FarmCropContext {
  coordinates?: ResolvedCoordinates | null;
}

export interface DailyEt0Rainfall {
  date: string; // YYYY-MM-DD
  et0Mm: number;
  precipitationMm: number | null;
  source: string;
  sourceUrl: string;
  timezone?: string;
}

export interface MissingItem {
  field: string;
  reason: string;
}

export interface WaterRequirementResult {
  ok: boolean;
  status: CalcStatus;
  /** True when the estimate relies on one or more provisional (indicative, unvalidated) parameters. */
  provisional: boolean;
  farmRecordId: number | null;
  /** Inputs/context as read from existing records (no fabricated values). */
  inputs: {
    cropName: string | null;
    growthStage: string | null;
    soilType: string | null;
    farmArea: string | null;
    areaUnit: string | null;
    location: string | null;
    coordinates: ResolvedCoordinates | null;
  };
  /** FAO-56 calculation components. Null when unavailable (never fabricated). */
  calculation: {
    et0: (DailyEt0Rainfall & { validationStatus: ValidationStatus }) | null;
    kc: (SourcedValue<number> & {
      crop: string;
      stage: string;
      matchedCrop?: string;
      matchedStage?: string;
      inputStage?: string;
      normalized?: boolean;
      normalizationReason?: string;
      normalizationSource?: string;
    }) | null;
    etcMm: number | null; // ETc = ET0 * Kc
    rainfallMm: number | null; // precipitation over same period (from data source), if available
    effectiveRainfallMm: number | null; // Pe
    effectiveRainfallMethod: {
      name: string;
      source: string;
      validationStatus: ValidationStatus;
      provisional?: boolean;
      notes?: string;
    } | null;
    netIrrigationMm: number | null; // max(ETc - Pe, 0)
    irrigationEfficiency: (SourcedValue<number> & { configured: boolean }) | null;
    grossIrrigationMm: number | null; // Net / efficiency
    areaSqm: number | null;
    areaConversion: SourcedValue<number> | null;
    /** 1 mm over 1 m² = 1 litre */
    netVolumeLitres: number | null;
    grossVolumeLitres: number | null;
  };
  /** What prevented a full/any computed quantity. */
  missing: MissingItem[];
  assumptions: string[];
  notes: string[];
  computedAt: string;
}

function isFiniteCoord(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

function uniqNonEmpty(parts: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const t = String(p ?? "").trim();
    if (!t) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

export function buildGeocodeQueriesFromText(location: string): string[] {
  const parts = uniqNonEmpty(location.split(","));
  if (parts.length === 0) return [];
  const loc = parts[0];
  const district = parts[1] || "";
  const state = parts[2] || "";
  const queries: string[] = [];
  const seen = new Set<string>();
  const push = (q: string) => {
    const clean = q.replace(/\s*,\s*/g, ", ").replace(/^(, )+|(, )+$/g, "").trim();
    const k = clean.toLowerCase();
    if (clean && !seen.has(k)) {
      seen.add(k);
      queries.push(clean);
    }
  };
  push([...parts, "India"].join(", "));
  push([loc, district, state, "India"].filter(Boolean).join(", "));
  push([loc, district, "India"].filter(Boolean).join(", "));
  push([loc, state, "India"].filter(Boolean).join(", "));
  push([district, state, "India"].filter(Boolean).join(", "));
  push([loc, "India"].filter(Boolean).join(", "));
  push([district, "India"].filter(Boolean).join(", "));
  push(parts.join(", "));
  return queries;
}

export async function resolveCoordinates(
  ctx: FarmCropContext,
): Promise<{ coords: ResolvedCoordinates | null; missing?: MissingItem; note?: string }> {
  if (isFiniteCoord(ctx.farmLatitude, ctx.farmLongitude)) {
    return {
      coords: {
        lat: ctx.farmLatitude as number,
        lon: ctx.farmLongitude as number,
        source: "farm_profile",
        label: "Stored farm profile coordinates",
      },
    };
  }

  const recLoc = String(ctx.location ?? "").trim();
  if (recLoc) {
    for (const q of buildGeocodeQueriesFromText(recLoc)) {
      try {
        const geo = await geocodeLocation(q);
        if (geo) {
          return {
            coords: {
              lat: geo.lat,
              lon: geo.lon,
              source: "geocoded_record_location",
              label: [geo.name, geo.state, geo.country].filter(Boolean).join(", ") || recLoc,
            },
            note: "Coordinates resolved by geocoding the farm record location (not stored on the record).",
          };
        }
      } catch {
        // Geocoding service unavailable or failed; continue to fallback.
      }
    }
  }

  const farmParts = uniqNonEmpty(ctx.farmLocationParts ?? []);
  if (farmParts.length > 0) {
    const joined = farmParts.join(", ");
    for (const q of buildGeocodeQueriesFromText(joined)) {
      try {
        const geo = await geocodeLocation(q);
        if (geo) {
          return {
            coords: {
              lat: geo.lat,
              lon: geo.lon,
              source: "geocoded_farm_location",
              label: [geo.name, geo.state, geo.country].filter(Boolean).join(", ") || joined,
            },
            note: "Coordinates resolved by geocoding the farm profile location.",
          };
        }
      } catch {
        // ignore
      }
    }
  }

  return {
    coords: null,
    missing: {
      field: "coordinates",
      reason:
        "Farm coordinates/location could not be resolved. Provide valid farm/profile coordinates or a geocodable location for the selected farm record.",
    },
  };
}

/**
 * Fetch daily FAO-56 reference evapotranspiration (ET0) and precipitation from Open-Meteo.
 * Uses the public Open-Meteo APIs (no API key). Returns null when unavailable.
 */
export async function fetchDailyEt0AndRain(lat: number, lon: number): Promise<DailyEt0Rainfall | null> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set("daily", "et0_fao_evapotranspiration,precipitation_sum");
  url.searchParams.set("timezone", "auto");
  url.searchParams.set("forecast_days", "1");
  url.searchParams.set("past_days", "1");

  let res: Response;
  try {
    res = await fetch(url.toString(), { cache: "no-store" });
  } catch {
    return null;
  }
  if (!res.ok) return null;

  type OpenMeteoDailyResponse = {
    timezone?: string;
    daily?: {
      time?: string[];
      et0_fao_evapotranspiration?: Array<number | null>;
      precipitation_sum?: Array<number | null>;
    };
  };

  let json: OpenMeteoDailyResponse;
  try {
    json = (await res.json()) as OpenMeteoDailyResponse;
  } catch {
    return null;
  }

  const daily = json?.daily;
  const times = daily?.time;
  const et0s = daily?.et0_fao_evapotranspiration;
  const precs = daily?.precipitation_sum;
  if (!Array.isArray(times) || !Array.isArray(et0s) || times.length === 0) return null;

  let idx = -1;
  for (let i = times.length - 1; i >= 0; i--) {
    const v = et0s[i];
    if (typeof v === "number" && Number.isFinite(v)) {
      idx = i;
      break;
    }
  }
  if (idx < 0) return null;

  const et0 = et0s[idx] as number;
  const pRaw = Array.isArray(precs) ? precs[idx] : null;
  const precipitationMm = typeof pRaw === "number" && Number.isFinite(pRaw) ? pRaw : null;
  const date = String(times[idx] ?? "");

  return {
    date,
    et0Mm: et0,
    precipitationMm,
    source: "Open-Meteo Weather API (daily et0_fao_evapotranspiration, precipitation_sum)",
    sourceUrl: "https://open-meteo.com/en/docs",
    timezone: typeof json?.timezone === "string" ? json.timezone : undefined,
  };
}

export async function calculateWaterRequirement(ctx: WaterCropContextInput): Promise<WaterRequirementResult> {
  const cropName = String(ctx.cropName ?? "").trim() || null;
  const growthStage = String(ctx.growthStage ?? "").trim() || null;
  const soilType = String(ctx.soilType ?? "").trim() || null;
  const farmArea = ctx.farmArea == null ? null : String(ctx.farmArea).trim() || null;
  const areaUnit = String(ctx.areaUnit ?? "").trim() || null;
  const location = String(ctx.location ?? "").trim() || null;

  const missing: MissingItem[] = [];
  const assumptions: string[] = [];
  const notes: string[] = [];

  let coordinates = ctx.coordinates ?? null;
  if (!coordinates) {
    const resolved = await resolveCoordinates(ctx);
    coordinates = resolved.coords;
    if (resolved.missing) missing.push(resolved.missing);
    if (resolved.note) notes.push(resolved.note);
  }

  let et0: (DailyEt0Rainfall & { validationStatus: ValidationStatus }) | null = null;
  let rainfallMm: number | null = null;
  if (coordinates) {
    const daily = await fetchDailyEt0AndRain(coordinates.lat, coordinates.lon);
    if (daily) {
      et0 = { ...daily, validationStatus: "reference_unvalidated" };
      rainfallMm = daily.precipitationMm;
      assumptions.push(
        `ET0 (FAO-56 Penman-Monteith) taken from Open-Meteo daily data for ${daily.date}${daily.timezone ? ` (${daily.timezone})` : ""} at resolved coordinates.`,
      );
      if (rainfallMm == null) {
        notes.push(
          "Daily precipitation was not available from Open-Meteo for the selected day; effective rainfall cannot be computed from a data source.",
        );
      }
    } else {
      missing.push({
        field: "et0",
        reason:
          "Reference evapotranspiration (ET0) could not be retrieved from Open-Meteo for the resolved farm coordinates.",
      });
    }
  }

  let provisional = false;

  // Kc (with documented crop/stage normalization when applicable; no coefficients invented)
  let kc: (SourcedValue<number> & {
    crop: string;
    stage: string;
    matchedCrop?: string;
    matchedStage?: string;
    inputStage?: string;
    normalized?: boolean;
    normalizationReason?: string;
    normalizationSource?: string;
  }) | null = null;

  if (!cropName || !growthStage) {
    if (!cropName) missing.push({ field: "crop_name", reason: "Crop name is missing for the selected farm record." });
    if (!growthStage)
      missing.push({ field: "growth_stage", reason: "Growth stage is missing for the selected farm record." });
  } else {
    const lookup = findKc(cropName, growthStage);
    if (lookup) {
      const { entry, matchedCrop, matchedStage, inputStage, normalized, normalization } = lookup;
      kc = {
        ...entry.kc,
        crop: matchedCrop,
        stage: matchedStage,
        matchedCrop,
        matchedStage,
        inputStage,
        normalized,
        normalizationReason: normalization?.reason,
        normalizationSource: normalization?.source,
      };
      if (kc.validationStatus === "provisional_unvalidated" || kc.provisional) {
        provisional = true;
      }
      if (normalized && normalization) {
        assumptions.push(
          `Growth stage normalization (documented, approximate): recorded stage '${growthStage}' treated as '${matchedStage}' for Kc lookup. ${normalization.reason}`,
        );
        notes.push(
          `Stage mapping applied: '${inputStage}' → '${matchedStage}' (reused existing configured Kc; ${normalization.source}).`,
        );
      }
      const canonicalCrop = normalizeCropKey(cropName);
      if (normalizeKey(cropName) !== canonicalCrop) {
        notes.push(`Crop name normalized for parameter lookup: '${cropName}' → '${canonicalCrop}' (no coefficient changed).`);
      }
      if (kc.validationStatus === "provisional_unvalidated" || kc.provisional) {
        assumptions.push(
          `Kc=${kc.value} is a PROVISIONAL, indicative parameter for crop '${matchedCrop}', stage '${matchedStage}'${normalized ? ` (recorded stage '${growthStage}')` : ""}; source: ${entry.kc.source}. Not scientifically validated for this farm/management; use as provisional estimate only.`,
        );
        notes.push(
          `Provisional estimate: crop coefficient for '${matchedCrop}' is indicative and not locally validated. ${entry.kc.notes || ""}`.trim(),
        );
      } else if (kc.validationStatus === "reference_unvalidated") {
        assumptions.push(
          `Kc=${kc.value} reused from configured reference entry (crop '${matchedCrop}', stage '${matchedStage}')` +
            (normalized ? ` for recorded stage '${growthStage}'` : "") +
            `; source: ${entry.kc.source}. Reference/indicative value, not locally validated.`,
        );
      }
    } else {
      missing.push({
        field: "kc",
        reason: `No configured/validated crop coefficient (Kc) mapping for crop '${cropName}' and growth stage '${growthStage}'. Calculation cannot proceed without inventing coefficients; provide a crop/stage with a configured reference or provisional Kc, or a documented equivalent stage.`,
      });
    }
  }

  // Area
  let areaSqm: number | null = null;
  let areaConversion: SourcedValue<number> | null = null;
  if (farmArea == null || areaUnit == null || String(farmArea).trim() === "" || String(areaUnit).trim() === "") {
    if (farmArea == null || String(farmArea).trim() === "")
      missing.push({ field: "farm_area", reason: "Farm area is missing for the selected farm record." });
    if (areaUnit == null || String(areaUnit).trim() === "")
      missing.push({ field: "area_unit", reason: "Farm area unit is missing for the selected farm record." });
  } else {
    const conv = convertAreaToSqm(farmArea, areaUnit);
    if (conv.sqm == null) {
      missing.push({ field: "area", reason: conv.reason });
    } else {
      areaSqm = conv.sqm;
      areaConversion = conv.conversion;
      assumptions.push(
        `Farm area converted to square metres using: 1 ${normalizeKey(areaUnit)} = ${conv.conversion.value} m² (${conv.conversion.source}).`,
      );
    }
  }

  // FAO-56 calculations
  let etcMm: number | null = null;
  let effectiveRainfallMm: number | null = null;
  let netIrrigationMm: number | null = null;
  let grossIrrigationMm: number | null = null;
  let netVolumeLitres: number | null = null;
  let grossVolumeLitres: number | null = null;

  const effMethod = {
    name: EFFECTIVE_RAINFALL_METHOD.name,
    source: EFFECTIVE_RAINFALL_METHOD.source,
    validationStatus: EFFECTIVE_RAINFALL_METHOD.validationStatus,
    provisional: EFFECTIVE_RAINFALL_METHOD.provisional,
    notes: EFFECTIVE_RAINFALL_METHOD.notes,
  };

  if (et0 && kc) {
    etcMm = et0.et0Mm * kc.value;
    assumptions.push("ETc calculated as ETc = ET0 × Kc (FAO-56 single crop coefficient approach).");

    if (rainfallMm != null) {
      effectiveRainfallMm = EFFECTIVE_RAINFALL_METHOD.compute(rainfallMm);
      assumptions.push(
        "Effective rainfall (Pe) estimated from daily precipitation using the configured FAO/AGLW empirical approximation (reference, unvalidated).",
      );
      netIrrigationMm = Math.max(0, etcMm - effectiveRainfallMm);
      assumptions.push(
        "Net irrigation requirement calculated as max(ETc − Pe, 0) in mm (soil water balance contributions such as stored moisture, capillary rise, and deep percolation not included).",
      );
    } else {
      missing.push({
        field: "rainfall",
        reason:
          "Daily rainfall/precipitation value is unavailable from the data source; effective rainfall and net/gross irrigation requirement cannot be computed without inventing rainfall.",
      });
    }
  } else {
    if (!et0) missing.push({ field: "etc", reason: "ETc cannot be calculated because ET0 is unavailable." });
    if (!kc)
      missing.push({
        field: "etc",
        reason: "ETc cannot be calculated because a valid/configured Kc is unavailable.",
      });
  }

  let irrigationEfficiency: (SourcedValue<number> & { configured: boolean }) | null = null;
  if (CONFIGURED_IRRIGATION_EFFICIENCY) {
    irrigationEfficiency = { ...CONFIGURED_IRRIGATION_EFFICIENCY, configured: true };
  } else {
    irrigationEfficiency = null;
    if (netIrrigationMm != null) {
      missing.push({
        field: "irrigation_efficiency",
        reason:
          "Irrigation application efficiency is not configured/validated for this farm/system; gross irrigation requirement cannot be computed.",
      });
      notes.push(
        "Reference (unvalidated) efficiency values exist for common methods, but none is applied automatically because irrigation method/efficiency is not recorded.",
      );
    }
  }

  if (netIrrigationMm != null && irrigationEfficiency && irrigationEfficiency.value > 0) {
    grossIrrigationMm = netIrrigationMm / irrigationEfficiency.value;
    assumptions.push(
      "Gross irrigation requirement calculated as Net irrigation requirement / irrigation efficiency (FAO-56).",
    );
  }

  if (areaSqm != null) {
    if (netIrrigationMm != null) netVolumeLitres = netIrrigationMm * areaSqm;
    if (grossIrrigationMm != null) grossVolumeLitres = grossIrrigationMm * areaSqm;
    if (netVolumeLitres != null || grossVolumeLitres != null) {
      assumptions.push("Water volume calculated as depth (mm) × area (m²), using 1 mm over 1 m² = 1 litre.");
    }
  } else {
    if (netIrrigationMm != null)
      missing.push({
        field: "volume",
        reason:
          "Water volume (litres) cannot be calculated because farm area could not be converted to square metres.",
      });
  }

  const hasAnyQuantity = [etcMm, effectiveRainfallMm, netIrrigationMm, grossIrrigationMm, netVolumeLitres, grossVolumeLitres].some(
    (v) => v != null,
  );
  const fullyActionable = netIrrigationMm != null && netVolumeLitres != null;
  const status: CalcStatus = !hasAnyQuantity ? "unavailable" : fullyActionable ? "ok" : "partial";

  notes.push(
    `Reference irrigation efficiency values (not applied): ${IRRIGATION_EFFICIENCY_REFERENCES.map((r) => `${r.method}≈${r.value}`).join(", ")}.`,
  );

  return {
    ok: status !== "unavailable",
    status,
    provisional,
    farmRecordId: ctx.farmRecordId ?? null,
    inputs: { cropName, growthStage, soilType, farmArea, areaUnit, location, coordinates },
    calculation: {
      et0,
      kc,
      etcMm,
      rainfallMm,
      effectiveRainfallMm,
      effectiveRainfallMethod: effMethod,
      netIrrigationMm,
      irrigationEfficiency,
      grossIrrigationMm,
      areaSqm,
      areaConversion,
      netVolumeLitres,
      grossVolumeLitres,
    },
    missing,
    assumptions,
    notes,
    computedAt: new Date().toISOString(),
  };
}

export type WaterCropContextInput = FarmCropContext & { coordinates?: ResolvedCoordinates | null };
