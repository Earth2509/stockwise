"""Seven-day recursive demand forecasts for one product at a time."""

from collections.abc import Callable
from datetime import timedelta

import pandas as pd
from sklearn.ensemble import RandomForestRegressor

from .data import validate_daily_demand
from .features import HORIZON, MODEL_FEATURES, build_features, next_day_features


MODEL_NAMES = ("moving_average", "seasonal_naive", "random_forest")
MOVING_AVERAGE_WINDOW = 7
SEASONAL_PERIOD = 7
RANDOM_FOREST_SEED = 42


def moving_average(history: list[float]) -> float:
    return sum(history[-MOVING_AVERAGE_WINDOW:]) / MOVING_AVERAGE_WINDOW


def seasonal_naive(history: list[float]) -> float:
    return history[-SEASONAL_PERIOD]


def fit_random_forest(history: pd.DataFrame) -> RandomForestRegressor:
    features = build_features(history)
    training = features[features["feature_ready"]]
    if training.empty:
        raise ValueError("Insufficient history to fit Random Forest.")
    model = RandomForestRegressor(
        n_estimators=100,
        max_depth=8,
        min_samples_leaf=2,
        random_state=RANDOM_FOREST_SEED,
        n_jobs=1,
    )
    model.fit(training[MODEL_FEATURES], training["quantity"])
    return model


def forecast_next_seven(model_name: str, demand: pd.DataFrame, *, skip_first_day: bool = False) -> pd.DataFrame:
    """Predict seven dates, optionally bridging one day after the supplied history."""
    history = validate_daily_demand(demand)
    if history["product_id"].nunique() != 1 or len(history) < HORIZON:
        raise ValueError("A forecast requires one product with at least seven consecutive history dates.")
    quantities = history["quantity"].astype(float).tolist()
    dates = pd.date_range(history["date"].iloc[-1] + timedelta(days=1), periods=HORIZON + int(skip_first_day))

    predict: Callable[[list[float], pd.Timestamp], float]
    if model_name == "moving_average":
        def predict(values, _forecast_date):
            return moving_average(values)
    elif model_name == "seasonal_naive":
        def predict(values, _forecast_date):
            return seasonal_naive(values)
    elif model_name == "random_forest":
        forest = fit_random_forest(history)

        def predict(values, forecast_date):
            return float(forest.predict(next_day_features(values, forecast_date))[0])
    else:
        raise ValueError(f"Unknown forecasting model: {model_name}")

    predictions = []
    for forecast_date in dates:
        prediction = max(0.0, predict(quantities, forecast_date))
        predictions.append(prediction)
        # Forecasts within the horizon become inputs to later predictions.
        quantities.append(prediction)
    start = int(skip_first_day)
    return pd.DataFrame({"forecast_date": dates[start:], "predicted_quantity": predictions[start:]})
