"""Run from ai/ with python -m training.train_stock."""
import argparse
import csv
from datetime import date, timedelta
from hashlib import sha256
import json
from math import isfinite, sqrt
from pathlib import Path
from statistics import mean

import joblib
import sklearn
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from app.services.stock_features import (
    FEATURES, FEATURE_VERSION, STOCK_INGREDIENTS, build_stock_features,
    complete_day_cutoff, weekday_baseline,
)


ROOT = Path(__file__).resolve().parents[1]
DS = ROOT.parent / "datascience" / "lapak-steak-data-science"
TRAIN_START = date(2026, 6, 15)
TEST_START = date(2026, 11, 1)
TEST_END = date(2026, 11, 30)
FOLDS = [
    (date(2026, 8, 1), date(2026, 8, 31)),
    (date(2026, 9, 1), date(2026, 9, 30)),
    (date(2026, 10, 1), date(2026, 10, 31)),
]
MODELS = {
    "ridge-1": lambda: make_pipeline(StandardScaler(), Ridge(alpha=1.0)),
    "ridge-10": lambda: make_pipeline(StandardScaler(), Ridge(alpha=10.0)),
    "forest-3": lambda: RandomForestRegressor(
        n_estimators=100, max_depth=3, min_samples_leaf=5, random_state=42,
    ),
    "forest-5": lambda: RandomForestRegressor(
        n_estimators=100, max_depth=5, min_samples_leaf=5, random_state=42,
    ),
}


def read_usage(path: Path) -> dict[str, dict[date, float]]:
    usage = {code: {} for code in STOCK_INGREDIENTS}
    codes = {name: code for code, name in STOCK_INGREDIENTS.items()}
    with path.open(encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file):
            code = codes.get(row["bahan"])
            if code is None:
                continue
            day = date.fromisoformat(row["tanggal"])
            qty = float(row["terpakai_kg"])
            if day in usage[code] or not isfinite(qty) or qty < 0:
                raise ValueError(f"Invalid usage for {code} on {day}")
            usage[code][day] = qty
    for code, history in usage.items():
        start = TRAIN_START - timedelta(days=14)
        required = (start + timedelta(days=offset) for offset in range((TEST_END - start).days + 1))
        if any(day not in history for day in required):
            raise ValueError(f"Incomplete daily usage for {code}")
    return usage


def fit_model(factory, history, features, last_day):
    days = [day for day in sorted(history) if TRAIN_START <= day <= last_day and features[day] is not None]
    return factory().fit([features[day] for day in days], [history[day] for day in days])


def read_imputed_targets(path: Path):
    codes = {name: code for code, name in STOCK_INGREDIENTS.items()}
    with path.open(encoding="utf-8-sig", newline="") as file:
        return {
            (codes[row["bahan"]], row["tanggal"])
            for row in csv.DictReader(file)
            if row["bahan"] in codes and row["jenis_mutasi"] == "Terpakai"
            and "imputasi" in row["catatan_pembersihan"]
        }


