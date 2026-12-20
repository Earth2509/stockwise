from datetime import date, timedelta

import pandas as pd

from .data import validate_daily_demand


HORIZON = 7
LAGS = (1, 7, 14, 28)
ROLLING_WINDOWS = (7, 14, 28)
MIN_TRAIN_ROWS = 28
HISTORY_FEATURES = [f"lag_{lag}" for lag in LAGS] + [f"rolling_mean_{window}" for window in ROLLING_WINDOWS]
MODEL_FEATURES = ["day_of_week", "month", *HISTORY_FEATURES]
SUMMARY_COLUMNS = [
    "product_id", "first_date", "last_date", "observed_days", "train_rows_ready",
    "train_nonzero_days", "validation_days", "test_days", "evaluation_ready",
]


def build_features(demand: pd.DataFrame) -> pd.DataFrame:
    frame = validate_daily_demand(demand)
    frame["day_of_week"] = frame["date"].dt.dayofweek
    frame["month"] = frame["date"].dt.month
    quantities = frame.groupby("product_id", sort=False)["quantity"]
    for lag in LAGS:
        frame[f"lag_{lag}"] = quantities.shift(lag)
    for window in ROLLING_WINDOWS:
        frame[f"rolling_mean_{window}"] = quantities.transform(
            lambda series: series.shift(1).rolling(window, min_periods=window).mean()
        )
    frame["feature_ready"] = frame[HISTORY_FEATURES].notna().all(axis=1)
    return frame


def next_day_features(history: list[float], forecast_date: pd.Timestamp) -> pd.DataFrame:
    if len(history) < max(*LAGS, *ROLLING_WINDOWS):
        raise ValueError("Insufficient history to calculate all forecasting features.")
    values = {
        "day_of_week": forecast_date.dayofweek,
        "month": forecast_date.month,
        **{f"lag_{lag}": history[-lag] for lag in LAGS},
        **{f"rolling_mean_{window}": sum(history[-window:]) / window for window in ROLLING_WINDOWS},
    }
    return pd.DataFrame([values], columns=MODEL_FEATURES)


def prepare_features(demand: pd.DataFrame, end_date: date) -> pd.DataFrame:
    frame = build_features(demand)
    cutoff = pd.Timestamp(end_date)
    if not frame.groupby("product_id")["date"].max().eq(cutoff).all():
        raise ValueError("Each product must end on the requested history cutoff.")

    # All products share calendar boundaries. No random splitting or future-derived inputs.
    validation_start = cutoff - timedelta(days=2 * HORIZON - 1)
    test_start = cutoff - timedelta(days=HORIZON - 1)
    frame["split"] = "train"
    frame.loc[frame["date"] >= validation_start, "split"] = "validation"
    frame.loc[frame["date"] >= test_start, "split"] = "test"
    return frame


def summarize_history(features: pd.DataFrame) -> pd.DataFrame:
    records = []
    for product_id, group in features.groupby("product_id", sort=False):
        train = group[group["split"] == "train"]
        ready_train = int(train["feature_ready"].sum())
        validation_days = int(group["split"].eq("validation").sum())
        test_days = int(group["split"].eq("test").sum())
        records.append({
            "product_id": product_id,
            "first_date": group["date"].min(),
            "last_date": group["date"].max(),
            "observed_days": len(group),
            "train_rows_ready": ready_train,
            "train_nonzero_days": int(train["quantity"].gt(0).sum()),
            "validation_days": validation_days,
            "test_days": test_days,
            "evaluation_ready": ready_train >= MIN_TRAIN_ROWS and validation_days == HORIZON and test_days == HORIZON,
        })
    return pd.DataFrame(records, columns=SUMMARY_COLUMNS)
