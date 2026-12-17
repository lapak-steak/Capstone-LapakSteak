from datetime import timedelta
from functools import lru_cache
from hashlib import sha256
import io
import json
import logging
from math import ceil, isfinite
import os
from pathlib import Path
from statistics import mean, pstdev
from time import perf_counter

import joblib
import sklearn

from app.core.errors import AppError
from app.schemas.predict import PredictRequest, PredictResponse
from app.services.stock_features import FEATURES, FEATURE_VERSION, STOCK_INGREDIENTS, build_stock_features, complete_day_cutoff


LOGGER = logging.getLogger(__name__)
BULK_UNITS = {"kg", "kilogram", "liter", "l"}
ARTIFACT_DIR = Path(__file__).resolve().parents[2] / "artifacts" / "stock"


@lru_cache(maxsize=1)
def get_stock_model():
    directory = Path(os.environ.get("STOCK_MODEL_DIR") or ARTIFACT_DIR)
    try:
        manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
        if (manifest["feature_version"] != FEATURE_VERSION
                or tuple(manifest["features"]) != FEATURES
                or manifest["ingredients"] != STOCK_INGREDIENTS
                or manifest["base_unit"] != "kg"
                or manifest["sklearn_version"] != sklearn.__version__
                or not 0 < len(manifest["model_version"]) <= 50):
            raise ValueError("Manifest incompatible with stock service")
        artifact = (directory / "model.joblib").read_bytes()
        if sha256(artifact).hexdigest() != manifest["artifact_sha256"]:
            raise ValueError("Stock model checksum does not match")
        models = joblib.load(io.BytesIO(artifact))
        if set(models) != set(STOCK_INGREDIENTS):
            raise ValueError("Stock model coverage does not match")
        probe = manifest["probe"]
        result = float(models[probe["ds_code"]].predict([probe["features"]])[0])
        if not isfinite(result) or abs(max(0, result) - probe["prediction_kg"]) > 1e-9:
            raise ValueError("Stock model probe failed")
        return manifest, models
    except Exception as exc:
        LOGGER.error("Stock model unavailable: %s", exc)
        return None


def recommended_buy(usage, current_stock, expiring, threshold, daily_values, base_unit):
    safety = 1.28 * pstdev(daily_values) if len(daily_values) >= 2 else 0
    required = max(threshold, usage + safety)
    raw = max(0, required - max(0, current_stock - expiring))
    multiplier = 2 if base_unit.strip().lower() in BULK_UNITS else 1
    return ceil(raw * multiplier) / multiplier


def fallback_usage(target, history, threshold):
    same_day = [value for day, value in history.items()
                if (target - day).days in (7, 14, 21, 28)]
    active = [value for value in history.values() if value > 0]
    if same_day and mean(same_day) > 0:
        return mean(same_day)
    return mean(active) if active else threshold * 0.25


def predict_stock(payload: PredictRequest) -> PredictResponse:
    started = perf_counter()
    bundle = get_stock_model()
    if bundle is None:
        raise AppError(503, "STOCK_MODEL_UNAVAILABLE", "Model stok belum siap.")
    manifest, models = bundle
    target = payload.target_date
    cutoff = complete_day_cutoff(target)
    # Older clients have no confirmed cutoff. Keep them on the statistical path.
    history_through = min(cutoff, payload.history_through or cutoff)
    first_day = history_through - timedelta(days=55)
    recommendations = []
    ml_items = 0
    for item in payload.ingredients:
        history = {row.date: row.used_qty for row in item.daily_history
                   if first_day <= row.date <= history_through}
        prediction = None
        if payload.history_through != cutoff:
            reason = "unsupported_cutoff"
        elif manifest["selected_policy"] != manifest["model_name"]:
            reason = "statistical_policy_selected"
        elif item.base_unit != "kg" or item.ds_code not in models:
            reason = "ingredient_out_of_scope"
        else:
            features = build_stock_features(target, history)
            reason = "insufficient_history"
            if features is not None:
                try:
                    value = float(models[item.ds_code].predict([features])[0])
                    if isfinite(value):
                        prediction = max(0.0, value)
                except (ValueError, ArithmeticError):
                    LOGGER.warning("Stock model inference failed for %s", item.ds_code)
                reason = "invalid_prediction"
        ml = prediction is not None
        ml_items += int(ml)
        if not ml:
            prediction = fallback_usage(target, history, item.min_stock_threshold)
        recommendations.append({
            "ingredient_id": item.ingredient_id, "ingredient_name": item.name, "base_unit": item.base_unit,
            "predicted_usage": round(prediction, 3),
            "recommended_buy_qty": recommended_buy(
                prediction, item.current_stock, item.expiring_soon_qty,
                item.min_stock_threshold, list(history.values()), item.base_unit,
            ),
            "prediction_source": "ai_model" if ml else "statistical_fallback",
            "fallback_reason": None if ml else reason,
            "reasoning": "Prediksi berdasarkan histori pemakaian hari lengkap." if ml else
                         "Estimasi statistik berdasarkan histori atau batas stok minimum.",
        })
    return PredictResponse(
        target_date=target, recommendations=recommendations,
        metadata={
            "model_name": manifest["model_name"], "model_version": manifest["model_version"],
            "provider": "local-ml",
            "latency_ms": round((perf_counter() - started) * 1000),
            "ml_items": ml_items, "fallback_items": len(recommendations) - ml_items,
        },
    )
