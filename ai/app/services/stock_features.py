from datetime import date, timedelta
from math import isfinite
from statistics import mean, stdev


STOCK_INGREDIENTS = {
    "B01": "Ayam Fillet",
    "B02": "Kentang",
    "B03": "Buncis",
    "B04": "Wortel",
    "B05": "Tomat",
}
FEATURES = (
    "weekday", "weekend", "payday", "lag_2", "lag_7", "lag_14",
    "mean_7", "mean_14", "sd_7", "weekday_mean_4",
)
FEATURE_VERSION = "wita-h-minus-2-v1"


def complete_day_cutoff(target: date) -> date:
    return target - timedelta(days=2)


def build_stock_features(target: date, usage: dict[date, float]) -> tuple[float, ...] | None:
    cutoff = complete_day_cutoff(target)
    recent_days = [cutoff - timedelta(days=offset) for offset in range(14)]
    recent = [usage.get(day) for day in recent_days]
    if any(value is None or not isfinite(value) or value < 0 for value in recent):
        return None
    if sum(value > 0 for value in recent) < 3:
        return None
    weekdays = [usage[target - timedelta(days=age)] for age in (7, 14, 21, 28)
                if target - timedelta(days=age) in usage]
    if len(weekdays) < 2 or any(not isfinite(value) or value < 0 for value in weekdays):
        return None
    return (
        target.weekday(), int(target.weekday() >= 5), int(target.day >= 25 or target.day <= 3),
        recent[0], recent[5], recent[12], mean(recent[:7]), mean(recent),
        stdev(recent[:7]), mean(weekdays),
    )


def weekday_baseline(target: date, usage: dict[date, float]) -> float:
    same_day = [usage[target - timedelta(days=age)] for age in (7, 14, 21, 28)
                if target - timedelta(days=age) in usage]
    recent = [usage[day] for age in range(2, 9) if (day := target - timedelta(days=age)) in usage]
    return mean(same_day) if len(same_day) >= 2 else mean(recent) if recent else 0.0
