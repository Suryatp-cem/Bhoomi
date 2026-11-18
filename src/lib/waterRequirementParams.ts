/**
 * Agronomic parameters for FAO-56 based water requirement estimation.
 *
 * IMPORTANT: This module contains configurable reference/provisional parameters only.
 * - Do NOT treat values here as site-validated truths.
 * - Do NOT invent crop coefficients, soil properties, ET0, rainfall, or irrigation efficiency at runtime.
 * - If a required input or applicable coefficient/mapping is unavailable, the calculation service must
 *   return an unavailable status explaining what is missing (never fabricated quantities).
 *
 * Sources (reference/provisional):
 * - FAO Irrigation and Drainage Paper No. 56: Crop Evapotranspiration (Allen et al., 1998).
 *   https://www.fao.org/3/x0490e/x0490e00.htm
 * - FAO-56 indicative single crop coefficient (Kc) values by crop/growth phase (e.g. Table 12) and
 *   effective rainfall guidance, used as reference where noted.
 * - Crop-specific/perennial notes cite FAO-56 tree-crop guidance and published crop water-use literature
 *   as indicated per entry; provisional entries are explicitly marked and require local validation.
 * - Open-Meteo API variable `et0_fao_evapotranspiration` (FAO-56 Penman-Monteith):
 *   https://open-meteo.com/en/docs
 *
 * Validation status:
 * - "reference_unvalidated": based on standard reference literature/default practice but not calibrated/
 *   validated for the specific farm, locality, season, cultivar, or management in this system.
 * - "provisional_unvalidated": configurable provisional/indicative parameter with a defensible basis
 *   (documented) but not from a site- or stage-validated tabulated value for this exact mapping;
 *   estimates using it must be marked provisional and not presented as scientifically validated.
 * - "not_configured": no safe/default value configured; calculation must be unavailable until provided/validated.
 */

export type ValidationStatus = "reference_unvalidated" | "provisional_unvalidated" | "not_configured";

export interface SourcedValue<T> {
  value: T;
  unit?: string;
  source: string;
  validationStatus: ValidationStatus;
  /** True when the parameter/estimate is provisional (indicative) and must be presented as provisional, not validated. */
  provisional?: boolean;
  notes?: string;
}

export interface KcEntry {
  /** normalized crop key (lowercase) */
  crop: string;
  /** normalized growth stage key used by Bhoomi farm records */
  stage: string;
  kc: SourcedValue<number>;
}

/** Bhoomi coarse growth stages (as used in farm registration / stored records). */
export const BHOOMI_STAGES = ["newly", "growing", "flowering", "fruiting", "harvest"] as const;
export type BhoomiStage = (typeof BHOOMI_STAGES)[number];

/**
 * Crop name aliases (normalized input -> canonical crop key used in CROP_KC_TABLE).
 * Keeps matching consistent for case/spacing and common naming variants.
 */
export const CROP_ALIASES: Record<string, string> = {
  paddy: "rice",
  "paddy rice": "rice",
  "black pepper": "pepper",
  pepper: "pepper",
  hevea: "rubber",
  "rubber tree": "rubber",
  "rubber trees": "rubber",
  banana: "banana",
  plantain: "banana",
  coconut: "coconut",
  wheat: "wheat",
  maize: "maize",
  corn: "maize",
  vegetables: "vegetables",
  vegetable: "vegetables",
  sugarcane: "sugarcane",
  cotton: "cotton",
  rice: "rice",
  rubber: "rubber",
};

/**
 * Documented, approximate normalization of growth-stage labels found in existing farm/crop records
 * to configured Bhoomi Kc stages. Applied ONLY when an existing configured stage/Kc can be reused
 * with a defensible agronomic equivalence (coarse phase mapping). No coefficients are invented.
 */
