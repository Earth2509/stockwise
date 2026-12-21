"""Compare model accuracy on time-ordered seven-day validation and test horizons."""

from dataclasses import dataclass

import pandas as pd
from sklearn.metrics import mean_absolute_error, root_mean_squared_error

from .data import DAILY_COLUMNS, validate_daily_demand
from .features import HORIZON, prepare_features, summarize_history
from .models import MODEL_NAMES, forecast_next_seven


PREDICTION_COLUMNS = ["product_id", "model_name", "split", "forecast_date", "actual_quantity", "predicted_quantity"]
METRIC_COLUMNS = ["product_id", "model_name", "split", "sample_count", "mae", "rmse"]
OVERALL_COLUMNS = ["model_name", "split", "sample_count", "mae", "rmse"]
SELECTION_COLUMNS = ["product_id", "model_name", "validation_mae", "validation_rmse", "test_mae", "test_rmse"]
FORECAST_COLUMNS = ["product_id", "forecast_date", "predicted_quantity", "model_name", "mae", "rmse"]


@dataclass(frozen=True)
class ComparisonResult:
    coverage: pd.DataFrame
    predictions: pd.DataFrame
    product_metrics: pd.DataFrame
    overall_metrics: pd.DataFrame
    selected_models: pd.DataFrame
    forecasts: pd.DataFrame


def error_metrics(actual, predicted) -> dict:
    return {
        "sample_count": len(actual),
        "mae": float(mean_absolute_error(actual, predicted)),
        "rmse": float(root_mean_squared_error(actual, predicted)),
    }


def evaluate_horizon(model_name: str, history: pd.DataFrame, targets: pd.DataFrame, split: str) -> tuple[pd.DataFrame, dict]:
    predicted = forecast_next_seven(model_name, history[DAILY_COLUMNS])
    product_id = int(history["product_id"].iloc[0])
    actual = validate_daily_demand(targets)
    if not actual["product_id"].eq(product_id).all():
        raise ValueError("History and evaluation targets must belong to the same product.")
    actual = actual[["date", "quantity"]].rename(columns={"date": "forecast_date", "quantity": "actual_quantity"})
    predictions = predicted.merge(actual, on="forecast_date", validate="one_to_one")
    if len(predictions) != HORIZON or len(actual) != HORIZON:
        raise ValueError("Predictions and targets must cover the same seven consecutive dates.")
    predictions = predictions.assign(product_id=product_id, model_name=model_name, split=split)
    metrics = {
        "product_id": product_id,
        "model_name": model_name,
        "split": split,
        **error_metrics(predictions["actual_quantity"], predictions["predicted_quantity"]),
    }
    return predictions[PREDICTION_COLUMNS], metrics


def compare_models(demand: pd.DataFrame, *, skip_first_forecast_day: bool = False) -> ComparisonResult:
    daily = validate_daily_demand(demand)
    prepared = daily if daily.empty else prepare_features(daily, daily["date"].max().date())
    coverage = summarize_history(prepared)
    eligible_ids = coverage.loc[coverage["evaluation_ready"].eq(True), "product_id"]
    eligible = prepared[prepared["product_id"].isin(eligible_ids)]

    predictions = []
    metrics = []
    selections = []
    forecasts = []
    for product_id, product in eligible.groupby("product_id", sort=False):
        training = product[product["split"] == "train"]
        validation = product[product["split"] == "validation"]
        test = product[product["split"] == "test"]
        validation_scores = {}
        for name in MODEL_NAMES:
            rows, score = evaluate_horizon(name, training, validation, "validation")
            predictions.append(rows)
            metrics.append(score)
            validation_scores[name] = score

        # Freeze selection before using the test period. Resolve ties in MODEL_NAMES order.
        selected = min(MODEL_NAMES, key=lambda name: (validation_scores[name]["mae"], validation_scores[name]["rmse"]))
        train_and_validation = product[product["split"] != "test"]
        test_scores = {}
        for name in MODEL_NAMES:
            rows, score = evaluate_horizon(name, train_and_validation, test, "test")
            predictions.append(rows)
            metrics.append(score)
            test_scores[name] = score

        selections.append({
            "product_id": int(product_id),
            "model_name": selected,
            "validation_mae": validation_scores[selected]["mae"],
            "validation_rmse": validation_scores[selected]["rmse"],
            "test_mae": test_scores[selected]["mae"],
            "test_rmse": test_scores[selected]["rmse"],
        })
        # Refit the selected model on all completed observations for the next live horizon.
        final = forecast_next_seven(selected, product[DAILY_COLUMNS], skip_first_day=skip_first_forecast_day).assign(
            product_id=int(product_id), model_name=selected,
            mae=test_scores[selected]["mae"], rmse=test_scores[selected]["rmse"],
        )
        forecasts.append(final[FORECAST_COLUMNS])

    prediction_frame = pd.concat(predictions, ignore_index=True) if predictions else pd.DataFrame(columns=PREDICTION_COLUMNS)
    overall = []
    for (name, split), group in prediction_frame.groupby(["model_name", "split"], sort=False):
        # Pool the individual errors rather than averaging product-level RMSEs.
        overall.append({
            "model_name": name, "split": split,
            **error_metrics(group["actual_quantity"], group["predicted_quantity"]),
        })
    return ComparisonResult(
        coverage=coverage,
        predictions=prediction_frame,
        product_metrics=pd.DataFrame(metrics, columns=METRIC_COLUMNS),
        overall_metrics=pd.DataFrame(overall, columns=OVERALL_COLUMNS),
        selected_models=pd.DataFrame(selections, columns=SELECTION_COLUMNS),
        forecasts=pd.concat(forecasts, ignore_index=True) if forecasts else pd.DataFrame(columns=FORECAST_COLUMNS),
    )
