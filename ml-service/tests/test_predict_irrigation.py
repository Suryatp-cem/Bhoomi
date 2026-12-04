"""Tests for /health and /predict-irrigation handlers (LightGBM + Extra Trees bundle)."""

import os
import sys

import pytest
from pydantic import ValidationError

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import main


def test_health_loads_irrigation_model():
    body = main.health()
    assert body["irrigation_model"]["loaded"] is True
    assert body["irrigation_model"]["error"] is None


def test_predict_irrigation_full_dry_and_wet():
    dry_req = main.IrrigationPredictRequest(
        crop_type="rice",
        growth_stage="growing",
        soil_type="loamy",
        field_area_acres=1.0,
        soil_moisture=22.0,
        soil_temperature=28.0,
        air_temperature=31.0,
        air_humidity=60.0,
        rainfall_mm=0.0,
        forecast_rainfall_mm=0.0,
        wind_speed=2.5,
        forecast_temperature=32.0,
        et0_mm=5.0,
    )
    d = main.predict_irrigation(dry_req)
    assert d["ok"] is True
    assert d["irrigation_required"] is True
    assert d["irrigation_amount_mm"] > 0
    assert d["water_litres"] > 0
    assert d["features_used"]["crop_type"] == "Rice"
    assert d["features_used"]["growth_stage"] == "Vegetative"
    assert d["features_used"]["soil_type"] == "Loamy"

    wet_req = main.IrrigationPredictRequest(
        crop_type="rice",
        growth_stage="growing",
        soil_type="loamy",
        field_area_acres=1.0,
        soil_moisture=68.0,
        soil_temperature=25.0,
        air_temperature=27.0,
        air_humidity=80.0,
        rainfall_mm=25.0,
        forecast_rainfall_mm=20.0,
        wind_speed=2.0,
        forecast_temperature=27.0,
        et0_mm=3.0,
    )
    w = main.predict_irrigation(wet_req)
    assert w["ok"] is True
    assert w["irrigation_required"] is False


def test_predict_irrigation_partial_inputs_uses_imputer_and_reports_missing():
    partial_req = main.IrrigationPredictRequest(
        crop_type="Banana",
        growth_stage="fruiting",
        soil_type="red",
        field_area_acres=0.5,
        soil_moisture=24.0,
    )
    body = main.predict_irrigation(partial_req)
    assert body["ok"] is True
    assert "soil_temperature" in body["missing_features"]
    assert any("imputer" in w.lower() for w in body["warnings"])
    assert body["features_used"]["crop_type"] == "Fruits"
    assert body["features_used"]["growth_stage"] == "Fruiting"
    assert body["features_used"]["soil_type"] == "Red Soil"


def test_predict_irrigation_missing_core_fields_raises_validation_error():
    with pytest.raises(ValidationError):
        main.IrrigationPredictRequest(
            crop_type="Rice",
            growth_stage="Vegetative",
            soil_type="Loamy",
            field_area_acres=1.0,
        )