export const STAGE_ALIASES: Record<string, { mapsTo: BhoomiStage; reason: string; source: string }> = {
  vegetative: {
    mapsTo: "growing",
    reason:
      "Recorded stage 'vegetative' treated as vegetative/development growth and approximated to configured Bhoomi stage 'growing' to reuse its existing reference Kc (coarse FAO-56 phase equivalence; approximate, unvalidated).",
    source:
      "FAO-56 growth-phase concept (initial/development/mid/late) mapped approximately to Bhoomi coarse stages; no new coefficient invented.",
  },
  tillering: {
    mapsTo: "growing",
    reason:
      "Recorded stage 'tillering' treated as cereal vegetative/development (tillering) before reproductive phase and approximated to configured Bhoomi stage 'growing' to reuse its existing reference Kc (coarse FAO-56 phase equivalence; approximate, unvalidated).",
    source:
      "FAO-56 growth-phase concept (development stage for cereals) mapped approximately to Bhoomi coarse stages; no new coefficient invented.",
  },
  // Common alternatives mapped to the closest Bhoomi stage (coarse equivalence).
  seedling: {
    mapsTo: "newly",
    reason: "Recorded stage 'seedling' approximated to configured Bhoomi stage 'newly' (establishment/initial).",
    source: "Coarse stage equivalence; reuses existing configured Kc. Approximate, unvalidated.",
  },
  planting: {
    mapsTo: "newly",
    reason: "Recorded stage 'planting' approximated to configured Bhoomi stage 'newly' (establishment/initial).",
    source: "Coarse stage equivalence; reuses existing configured Kc. Approximate, unvalidated.",
  },
  initial: {
    mapsTo: "newly",
    reason: "Recorded stage 'initial' approximated to configured Bhoomi stage 'newly'.",
    source: "FAO-56 phase naming mapped approximately to Bhoomi coarse stages; reuses existing configured Kc.",
  },
  development: {
    mapsTo: "growing",
    reason: "Recorded stage 'development' approximated to configured Bhoomi stage 'growing'.",
    source: "FAO-56 phase naming mapped approximately to Bhoomi coarse stages; reuses existing configured Kc.",
  },
  "mid-season": {
    mapsTo: "flowering",
    reason: "Recorded stage 'mid-season' approximated to configured Bhoomi stage 'flowering' (peak/mid-season).",
    source: "FAO-56 phase naming mapped approximately to Bhoomi coarse stages; reuses existing configured Kc.",
  },
  midseason: {
    mapsTo: "flowering",
    reason: "Recorded stage 'midseason' approximated to configured Bhoomi stage 'flowering' (peak/mid-season).",
    source: "FAO-56 phase naming mapped approximately to Bhoomi coarse stages; reuses existing configured Kc.",
  },
  late: {
    mapsTo: "fruiting",
    reason: "Recorded stage 'late' approximated to configured Bhoomi stage 'fruiting' (late-season).",
    source: "FAO-56 phase naming mapped approximately to Bhoomi coarse stages; reuses existing configured Kc.",
  },
  maturity: {
    mapsTo: "harvest",
    reason: "Recorded stage 'maturity' approximated to configured Bhoomi stage 'harvest'.",
    source: "Coarse stage equivalence; reuses existing configured Kc. Approximate, unvalidated.",
  },
  mature: {
    mapsTo: "harvest",
    reason: "Recorded stage 'mature' approximated to configured Bhoomi stage 'harvest' (mature/production phase).",
    source: "Coarse stage equivalence; reuses existing configured Kc. Approximate, unvalidated.",
  },
};

export interface KcLookup {
  entry: KcEntry;
  /** Canonical crop key matched. */
  matchedCrop: string;
  /** Configured stage key whose Kc was reused. */
  matchedStage: string;
  /** Original (normalized) stage key from the farm record. */
  inputStage: string;
  normalized: boolean;
  normalization?: { from: string; to: string; reason: string; source: string };
}

function kc(
  crop: string,
  stage: BhoomiStage,
  value: number,
  source: string,
  validationStatus: ValidationStatus,
  notes: string,
  provisional?: boolean,
): KcEntry {
  return { crop, stage, kc: { value, source, validationStatus, provisional, notes } };
}

