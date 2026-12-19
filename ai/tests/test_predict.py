from datetime import date, timedelta
from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core.config import get_settings
from app.main import app
from app.services.predict import get_stock_model, recommended_buy
from app.services.stock_features import build_stock_features


KEY = "stock-test-internal-token-32-characters"
HEADERS = {"X-Internal-Api-Key": KEY, "X-Request-Id": "stock-test"}
TARGET = date(2026, 11, 1)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_KEY", KEY)
    get_settings.cache_clear()
    yield TestClient(app)
    get_settings.cache_clear()


@pytest.fixture
def payload():
    return {
        "target_date": TARGET.isoformat(),
        "timezone": "Asia/Makassar",
        "history_through": "2026-10-30",
        "ingredients": [{
            "ingredient_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01",
            "name": "Ayam Fillet", "ds_code": "B01", "base_unit": "kg",
            "shelf_life_days": 30, "min_stock_threshold": 2.1, "default_unit_cost": None,
            "current_stock": 0, "expiring_soon_qty": 0,
            "daily_history": [{"date": (TARGET - timedelta(days=age)).isoformat(), "used_qty": age / 10}
                              for age in range(2, 30)],
        }],
    }


def test_forecast_matches_features_and_ignores_partial_day(client, payload):
    item = payload["ingredients"][0]
    series = {date.fromisoformat(row["date"]): row["used_qty"] for row in item["daily_history"]}
    vector = build_stock_features(TARGET, series)
    assert vector[:6] == (6, 1, 1, 0.2, 0.7, 1.4)
    assert vector[6:] == pytest.approx((0.5, 0.85, 0.2160246899, 1.75))
    manifest, models = get_stock_model()
    expected = round(max(0.0, models["B01"].predict([vector])[0]), 3)
    res = client.post("/internal/v1/predict", json=payload, headers=HEADERS)
    assert res.status_code == 200, res.text
    assert res.headers["X-Request-Id"] == "stock-test"
    body = res.json()
    assert body["metadata"]["model_version"] == manifest["model_version"]
    assert body["recommendations"][0]["prediction_source"] == "ai_model"
    assert body["recommendations"][0]["predicted_usage"] == expected
    item["daily_history"].append({"date": "2026-10-31", "used_qty": 999.0})
    changed = client.post("/internal/v1/predict", json=payload, headers=HEADERS).json()
    assert changed["recommendations"] == body["recommendations"]


def test_mixed_and_cold_start(client, payload):
    payload["ingredients"].append({
        **payload["ingredients"][0], "ingredient_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02",
        "ds_code": None, "name": "Fanta", "base_unit": "pcs", "daily_history": [],
    })
    body = client.post("/internal/v1/predict", json=payload, headers=HEADERS).json()
    assert body["metadata"]["ml_items"] == body["metadata"]["fallback_items"] == 1
    assert body["recommendations"][1]["fallback_reason"] == "ingredient_out_of_scope"
    assert body["recommendations"][1]["recommended_buy_qty"] == 3
    assert body["recommendations"][1]["predicted_usage"] == 0.525
    payload["ingredients"][0]["daily_history"].pop(0)
    body = client.post("/internal/v1/predict", json=payload, headers=HEADERS).json()
    assert body["recommendations"][0]["fallback_reason"] == "insufficient_history"


def test_auth_invalid_numeric_duplicate_and_legacy_cutoff(client, payload):
    assert client.post("/internal/v1/predict", json=payload).status_code == 401
    payload.pop("history_through")
    body = client.post("/internal/v1/predict", json=payload, headers=HEADERS).json()
    assert body["recommendations"][0]["fallback_reason"] == "unsupported_cutoff"
    history = payload["ingredients"][0]["daily_history"]
    history.append(history[0])
    assert client.post("/internal/v1/predict", json=payload, headers=HEADERS).status_code == 400
    history.pop()
    payload["ingredients"][0]["current_stock"] = "Infinity"
    assert client.post("/internal/v1/predict", json=payload, headers=HEADERS).status_code == 400


def test_unavailable_artifact_and_health(client, payload, monkeypatch, tmp_path):
    get_stock_model.cache_clear()
    monkeypatch.setenv("STOCK_MODEL_DIR", str(tmp_path))
    try:
        assert client.get("/internal/v1/health", headers=HEADERS).json()["model_loaded"] is False
        response = client.post("/internal/v1/predict", json=payload, headers=HEADERS)
        assert response.status_code == 503
        assert response.json()["code"] == "STOCK_MODEL_UNAVAILABLE"
    finally:
        get_stock_model.cache_clear()


@pytest.mark.parametrize(("unit", "expiring", "expected"), [("kg", 3, 2), ("kg", 0, 0), ("pcs", 2.1, 2)])
def test_purchase_policy(unit, expiring, expected):
    assert recommended_buy(4, 5, expiring, 2, [4] * 4, unit) == expected
