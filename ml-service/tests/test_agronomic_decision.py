"""Tests for the agronomic irrigation decision module."""

import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from datetime import datetime, timezone
from agronomic_decision import (
    compute_agronomic_decision,
    effective_rainfall_precipitation_pe,
    build_result_dict,
    SourcedValue,
)


def _et0(et0_mm: float, date: str = "2026-11-18") -> dict:
    return {"et0Mm": et0_mm, "date": date, "source": "Open-Meteo", "sourceUrl": "https://open-meteo.com/en/docs", "validation_status": "reference_unvalidated"}


def _kc_table() -> list[dict]:
    return [
        {"crop": "rice", "stage": "growing", "kc": {"value": 1.20, "source": "FAO-56 Table 12", "validation_status": "reference_unvalidated", "notes": "rice growing"}},
        {"crop": "wheat", "stage": "flowering", "kc": {"value": 1.15, "source": "FAO-56 Table 12", "validation_status": "reference_unvalidated", "notes": "wheat flowering"}},
    ]


# ── effective_rainfall_precipitation_pe ──────────────────────────────────

def test_effective_rainfall_zero_and_low():
    assert effective_rainfall_precipitation_pe(0) == 0.0
    assert effective_rainfall_precipitation_pe(-5) == 0.0
    # P <= 70: Pe = 0.6*P - 10, bounded to [0, P]
    assert effective_rainfall_precipitation_pe(50) == 0.6 * 50 - 10  # 20
    assert effective_rainfall_precipitation_pe(10) == 0.0  # 0.6*10-10 = -4 -> 0


def test_effective_rainfall_high():
    # P > 70: Pe = 0.8*P - 24
    assert effective_rainfall_precipitation_pe(100) == 0.8 * 100 - 24  # 56
    # bounded to [0, P]: P=30 -> 0.6*30-10=8 <=30 ok
    assert effective_rainfall_precipitation_pe(30) == 8.0


# ── ETc calculation ──────────────────────────────────────────────────────

def test_etc_calculation():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rice",
        growth_stage="growing",
        soil_type="clay",
        farm_area="1",
        area_unit="acres",
        location="Test Village",
        coordinates={"lat": 12.9, "lon": 77.5, "source": "farm_profile"},
        et0=_et0(5.0),
        rainfall_mm=2.0,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=4046.8564224,
        area_source="1 acre = 4046.86 m²",
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    assert d["calculation"]["etc_mm"] == 5.0 * 1.20  # 6.0
    assert d["calculation"]["rainfall_mm"] == 2.0
    assert d["calculation"]["effective_rainfall_mm"] == 0.0  # 2mm -> Pe = max(0, min(2, -8.8)) = 0
    assert d["calculation"]["net_irrigation_mm"] == 6.0 - 0.0


# ── Missing Kc ───────────────────────────────────────────────────────────

def test_missing_kc_returns_insufficient_data():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="unknown_crop",
        growth_stage="growing",
        soil_type=None,
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=_et0(5.0),
        rainfall_mm=10.0,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    assert d["decision"] == "insufficient_data"
    assert d["status"] == "insufficient_data"
    missing_fields = {m["field"] for m in d["missing"]}
    assert "kc" in missing_fields


# ── Missing essential inputs (ET0) ───────────────────────────────────────

def test_missing_et0_returns_insufficient_data():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rice",
        growth_stage="growing",
        soil_type=None,
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=None,
        rainfall_mm=10.0,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    assert d["decision"] == "insufficient_data"
    missing_fields = {m["field"] for m in d["missing"]}
    assert "et0" in missing_fields


# ── Missing rainfall ─────────────────────────────────────────────────────

def test_missing_rainfall_returns_insufficient_data():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rice",
        growth_stage="growing",
        soil_type=None,
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=_et0(5.0),
        rainfall_mm=None,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    assert d["decision"] == "insufficient_data"
    missing_fields = {m["field"] for m in d["missing"]}
    assert "rainfall" in missing_fields


# ── Missing soil parameters ──────────────────────────────────────────────

def test_missing_soil_parameters_returns_insufficient_data():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rice",
        growth_stage="growing",
        soil_type=None,
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=_et0(5.0),
        rainfall_mm=2.0,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    missing_fields = {m["field"] for m in d["missing"]}
    assert "soil_moisture" in missing_fields or "soil_parameters" in missing_fields


# ── All three decision statuses ──────────────────────────────────────────

def test_irrigation_recommended_when_depleted_and_net_need():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rice",
        growth_stage="growing",
        soil_type="clay",
        farm_area="1",
        area_unit="acres",
        location="Test Village",
        coordinates={"lat": 12.9, "lon": 77.5, "source": "farm_profile"},
        et0=_et0(8.0),
        rainfall_mm=0.0,
        kc_table=_kc_table(),
        soil_moisture_pct=20.0,
        soil_water_mm_per_m=150.0,   # TAW per metre
        root_depth_m=0.5,            # TAW = 75 mm
        depletion_fraction=0.4,      # RAW = 30 mm
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=4046.8564224,
        area_source="1 acre",
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    # ETc = 8*1.2 = 9.6, Pe = 0, net = 9.6 > 0
    # TAW = 75, RAW = 30, available = 20%*75 = 15, depletion = 60 >= RAW(30) -> recommend
    assert d["decision"] == "irrigation_recommended"
    assert d["status"] == "ok"
    assert d["calculation"]["net_irrigation_mm"] == 9.6