/**
 * Reference/provisional single crop coefficients (Kc) mapped to Bhoomi growth stages.
 * Mapping is approximate (Bhoomi stages are coarse). Only crops/stages with an explicitly configured
 * entry (or a documented stage/crop alias resolving to one) are eligible for calculation.
 */
export const CROP_KC_TABLE: KcEntry[] = [
  // Rice (paddy), lowland - FAO-56 Table 12 indicative values. Coarse mapping to Bhoomi stages.
  kc("rice", "newly", 1.05, "FAO-56 Table 12 (rice, indicative)", "reference_unvalidated", "Approximate mapping of initial stage to 'newly'; puddled/flooded rice varies."),
  kc("rice", "growing", 1.20, "FAO-56 Table 12 (rice, indicative)", "reference_unvalidated", "Approximate mapping of mid-season/development to 'growing'."),
  kc("rice", "flowering", 1.20, "FAO-56 Table 12 (rice, indicative)", "reference_unvalidated", "Approximate mapping near mid-season to 'flowering'."),
  kc("rice", "fruiting", 1.10, "FAO-56 Table 12 (rice, indicative)", "reference_unvalidated", "Approximate mapping of late-season decline to 'fruiting'."),
  kc("rice", "harvest", 0.90, "FAO-56 Table 12 (rice, indicative)", "reference_unvalidated", "Approximate end-season; pre-harvest drainage practices vary."),

  // Banana - FAO-56 Table 12 indicative Kc ini/mid/end ~0.50/1.10/1.00.
  kc("banana", "newly", 0.50, "FAO-56 Table 12 (banana, indicative)", "reference_unvalidated", "Approximate initial/establishment stage."),
  kc("banana", "growing", 0.85, "FAO-56 Table 12 (banana, indicative)", "reference_unvalidated", "Approximate development stage."),
  kc("banana", "flowering", 1.10, "FAO-56 Table 12 (banana, indicative)", "reference_unvalidated", "Approximate mid-season."),
  kc("banana", "fruiting", 1.05, "FAO-56 Table 12 (banana, indicative)", "reference_unvalidated", "Approximate late-season."),
  kc("banana", "harvest", 1.00, "FAO-56 Table 12 (banana, indicative)", "reference_unvalidated", "Approximate end-season."),

  // Coconut (palms) - FAO-56 Table 12 indicative mature palms ~1.00; limited stage detail.
  kc("coconut", "newly", 0.75, "FAO-56 Table 12 (coconut/palms, indicative)", "reference_unvalidated", "Approximate for young/establishing palms; FAO-56 gives limited stage detail."),
  kc("coconut", "growing", 0.95, "FAO-56 Table 12 (coconut/palms, indicative)", "reference_unvalidated", "Approximate for developing palms."),
  kc("coconut", "flowering", 1.00, "FAO-56 Table 12 (coconut/palms, indicative)", "reference_unvalidated", "Approximate mature canopy."),
  kc("coconut", "fruiting", 1.00, "FAO-56 Table 12 (coconut/palms, indicative)", "reference_unvalidated", "Approximate mature canopy."),
  kc("coconut", "harvest", 1.00, "FAO-56 Table 12 (coconut/palms, indicative)", "reference_unvalidated", "Approximate mature canopy."),

  // Wheat - FAO-56 Table 12 indicative Kc ini/mid/end ~0.30-0.70/1.15/0.25-0.40.
  kc("wheat", "newly", 0.40, "FAO-56 Table 12 (small grains/wheat, indicative)", "reference_unvalidated", "Approximate initial stage."),
  kc("wheat", "growing", 0.80, "FAO-56 Table 12 (small grains/wheat, indicative)", "reference_unvalidated", "Approximate development stage."),
  kc("wheat", "flowering", 1.15, "FAO-56 Table 12 (small grains/wheat, indicative)", "reference_unvalidated", "Approximate mid-season/heading."),
  kc("wheat", "fruiting", 0.80, "FAO-56 Table 12 (small grains/wheat, indicative)", "reference_unvalidated", "Approximate late-season/grain fill."),
  kc("wheat", "harvest", 0.35, "FAO-56 Table 12 (small grains/wheat, indicative)", "reference_unvalidated", "Approximate end-season/ripening."),

  // Maize - FAO-56 Table 12 indicative Kc ini/mid/end ~0.30/1.20/0.35-0.60.
  kc("maize", "newly", 0.30, "FAO-56 Table 12 (maize, indicative)", "reference_unvalidated", "Approximate initial stage."),
  kc("maize", "growing", 0.80, "FAO-56 Table 12 (maize, indicative)", "reference_unvalidated", "Approximate development stage."),
  kc("maize", "flowering", 1.20, "FAO-56 Table 12 (maize, indicative)", "reference_unvalidated", "Approximate mid-season/tasseling."),
  kc("maize", "fruiting", 0.90, "FAO-56 Table 12 (maize, indicative)", "reference_unvalidated", "Approximate late-season/grain fill."),
  kc("maize", "harvest", 0.50, "FAO-56 Table 12 (maize, indicative)", "reference_unvalidated", "Approximate end-season."),

  // Vegetables (generic) - FAO-56 Table 12 indicative averages; highly variable by species.
  kc("vegetables", "newly", 0.60, "FAO-56 Table 12 (vegetables, indicative average)", "reference_unvalidated", "Generic vegetable reference; actual Kc varies widely by crop/species."),
  kc("vegetables", "growing", 0.85, "FAO-56 Table 12 (vegetables, indicative average)", "reference_unvalidated", "Generic vegetable reference; actual Kc varies widely by crop/species."),
  kc("vegetables", "flowering", 1.05, "FAO-56 Table 12 (vegetables, indicative average)", "reference_unvalidated", "Generic vegetable reference; actual Kc varies widely by crop/species."),
  kc("vegetables", "fruiting", 0.95, "FAO-56 Table 12 (vegetables, indicative average)", "reference_unvalidated", "Generic vegetable reference; actual Kc varies widely by crop/species."),
  kc("vegetables", "harvest", 0.80, "FAO-56 Table 12 (vegetables, indicative average)", "reference_unvalidated", "Generic vegetable reference; actual Kc varies widely by crop/species."),

  // Sugarcane - FAO-56 Table 12 indicative Kc ini/mid/end ~0.40/1.25/0.75.
  kc("sugarcane", "newly", 0.40, "FAO-56 Table 12 (sugarcane, indicative)", "reference_unvalidated", "Approximate initial/planting stage."),
  kc("sugarcane", "growing", 0.85, "FAO-56 Table 12 (sugarcane, indicative)", "reference_unvalidated", "Approximate development/tillering stage."),
  kc("sugarcane", "flowering", 1.25, "FAO-56 Table 12 (sugarcane, indicative)", "reference_unvalidated", "Approximate mid-season/grand growth (not literal flowering)."),
  kc("sugarcane", "fruiting", 1.10, "FAO-56 Table 12 (sugarcane, indicative)", "reference_unvalidated", "Approximate late-season."),
  kc("sugarcane", "harvest", 0.75, "FAO-56 Table 12 (sugarcane, indicative)", "reference_unvalidated", "Approximate end-season/maturity."),

  // Cotton - FAO-56 Table 12 indicative Kc ini/mid/end ~0.35/1.15-1.20/0.50-0.70.
  kc("cotton", "newly", 0.35, "FAO-56 Table 12 (cotton, indicative)", "reference_unvalidated", "Approximate initial stage."),
  kc("cotton", "growing", 0.75, "FAO-56 Table 12 (cotton, indicative)", "reference_unvalidated", "Approximate development stage."),
  kc("cotton", "flowering", 1.15, "FAO-56 Table 12 (cotton, indicative)", "reference_unvalidated", "Approximate mid-season/flowering-boll."),
  kc("cotton", "fruiting", 0.90, "FAO-56 Table 12 (cotton, indicative)", "reference_unvalidated", "Approximate late-season/boll opening."),
  kc("cotton", "harvest", 0.60, "FAO-56 Table 12 (cotton, indicative)", "reference_unvalidated", "Approximate end-season."),

  // Rubber (Hevea brasiliensis), perennial plantation tree.
  // Defensible basis: FAO-56 tree-crop crop coefficient guidance and commonly reported rubber Kc ranges
  // (immature/limited canopy lower; mature/full-canopy stands ~0.95-1.00). Bhoomi stages are coarse
  // approximations of perennial establishment/canopy/production phases, NOT annual crop phenology stages.
  // Marked provisional: indicative only, requires local validation; not presented as scientifically validated.
  kc(
    "rubber",
    "newly",
    0.85,
    "Provisional indicative: FAO-56 tree-crop Kc guidance and reported rubber (Hevea brasiliensis) Kc ranges (lower for immature/limited canopy).",
    "provisional_unvalidated",
    "Perennial crop: 'newly' approximated as young/establishment phase (immature canopy). Coarse mapping, not annual phenology; requires local validation.",
    true,
  ),
  kc(
    "rubber",
    "growing",
    0.95,
    "Provisional indicative: FAO-56 tree-crop Kc guidance and reported rubber (Hevea brasiliensis) Kc ranges (developing toward mature canopy).",
    "provisional_unvalidated",
    "Perennial crop: 'growing' approximated as developing canopy/production phase. Coarse mapping, not annual phenology; requires local validation.",
    true,
  ),
  kc(
    "rubber",
    "flowering",
    1.00,
    "Provisional indicative: FAO-56 tree-crop Kc guidance and reported mature rubber (Hevea brasiliensis) Kc ~0.95-1.00.",
    "provisional_unvalidated",
    "Perennial crop: 'flowering' label approximated to mature/production canopy phase (rubber phenology differs). Requires local validation.",
    true,
  ),
  kc(
    "rubber",
    "fruiting",
    1.00,
    "Provisional indicative: FAO-56 tree-crop Kc guidance and reported mature rubber (Hevea brasiliensis) Kc ~0.95-1.00.",
    "provisional_unvalidated",
    "Perennial crop: 'fruiting' label approximated to mature/production canopy phase (rubber phenology differs). Requires local validation.",
    true,
  ),
  kc(
    "rubber",
    "harvest",
    1.00,
    "Provisional indicative: FAO-56 tree-crop Kc guidance and reported mature rubber (Hevea brasiliensis) Kc ~0.95-1.00.",
    "provisional_unvalidated",
    "Perennial crop: 'harvest' label approximated to tapping/production phase. Requires local validation.",
    true,
  ),

  // Black pepper (Piper nigrum), perennial vine/spice.
  // Defensible basis: published crop water-use studies for black pepper and FAO-56 crop coefficient concepts
  // (perennial vine with varying canopy/management). Not a FAO-56 tabulated pepper row; provided as
  // configurable provisional indicative values. Requires local validation.
  kc(
    "pepper",
    "newly",
    0.70,
    "Provisional indicative: based on published black pepper (Piper nigrum) crop water-use studies and FAO-56 coefficient concepts (establishment).",
    "provisional_unvalidated",
    "Perennial vine: 'newly' approximated as establishment/young vine. Provisional indicative value; requires local validation.",
    true,
  ),
  kc(
    "pepper",
    "growing",
    0.90,
    "Provisional indicative: based on published black pepper (Piper nigrum) crop water-use studies and FAO-56 coefficient concepts (development).",
    "provisional_unvalidated",
    "Perennial vine: 'growing' approximated as canopy development. Provisional indicative value; requires local validation.",
    true,
  ),
  kc(
    "pepper",
    "flowering",
    1.00,
    "Provisional indicative: based on published black pepper (Piper nigrum) crop water-use studies and FAO-56 coefficient concepts (peak).",
    "provisional_unvalidated",
    "Perennial vine: 'flowering' approximated as peak growth/flowering phase. Provisional indicative value; requires local validation.",
    true,
  ),
  kc(
    "pepper",
    "fruiting",
    1.00,
    "Provisional indicative: based on published black pepper (Piper nigrum) crop water-use studies and FAO-56 coefficient concepts (berry development).",
    "provisional_unvalidated",
    "Perennial vine: 'fruiting' approximated as berry development phase. Provisional indicative value; requires local validation.",
    true,
  ),
  kc(
    "pepper",
    "harvest",
    0.90,
    "Provisional indicative: based on published black pepper (Piper nigrum) crop water-use studies and FAO-56 coefficient concepts (late/harvest).",
    "provisional_unvalidated",
    "Perennial vine: 'harvest' approximated as late/harvest phase. Provisional indicative value; requires local validation.",
    true,
  ),
];