def metrics(rows):
    errors = [row["prediction_kg"] - row["actual_kg"] for row in rows]
    actual_total = sum(row["actual_kg"] for row in rows)
    return {
        "n": len(errors), "mae": mean(map(abs, errors)), "rmse": sqrt(mean(e**2 for e in errors)),
        "bias": mean(errors), "wape": sum(map(abs, errors)) / actual_total if actual_total else None,
        "fallback_n": sum(row["fallback"] for row in rows),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=DS / "data/processed/stok_harian.csv")
    parser.add_argument("--mutations", type=Path, help="Clean stock mutations for target imputation flags")
    parser.add_argument("--data-ref", default="complete@e63d788")
    parser.add_argument("--results", type=Path, default=ROOT / "experiment/notebooks/results/stock")
    parser.add_argument("--artifacts", type=Path, default=ROOT / "artifacts/stock")
    args = parser.parse_args()
    usage = read_usage(args.data)
    mutations = args.mutations or args.data.with_name("mutasi_stok_bersih.csv")
    imputed = read_imputed_targets(mutations) if args.mutations or mutations.is_file() else None
    features = {code: {day: build_stock_features(day, history) for day in history}
                for code, history in usage.items()}
    rows, scores = [], {}
    final_models = {}

    for split, (start, end) in zip(("aug", "sep", "oct", "test"), [*FOLDS, (TEST_START, TEST_END)]):
        scores[split] = {}
        for name in ("ds-weekday", "mean-7", *MODELS):
            by_code = {}
            for code, history in usage.items():
                model = fit_model(MODELS[name], history, features[code], complete_day_cutoff(start)) if name in MODELS else None
                days = [day for day in sorted(history) if start <= day <= end]
                eligible = [day for day in days if features[code][day] is not None]
                predicted = dict(zip(eligible, model.predict([features[code][day] for day in eligible]))) if model and eligible else {}
                by_code[code] = []
                for day in days:
                    baseline = weekday_baseline(day, history)
                    recent_mean = mean(history[day - timedelta(days=age)] for age in range(2, 9))
                    value = recent_mean if name == "mean-7" else predicted.get(day, baseline)
                    by_code[code].append({
                        "split": split, "model": name, "date": day.isoformat(), "ds_code": code,
                        "actual_kg": history[day], "prediction_kg": float(max(0.0, value)),
                        "fallback": bool(model and day not in predicted),
                        "target_imputed": (code, day.isoformat()) in imputed if imputed is not None else None,
                    })
                if split == "test" and model is not None:
                    final_models.setdefault(name, {})[code] = model
            group = [row for group in by_code.values() for row in group]
            rows.extend(group)
            ml_rows = [row for row in group if not row["fallback"]] if name in MODELS else []
            observed = [row for row in group if row["target_imputed"] is False]
            scores[split][name] = {
                "all": metrics(group), "ml_only": metrics(ml_rows) if ml_rows else None,
                "excluding_imputed": metrics(observed) if observed else None,
                "by_code": {code: metrics(group) for code, group in by_code.items()},
            }

    def validation_score(name):
        fold_metrics = [scores[split][name]["all"] for split in ("aug", "sep", "oct")]
        return mean(m["mae"] for m in fold_metrics), mean(m["rmse"] for m in fold_metrics)

    selected = min(MODELS, key=validation_score)
    best_baseline = min(("ds-weekday", "mean-7"), key=validation_score)
    release = selected if validation_score(selected) < validation_score(best_baseline) else best_baseline
    args.results.mkdir(parents=True, exist_ok=True)
    args.artifacts.mkdir(parents=True, exist_ok=True)
    artifact = args.artifacts / "model.joblib"
    digest = sha256(args.data.read_bytes()).hexdigest()
    joblib.dump(final_models[selected], artifact, compress=3)
    reloaded = joblib.load(artifact)
    reference = [row for row in rows if row["split"] == "test" and row["model"] == selected and not row["fallback"]]
    for row in reference:
        code, day = row["ds_code"], date.fromisoformat(row["date"])
        value = max(0, reloaded[code].predict([features[code][day]])[0])
        assert abs(value - row["prediction_kg"]) < 1e-9
    test_case = reference[0]
    version = f"stock-{FEATURE_VERSION}-{selected}-{digest[:10]}"
    manifest = {
        "model_name": selected, "model_version": version, "selected_policy": release,
        "feature_version": FEATURE_VERSION, "features": FEATURES, "ingredients": STOCK_INGREDIENTS,
        "base_unit": "kg", "seed": 42, "sklearn_version": sklearn.__version__, "data_ref": args.data_ref,
        "data_sha256": digest, "artifact_sha256": sha256(artifact.read_bytes()).hexdigest(),
        "probe": {"ds_code": test_case["ds_code"], "features": features[test_case["ds_code"]][date.fromisoformat(test_case["date"])],
                  "prediction_kg": test_case["prediction_kg"]},
    }
    (args.artifacts / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    report = {"selected_model": selected, "selected_policy": release, "validation": {name: validation_score(name)
              for name in scores["test"]}, "metrics": scores, "data_ref": args.data_ref, "data_sha256": digest}
    (args.results / "metrics.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    with (args.results / "predictions.csv").open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)
    print(json.dumps({"selected_model": selected, "policy": release, "validation": report["validation"],
                      "test": {name: detail["all"] for name, detail in scores["test"].items()}}, indent=2))


if __name__ == "__main__":
    main()
