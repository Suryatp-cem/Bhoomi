"""Agronomic irrigation decision module for BHOOMI.

Implements a transparent FAO-56 single-crop-coefficient water-balance decision
support. Only uses available, verified inputs. Never invents Kc values, soil
properties, root depth, irrigation efficiency, rainfall, sensor readings or
thresholds. Returns `insufficient_data` with exactly what is missing when the
available data cannot support a reliable decision.

This module is intentionally separated from the Random Forest v1 service so it
can be tested and reasoned about independently.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

# FAO/AGLW empirical effective rainfall approximation.
#   Pe = 0.6 * P - 10  for P <= 70 mm
#   Pe = 0.8 * P - 24  for P > 70 mm
# Pe bounded to [0, P]. Empirical and unvalidated for local conditions.
def effective_rainfall_precipitation_pe(rain_mm: float) -> float:
    if not isinstance(rain_mm, (int, float)) or rain_mm <= 0:
        return 0.0
    pe = (0.6 * rain_mm - 10.0) if rain_mm <= 70.0 else (0.8 * rain_mm - 24.0)
    return max(0.0, min(rain_mm, pe))


@dataclass
class MissingItem:
    field: str
    reason: str


@dataclass
class SourcedValue:
    value: Any
    unit: Optional[str] = None
    source: str = ""
    validation_status: str = "not_configured"
    provisional: bool = False
    notes: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "value": self.value,
            "unit": self.unit,
            "source": self.source,
            "validation_status": self.validation_status,
            "provisional": self.provisional,
            "notes": self.notes,
        }


@dataclass
class KcLookupResult:
    value: float
    crop: str
    stage: str
    matched_crop: str
    matched_stage: str
    input_stage: str
    normalized: bool = False
    normalization_reason: Optional[str] = None
    normalization_source: Optional[str] = None
    validation_status: str = "not_configured"
    provisional: bool = False
    notes: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "value": self.value,
            "crop": self.crop,
            "stage": self.stage,
            "matched_crop": self.matched_crop,
            "matched_stage": self.matched_stage,
            "input_stage": self.input_stage,
            "normalized": self.normalized,
            "normalization_reason": self.normalization_reason,
            "normalization_source": self.normalization_source,
            "validation_status": self.validation_status,
            "provisional": self.provisional,
            "notes": self.notes,
        }


@dataclass
class AgronomicInputs:
    """Inputs as read from existing records; never fabricated."""
    crop_name: Optional[str] = None
    growth_stage: Optional[str] = None
    soil_type: Optional[str] = None
    farm_area: Optional[str] = None
    area_unit: Optional[str] = None
    location: Optional[str] = None
    coordinates: Optional[Dict[str, Any]] = None


@dataclass
class Calculation:
    et0: Optional[Dict[str, Any]] = None
    kc: Optional[KcLookupResult] = None
    etc_mm: Optional[float] = None
    rainfall_mm: Optional[float] = None
    effective_rainfall_mm: Optional[float] = None
    effective_rainfall_method: Optional[Dict[str, Any]] = None
    net_irrigation_mm: Optional[float] = None
    irrigation_efficiency: Optional[SourcedValue] = None
    gross_irrigation_mm: Optional[float] = None
    area_sqm: Optional[float] = None
    area_conversion: Optional[SourcedValue] = None
    net_volume_litres: Optional[float] = None
    gross_volume_litres: Optional[float] = None
    # Soil water balance (only when soil params + moisture available)
    taw_mm: Optional[float] = None
    raw_mm: Optional[float] = None
    current_depletion_mm: Optional[float] = None
    depletion_fraction: Optional[float] = None
    soil_moisture_pct: Optional[float] = None
    soil_water_available_mm: Optional[float] = None
    # Previous irrigation
    previous_irrigation_mm: Optional[float] = None
    previous_irrigation_source: Optional[str] = None


@dataclass
class AgronomicResult:
    decision: str  # irrigation_recommended | irrigation_not_recommended | insufficient_data
    explanation: str
    status: str  # ok | partial | insufficient_data
    inputs: AgronomicInputs
    calculation: Calculation
    missing: List[MissingItem]
    assumptions: List[str]
    notes: List[str]
    provisional: bool = False
    computed_at: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return {
            "decision": self.decision,
            "explanation": self.explanation,
            "status": self.status,
            "inputs": {
                "crop_name": self.inputs.crop_name,
                "growth_stage": self.inputs.growth_stage,
                "soil_type": self.inputs.soil_type,
                "farm_area": self.inputs.farm_area,
                "area_unit": self.inputs.area_unit,
                "location": self.inputs.location,
                "coordinates": self.inputs.coordinates,
            },
            "calculation": {
                "et0": self.calculation.et0,
                "kc": self.calculation.kc.to_dict() if self.calculation.kc else None,
                "etc_mm": self.calculation.etc_mm,
                "rainfall_mm": self.calculation.rainfall_mm,
                "effective_rainfall_mm": self.calculation.effective_rainfall_mm,
                "effective_rainfall_method": self.calculation.effective_rainfall_method,
                "net_irrigation_mm": self.calculation.net_irrigation_mm,
                "irrigation_efficiency": self.calculation.irrigation_efficiency.to_dict() if self.calculation.irrigation_efficiency else None,
                "gross_irrigation_mm": self.calculation.gross_irrigation_mm,
                "area_sqm": self.calculation.area_sqm,
                "area_conversion": self.calculation.area_conversion.to_dict() if self.calculation.area_conversion else None,
                "net_volume_litres": self.calculation.net_volume_litres,
                "gross_volume_litres": self.calculation.gross_volume_litres,
                "taw_mm": self.calculation.taw_mm,
                "raw_mm": self.calculation.raw_mm,
                "current_depletion_mm": self.calculation.current_depletion_mm,
                "depletion_fraction": self.calculation.depletion_fraction,
                "soil_moisture_pct": self.calculation.soil_moisture_pct,
                "soil_water_available_mm": self.calculation.soil_water_available_mm,
                "previous_irrigation_mm": self.calculation.previous_irrigation_mm,
                "previous_irrigation_source": self.calculation.previous_irrigation_source,
            },
            "missing": [m.__dict__ for m in self.missing],
            "assumptions": self.assumptions,
            "notes": self.notes,
            "provisional": self.provisional,
            "computed_at": self.computed_at,
        }


def _is_finite_coord(lat: Any, lon: Any) -> bool:
    return (
        isinstance(lat, (int, float))
        and isinstance(lon, (int, float))
        and lat is not None
        and lon is not None
        and -90 <= lat <= 90
        and -180 <= lon <= 180
    )


# Crop/stage normalization to reuse existing configured Kc entries only (no new coefficients).
_CROP_ALIASES = {
    "paddy": "rice",
    "paddy rice": "rice",
    "black pepper": "pepper",
    "rubber tree": "rubber",
    "rubber trees": "rubber",
    "hevea": "rubber",
    "plantain": "banana",
    "corn": "maize",
    "vegetable": "vegetables",
}

_STAGE_ALIASES = {
    "vegetative": ("growing", "Recorded stage 'vegetative' approximated to configured stage 'growing' (coarse FAO-56 development phase equivalence)."),
    "tillering": ("growing", "Recorded stage 'tillering' approximated to configured stage 'growing' (cereal development phase equivalence)."),
    "seedling": ("newly", "Recorded stage 'seedling' approximated to configured stage 'newly' (establishment/initial)."),
    "planting": ("newly", "Recorded stage 'planting' approximated to configured stage 'newly' (establishment/initial)."),
    "initial": ("newly", "Recorded stage 'initial' approximated to configured stage 'newly'."),
    "development": ("growing", "Recorded stage 'development' approximated to configured stage 'growing'."),
    "mid-season": ("flowering", "Recorded stage 'mid-season' approximated to configured stage 'flowering' (mid-season/peak)."),
    "midseason": ("flowering", "Recorded stage 'midseason' approximated to configured stage 'flowering' (mid-season/peak)."),
    "late": ("fruiting", "Recorded stage 'late' approximated to configured stage 'fruiting' (late-season)."),
    "maturity": ("harvest", "Recorded stage 'maturity' approximated to configured stage 'harvest'."),
    "mature": ("harvest", "Recorded stage 'mature' approximated to configured stage 'harvest'."),
}

def _normalize_crop_key(crop_name: str) -> tuple[str, Optional[str]]:
    c = " ".join(crop_name.strip().lower().replace("_", " ").replace("-", " ").split())
    mapped = _CROP_ALIASES.get(c)
    if mapped:
        return mapped, f"Crop name normalized for Kc lookup: '{crop_name}' → '{mapped}' (existing configured Kc reused; no coefficient changed)."
    return c, None

def _normalize_stage_key(stage: str) -> tuple[str, Optional[str]]:
    s = " ".join(stage.strip().lower().replace("_", " ").replace("-", " ").split())
    alias = _STAGE_ALIASES.get(s)
    if alias:
        return alias[0], alias[1] + " Existing configured Kc reused; approximate, unvalidated."
    return s, None


def _build_kc_lookup(
    crop_name: Optional[str],
    growth_stage: Optional[str],
    kc_table: List[Dict[str, Any]],
) -> tuple[Optional[KcLookupResult], List[str], List[str]]:
    """Find Kc from a configured table of entries. Returns (lookup, assumptions, notes)."""
    assumptions: List[str] = []
    notes: List[str] = []
    if not crop_name or not growth_stage:
        return None, assumptions, notes

    c_norm, crop_note = _normalize_crop_key(crop_name)
    s_norm, stage_note = _normalize_stage_key(growth_stage)
    if crop_note:
        notes.append(crop_note)
    if stage_note:
        assumptions.append(stage_note)
        notes.append(f"Stage mapping applied for Kc lookup: '{growth_stage}' → '{s_norm}' (existing configured Kc reused).")

    matched: Optional[Dict[str, Any]] = None
    for entry in kc_table:
        if entry.get("crop") == c_norm and entry.get("stage") == s_norm:
            matched = entry
            break

    if not matched:
        return None, assumptions, notes

    value = matched["kc"]["value"]
    provisional = bool(matched.get("kc", {}).get("provisional", False)) or matched.get("kc", {}).get("validation_status") == "provisional_unvalidated"

    normalized = (c_norm != crop_name.strip().lower()) or (s_norm != growth_stage.strip().lower())
    lookup = KcLookupResult(
        value=value,
        crop=c_norm,
        stage=s_norm,
        matched_crop=matched.get("crop", c_norm),
        matched_stage=matched.get("stage", s_norm),
        input_stage=growth_stage.strip().lower(),
        normalized=normalized,
        normalization_reason=stage_note,
        normalization_source=matched.get("kc", {}).get("source"),
        validation_status=matched.get("kc", {}).get("validation_status", "not_configured"),
        provisional=provisional,
        notes=matched.get("kc", {}).get("notes"),
    )
    assumptions.append(
        f"Kc={value} from configured reference entry (crop '{lookup.matched_crop}', stage '{lookup.matched_stage}'); "
        f"source: {matched.get('kc', {}).get('source', 'unknown')}. Reference/indicative value, not locally validated."
    )
    if provisional:
        assumptions.append(
            f"Kc={value} is a PROVISIONAL, indicative parameter for crop '{lookup.matched_crop}', stage '{lookup.matched_stage}'; "
            "not scientifically validated for this farm/management; use as provisional estimate only."
        )
    return lookup, assumptions, notes


def compute_agronomic_decision(
    *,
    farm_record_id: Optional[int],
    farm_name: Optional[str],
    crop_name: Optional[str],
    growth_stage: Optional[str],
    soil_type: Optional[str],
    farm_area: Optional[str],
    area_unit: Optional[str],
    location: Optional[str],
    coordinates: Optional[Dict[str, Any]],
    et0: Optional[Dict[str, Any]],  # from Open-Meteo or similar: {et0Mm, date, source, ...}
    rainfall_mm: Optional[float],  # from weather data source
    kc_table: List[Dict[str, Any]],  # configured Kc entries (from waterRequirementParams equivalent)
    soil_moisture_pct: Optional[float],  # latest valid sensor moisture (%)
    soil_water_mm_per_m: Optional[float],  # TAW per metre depth (TAW / root_depth_m) when configured
    root_depth_m: Optional[float],  # configured root depth in metres
    depletion_fraction: Optional[float],  # configured allowable depletion fraction (p)
    previous_irrigation_mm: Optional[float],  # from irrigation_events / water application records
    previous_irrigation_source: Optional[str],
    area_sqm: Optional[float],
    area_source: Optional[str],
    irrigation_efficiency: Optional[SourcedValue],
) -> AgronomicResult:
    """Compute the agronomic irrigation decision using available inputs only."""
    missing: List[MissingItem] = []
    assumptions: List[str] = []
    notes: List[str] = []
    provisional = False

    inputs = AgronomicInputs(
        crop_name=crop_name,
        growth_stage=growth_stage,
        soil_type=soil_type,
        farm_area=farm_area,
        area_unit=area_unit,
        location=location,
        coordinates=coordinates,
    )

    calc = Calculation()

    # --- ET0 ---
    if et0 and isinstance(et0, dict) and isinstance(et0.get("et0Mm"), (int, float)):
        calc.et0 = {
            "date": et0.get("date"),
            "et0Mm": float(et0["et0Mm"]),
            "source": et0.get("source", "ET0 data source"),
            "source_url": et0.get("sourceUrl"),
            "validation_status": et0.get("validation_status", "reference_unvalidated"),
        }
        assumptions.append(
            f"ET0 = {calc.et0['et0Mm']} mm for {calc.et0.get('date', '')} from {calc.et0['source']} (FAO-56 Penman-Monteith)."
        )
    else:
        missing.append(
            MissingItem(
                field="et0",
                reason="Reference evapotranspiration (ET0) is unavailable from the data source; ETc cannot be calculated.",
            )
        )

    # --- Kc / ETc ---
    kc_lookup, kc_assumptions, kc_notes = _build_kc_lookup(crop_name, growth_stage, kc_table)
    assumptions.extend(kc_assumptions)
    notes.extend(kc_notes)
    if kc_lookup:
        calc.kc = kc_lookup
        provisional = provisional or kc_lookup.provisional
        if calc.et0:
            calc.etc_mm = calc.et0["et0Mm"] * kc_lookup.value
            assumptions.append(f"ETc = ET0 × Kc = {calc.et0['et0Mm']} × {kc_lookup.value} = {calc.etc_mm:.2f} mm (FAO-56 single crop coefficient).")
    else:
        if crop_name and growth_stage:
            missing.append(
                MissingItem(
                    field="kc",
                    reason=f"No configured crop coefficient (Kc) for crop '{crop_name}' and growth stage '{growth_stage}'. Cannot calculate ETc without inventing coefficients.",
                )
            )

    # --- Rainfall / effective rainfall ---
    if rainfall_mm is not None and isinstance(rainfall_mm, (int, float)):
        calc.rainfall_mm = float(rainfall_mm)
        calc.effective_rainfall_mm = effective_rainfall_precipitation_pe(calc.rainfall_mm)
        calc.effective_rainfall_method = {
            "name": "FAO/AGLW empirical effective rainfall approximation",
            "source": "FAO/AGLW empirical formula (reference only).",
            "validation_status": "reference_unvalidated",
            "provisional": False,
            "notes": "Empirical; ignores runoff/infiltration dynamics, storm intensity, and soil storage.",
        }
        assumptions.append(
            f"Effective rainfall (Pe) estimated from {calc.rainfall_mm} mm precipitation = {calc.effective_rainfall_mm:.2f} mm."
        )
    else:
        missing.append(
            MissingItem(
                field="rainfall",
                reason="Daily rainfall/precipitation is unavailable from the data source; effective rainfall cannot be computed.",
            )
        )

    # --- Net irrigation (ETc - Pe) ---
    if calc.etc_mm is not None and calc.effective_rainfall_mm is not None:
        calc.net_irrigation_mm = max(0.0, calc.etc_mm - calc.effective_rainfall_mm)
        assumptions.append(
            f"Net irrigation requirement = max(ETc − Pe, 0) = max({calc.etc_mm:.2f} − {calc.effective_rainfall_mm:.2f}, 0) = {calc.net_irrigation_mm:.2f} mm."
        )
    elif calc.etc_mm is not None:
        # ETc available but rainfall missing -> cannot compute net requirement reliably.
        missing.append(
            MissingItem(
                field="rainfall",
                reason="Rainfall is missing; net irrigation requirement (ETc − Pe) cannot be computed without inventing rainfall.",
            )
        )

    # --- Soil water balance (only when soil params + moisture available) ---
    has_soil_balance = (
        soil_water_mm_per_m is not None
        and root_depth_m is not None
        and root_depth_m > 0
        and soil_moisture_pct is not None
        and depletion_fraction is not None
    )
    if has_soil_balance:
        calc.taw_mm = soil_water_mm_per_m * root_depth_m
        calc.raw_mm = calc.taw_mm * depletion_fraction
        # Approximate current soil water content from moisture % relative to field capacity is not
        # available, so we express depletion relative to TAW using moisture as a proxy where possible.
        # Without field capacity / wilting point we cannot derive absolute depletion from % alone;
        # we record the moisture value and note the limitation.
        calc.soil_moisture_pct = soil_moisture_pct
        calc.soil_water_available_mm = (soil_moisture_pct / 100.0) * calc.taw_mm
        calc.current_depletion_mm = calc.taw_mm - calc.soil_water_available_mm
        calc.depletion_fraction_used = calc.current_depletion_mm / calc.taw_mm if calc.taw_mm and calc.taw_mm > 0 else None
        assumptions.append(
            f"Soil water balance: TAW = {calc.taw_mm:.2f} mm, RAW = {calc.raw_mm:.2f} mm (p={depletion_fraction}), "
            f"soil moisture = {soil_moisture_pct}%, estimated available water = {calc.soil_water_available_mm:.2f} mm, "
            f"estimated depletion = {calc.current_depletion_mm:.2f} mm."
        )
        notes.append(
            "Soil water availability is estimated from moisture % × TAW; absolute depletion requires field capacity "
            "and wilting point which are not configured. Treat soil-water figures as indicative only."
        )
        provisional = True
    else:
        if soil_moisture_pct is None:
            missing.append(
                MissingItem(
                    field="soil_moisture",
                    reason="Soil moisture reading is unavailable; soil water balance cannot be computed.",
                )
            )
        if soil_water_mm_per_m is None or root_depth_m is None:
            missing.append(
                MissingItem(
                    field="soil_parameters",
                    reason="Soil water-holding capacity (TAW per metre) and root depth are not configured; soil water balance unavailable.",
                )
            )
        if depletion_fraction is None:
            missing.append(
                MissingItem(
                    field="allowable_depletion",
                    reason="Allowable depletion fraction (p) is not configured; RAW cannot be computed.",
                )
            )

    # --- Previous irrigation ---
    if previous_irrigation_mm is not None and isinstance(previous_irrigation_mm, (int, float)):
        calc.previous_irrigation_mm = float(previous_irrigation_mm)
        calc.previous_irrigation_source = previous_irrigation_source
        assumptions.append(
            f"Previous irrigation / water application: {calc.previous_irrigation_mm:.2f} mm ({calc.previous_irrigation_source or 'source not recorded'})."
        )

    # --- Area / volume ---
    if area_sqm is not None and area_sqm > 0:
        calc.area_sqm = area_sqm
        calc.area_conversion = SourcedValue(value=1.0, unit="m²/m²", source=area_source or "area provided", validation_status="reference_unvalidated")
        if calc.net_irrigation_mm is not None:
            calc.net_volume_litres = calc.net_irrigation_mm * area_sqm
        if calc.gross_irrigation_mm is not None:
            calc.gross_volume_litres = calc.gross_irrigation_mm * area_sqm
        assumptions.append("Water volume = depth (mm) × area (m²); 1 mm over 1 m² = 1 litre.")
    elif calc.net_irrigation_mm is not None:
        missing.append(
            MissingItem(
                field="farm_area",
                reason="Farm area is missing; water volume (litres) cannot be calculated.",
            )
        )

    # --- Irrigation efficiency / gross ---
    calc.irrigation_efficiency = irrigation_efficiency
    if irrigation_efficiency and irrigation_efficiency.value and irrigation_efficiency.value > 0:
        if calc.net_irrigation_mm is not None:
            calc.gross_irrigation_mm = calc.net_irrigation_mm / irrigation_efficiency.value
            assumptions.append(
                f"Gross irrigation = Net / efficiency = {calc.net_irrigation_mm:.2f} / {irrigation_efficiency.value} = {calc.gross_irrigation_mm:.2f} mm."
            )
    elif calc.net_irrigation_mm is not None:
        missing.append(
            MissingItem(
                field="irrigation_efficiency",
                reason="Irrigation application efficiency is not configured/validated; gross irrigation requirement cannot be computed.",
            )
        )

    # --- Decision ---
    # We can make a yes/no decision only when:
    #   - net irrigation requirement is computable (ETc and Pe available), AND
    #   - soil water balance is computable (depletion vs RAW), OR net irrigation > 0 alone indicates need.
    #
    # Conservative rule: recommend irrigation only when we have enough evidence that the crop needs water
    # and the soil is depleted relative to RAW (or net irrigation > 0 with moisture balance available).
    # Otherwise -> insufficient_data. Never force a yes/no.

    decision = "insufficient_data"
    explanation_parts: List[str] = []

    has_net_req = calc.net_irrigation_mm is not None
    has_soil_balance = calc.current_depletion_mm is not None and calc.raw_mm is not None

    if has_net_req and has_soil_balance:
        # Both water requirement and soil depletion known.
        need_from_balance = calc.current_depletion_mm >= calc.raw_mm
        net_need = calc.net_irrigation_mm > 0
        if need_from_balance and net_need:
            decision = "irrigation_recommended"
            explanation_parts.append(
                f"Soil depletion ({calc.current_depletion_mm:.2f} mm) is at/above allowable depletion "
                f"({calc.raw_mm:.2f} mm) and net irrigation requirement ({calc.net_irrigation_mm:.2f} mm) is positive."
            )
        elif not net_need:
            decision = "irrigation_not_recommended"
            explanation_parts.append(
                f"Net irrigation requirement is {calc.net_irrigation_mm:.2f} mm (ETc ≤ effective rainfall); "
                "irrigation is not required by the water balance."
            )
        else:
            # net_need > 0 but depletion < RAW: not yet at allowable depletion.
            decision = "irrigation_not_recommended"
            explanation_parts.append(
                f"Net irrigation requirement is {calc.net_irrigation_mm:.2f} mm but estimated soil depletion "
                f"({calc.current_depletion_mm:.2f} mm) is below allowable depletion ({calc.raw_mm:.2f} mm)."
            )
    elif has_net_req and not has_soil_balance:
        # We know ETc - Pe but not soil state. Cannot reliably decide yes/no without soil water info.
        if calc.net_irrigation_mm == 0:
            decision = "irrigation_not_recommended"
            explanation_parts.append(
                f"Net irrigation requirement is {calc.net_irrigation_mm:.2f} mm (ETc ≤ effective rainfall); "
                "irrigation is not required by the water balance. Soil moisture balance data unavailable."
            )
        else:
            decision = "insufficient_data"
            explanation_parts.append(
                f"Net irrigation requirement is {calc.net_irrigation_mm:.2f} mm but soil water balance "
                "(depletion vs allowable depletion) cannot be computed; cannot confirm irrigation need."
            )
    else:
        # No net requirement computable.
        decision = "insufficient_data"
        explanation_parts.append("Essential inputs (ET0, Kc, rainfall) are missing; irrigation decision cannot be calculated.")

    explanation = " ".join(explanation_parts)

    # Status
    has_any_quantity = any(
        v is not None
        for v in [
            calc.etc_mm, calc.effective_rainfall_mm, calc.net_irrigation_mm,
            calc.gross_irrigation_mm, calc.net_volume_litres, calc.gross_volume_litres,
            calc.taw_mm, calc.raw_mm, calc.current_depletion_mm,
        ]
    )
    if not has_any_quantity:
        status = "insufficient_data"
    elif decision == "insufficient_data":
        status = "insufficient_data"
    else:
        status = "ok"

    notes.append(
        "All parameters are indicative/reference only and not site-validated. Results are decision support, not scientific validation."
    )

    return AgronomicResult(
        decision=decision,
        explanation=explanation,
        status=status,
        inputs=inputs,
        calculation=calc,
        missing=missing,
        assumptions=assumptions,
        notes=notes,
        provisional=provisional,
        computed_at="",  # set by caller
    )


def build_result_dict(result: AgronomicResult, computed_at: str) -> Dict[str, Any]:
    d = result.to_dict()
    d["computed_at"] = computed_at
    d["provisional"] = result.provisional
    return d