/**
 * Effective rainfall estimation method (reference): FAO/AGLW dependable rain empirical approximation.
 *   Pe = 0.6 * P - 10  for P <= 70 mm
 *   Pe = 0.8 * P - 24  for P > 70 mm
 * Pe bounded to [0, P]. Empirical and unvalidated for local conditions.
 */
export const EFFECTIVE_RAINFALL_METHOD = {
  name: "FAO/AGLW empirical effective rainfall approximation",
  source:
    "FAO/AGLW empirical formula (commonly used with CROPWAT; see FAO effective rainfall guidance). Reference only.",
  validationStatus: "reference_unvalidated" as ValidationStatus,
  provisional: false,
  notes:
    "Empirical; ignores runoff/infiltration dynamics, storm intensity, and soil storage. Use for indicative estimation only.",
  compute(pMm: number): number {
    if (!Number.isFinite(pMm) || pMm <= 0) return 0;
    const pe = pMm <= 70 ? 0.6 * pMm - 10 : 0.8 * pMm - 24;
    return Math.max(0, Math.min(pMm, pe));
  },
};

/** Reference irrigation efficiencies (NOT applied automatically). */
export const IRRIGATION_EFFICIENCY_REFERENCES: Array<SourcedValue<number> & { method: string }> = [
  {
    method: "surface",
    value: 0.6,
    unit: "fraction",
    source: "FAO/typical surface irrigation efficiency reference range",
    validationStatus: "reference_unvalidated",
    notes: "Typical reference ~0.60; actual varies widely.",
  },
  {
    method: "sprinkler",
    value: 0.75,
    unit: "fraction",
    source: "FAO/typical sprinkler irrigation efficiency reference range",
    validationStatus: "reference_unvalidated",
    notes: "Typical reference ~0.75; actual varies widely.",
  },
  {
    method: "drip",
    value: 0.9,
    unit: "fraction",
    source: "FAO/typical drip/micro irrigation efficiency reference range",
    validationStatus: "reference_unvalidated",
    notes: "Typical reference ~0.90; actual varies widely.",
  },
];