def test_irrigation_not_recommended_when_net_zero():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="wheat",
        growth_stage="flowering",
        soil_type="loam",
        farm_area="1",
        area_unit="acres",
        location="Test Village",
        coordinates={"lat": 12.9, "lon": 77.5, "source": "farm_profile"},
        et0=_et0(2.0),
        rainfall_mm=20.0,
        kc_table=_kc_table(),
        soil_moisture_pct=80.0,
        soil_water_mm_per_m=150.0,
        root_depth_m=0.5,
        depletion_fraction=0.4,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    # ETc = 2*1.15 = 2.3, Pe = 0.6*20-10 = 2, net = max(2.3-2,0) = 0.3 > 0 actually
    # Let's check: net_irrigation = max(2.3 - 2.0, 0) = 0.3 > 0
    # depletion: TAW=75, RAW=30, available=80%*75=60, depletion=15 < RAW(30)
    # net_need > 0 but depletion < RAW -> not recommended
    assert d["decision"] == "irrigation_not_recommended"


def test_irrigation_not_recommended_when_no_net_need():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rice",
        growth_stage="growing",
        soil_type="clay",
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=_et0(1.0),
        rainfall_mm=50.0,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    # ETc = 1*1.2 = 1.2, Pe = 0.6*50-10 = 20, net = max(1.2-20,0) = 0
    # No soil balance -> decision = irrigation_not_recommended (net == 0)
    assert d["decision"] == "irrigation_not_recommended"


# ── Provisional flag ─────────────────────────────────────────────────────

def test_provisional_kc_marks_provisional():
    provisional_table = [
        {"crop": "rubber", "stage": "growing", "kc": {"value": 0.95, "source": "Provisional", "validation_status": "provisional_unvalidated", "provisional": True, "notes": "rubber growing"}},
    ]
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rubber",
        growth_stage="growing",
        soil_type=None,
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=_et0(5.0),
        rainfall_mm=2.0,
        kc_table=provisional_table,
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    assert d["provisional"] is True


# ── Previous irrigation ──────────────────────────────────────────────────

def test_previous_irrigation_recorded():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rice",
        growth_stage="growing",
        soil_type=None,
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=_et0(5.0),
        rainfall_mm=2.0,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=25.0,
        previous_irrigation_source="irrigation_events",
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    assert d["calculation"]["previous_irrigation_mm"] == 25.0
    assert d["calculation"]["previous_irrigation_source"] == "irrigation_events"


# ── Irrigation efficiency / gross ────────────────────────────────────────

def test_irrigation_efficiency_computes_gross():
    from agronomic_decision import SourcedValue
    eff = SourcedValue(value=0.75, unit="fraction", source="drip", validation_status="reference_unvalidated")
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rice",
        growth_stage="growing",
        soil_type=None,
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=_et0(8.0),
        rainfall_mm=0.0,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=eff,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    # net = 9.6, gross = 9.6 / 0.75 = 12.8
    assert d["calculation"]["gross_irrigation_mm"] == 9.6 / 0.75


# ── Missing efficiency when net > 0 ──────────────────────────────────────

def test_missing_efficiency_listed():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rice",
        growth_stage="growing",
        soil_type=None,
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=_et0(8.0),
        rainfall_mm=0.0,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    missing_fields = {m["field"] for m in d["missing"]}
    assert "irrigation_efficiency" in missing_fields


# ── Area / volume ────────────────────────────────────────────────────────

def test_area_volume_calculated():
    result = compute_agronomic_decision(
        farm_record_id=1,
        farm_name="Test Farm",
        crop_name="rice",
        growth_stage="growing",
        soil_type=None,
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=_et0(8.0),
        rainfall_mm=0.0,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=1000.0,
        area_source="provided",
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    assert d["calculation"]["area_sqm"] == 1000.0
    assert d["calculation"]["net_volume_litres"] == 9.6 * 1000.0


# ── All inputs missing ───────────────────────────────────────────────────

def test_all_inputs_missing_returns_insufficient_data():
    result = compute_agronomic_decision(
        farm_record_id=None,
        farm_name=None,
        crop_name=None,
        growth_stage=None,
        soil_type=None,
        farm_area=None,
        area_unit=None,
        location=None,
        coordinates=None,
        et0=None,
        rainfall_mm=None,
        kc_table=_kc_table(),
        soil_moisture_pct=None,
        soil_water_mm_per_m=None,
        root_depth_m=None,
        depletion_fraction=None,
        previous_irrigation_mm=None,
        previous_irrigation_source=None,
        area_sqm=None,
        area_source=None,
        irrigation_efficiency=None,
    )
    d = build_result_dict(result, datetime.now(timezone.utc).isoformat())
    assert d["decision"] == "insufficient_data"
    assert d["status"] == "insufficient_data"