/** No default efficiency applied: must be explicitly configured/validated for gross requirement. */
export const CONFIGURED_IRRIGATION_EFFICIENCY: SourcedValue<number> | null = null;

/** Area unit conversions to square metres. Only known units are converted; others make area unavailable. */
export const AREA_TO_SQM: Record<string, SourcedValue<number>> = {
  acres: {
    value: 4046.8564224,
    unit: "m²/acre",
    source: "International acre definition",
    validationStatus: "reference_unvalidated",
    notes: "Standard unit conversion.",
  },
  acre: {
    value: 4046.8564224,
    unit: "m²/acre",
    source: "International acre definition",
    validationStatus: "reference_unvalidated",
    notes: "Standard unit conversion.",
  },
  hectares: {
    value: 10000,
    unit: "m²/ha",
    source: "SI hectare definition",
    validationStatus: "reference_unvalidated",
    notes: "Standard unit conversion.",
  },
  hectare: {
    value: 10000,
    unit: "m²/ha",
    source: "SI hectare definition",
    validationStatus: "reference_unvalidated",
    notes: "Standard unit conversion.",
  },
  ha: {
    value: 10000,
    unit: "m²/ha",
    source: "SI hectare definition",
    validationStatus: "reference_unvalidated",
    notes: "Standard unit conversion.",
  },
  cents: {
    value: 40.468564224,
    unit: "m²/cent",
    source: "Indian cent (1/100 acre)",
    validationStatus: "reference_unvalidated",
    notes: "Standard regional unit conversion; confirm local definition if applicable.",
  },
  cent: {
    value: 40.468564224,
    unit: "m²/cent",
    source: "Indian cent (1/100 acre)",
    validationStatus: "reference_unvalidated",
    notes: "Standard regional unit conversion; confirm local definition if applicable.",
  },
  sqm: { value: 1, unit: "m²/m²", source: "Identity", validationStatus: "reference_unvalidated" },
  sq_m: { value: 1, unit: "m²/m²", source: "Identity", validationStatus: "reference_unvalidated" },
  square_meters: { value: 1, unit: "m²/m²", source: "Identity", validationStatus: "reference_unvalidated" },
  square_metres: { value: 1, unit: "m²/m²", source: "Identity", validationStatus: "reference_unvalidated" },
  m2: { value: 1, unit: "m²/m²", source: "Identity", validationStatus: "reference_unvalidated" },
};

export function normalizeKey(v: unknown): string {
  return String(v ?? "").trim().toLowerCase();
}

export function normalizeCropKey(v: unknown): string {
  const c = normalizeKey(v).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return CROP_ALIASES[c] || c;
}

export function normalizeStageKey(v: unknown): { stage: string; alias?: { from: string; to: BhoomiStage; reason: string; source: string } } {
  const s = normalizeKey(v).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if ((BHOOMI_STAGES as readonly string[]).includes(s)) return { stage: s };
  const alias = STAGE_ALIASES[s];
  if (alias) return { stage: alias.mapsTo, alias: { from: s, to: alias.mapsTo, reason: alias.reason, source: alias.source } };
  return { stage: s };
}

export function findKc(crop: unknown, stage: unknown): KcLookup | null {
  const c = normalizeCropKey(crop);
  const sInfo = normalizeStageKey(stage);
  const s = sInfo.stage;
  if (!c || !s) return null;

  const direct = CROP_KC_TABLE.find((e) => e.crop === c && e.stage === s);
  if (direct) {
    return {
      entry: direct,
      matchedCrop: direct.crop,
      matchedStage: direct.stage,
      inputStage: normalizeKey(stage),
      normalized: Boolean(sInfo.alias),
      normalization: sInfo.alias,
    };
  }

  return null;
}

export function convertAreaToSqm(
  areaValue: unknown,
  areaUnit: unknown,
): { sqm: number; conversion: SourcedValue<number> } | { sqm: null; reason: string } {
  const raw = String(areaValue ?? "").trim();
  const num = Number(raw);
  if (!raw || !Number.isFinite(num) || num <= 0) {
    return { sqm: null, reason: "Farm area is missing or not a positive number." };
  }
  const unitKey = normalizeKey(areaUnit).replace(/[\s-]+/g, "_");
  const conv = AREA_TO_SQM[unitKey] || AREA_TO_SQM[unitKey.replace(/s$/, "")];
  if (!conv) {
    return {
      sqm: null,
      reason: `Farm area unit '${String(areaUnit ?? "").trim() || "(empty)"}' is not supported for conversion to square metres.`,
    };
  }
  return { sqm: num * conv.value, conversion: conv };
}
