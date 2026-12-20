from math import sqrt
import unittest

import pandas as pd

from stockwise_ml.evaluation import compare_models, error_metrics, evaluate_horizon
from stockwise_ml.features import HORIZON, MODEL_FEATURES, build_features, next_day_features
from stockwise_ml.models import MODEL_NAMES, forecast_next_seven


def product_history(product_id: int = 1, days: int = 90) -> pd.DataFrame:
    dates = pd.date_range(end="2026-03-31", periods=days)
    return pd.DataFrame({
        "product_id": product_id,
        "date": dates,
        "quantity": [(index % 7) + product_id for index in range(days)],
    })


class ForecastModelTests(unittest.TestCase):
    def test_moving_average_is_recursive(self):
        demand = product_history(days=7)
        forecast = forecast_next_seven("moving_average", demand)
        self.assertEqual(len(forecast), HORIZON)
        self.assertEqual(forecast["forecast_date"].iloc[0], pd.Timestamp("2026-04-01"))
        self.assertEqual(forecast["forecast_date"].iloc[-1], pd.Timestamp("2026-04-07"))
        self.assertAlmostEqual(forecast["predicted_quantity"].iloc[0], 4)
        self.assertAlmostEqual(forecast["predicted_quantity"].iloc[1], 31 / 7)

    def test_seasonal_naive_repeats_previous_week(self):
        demand = product_history()
        forecast = forecast_next_seven("seasonal_naive", demand)
        self.assertEqual(forecast["predicted_quantity"].tolist(), demand["quantity"].tail(7).tolist())

    def test_recursive_features_match_historical_feature_definition(self):
        demand = product_history(days=40)
        historical = build_features(demand).iloc[-1]
        recursive = next_day_features(demand["quantity"].iloc[:-1].astype(float).tolist(), demand["date"].iloc[-1])
        for column in MODEL_FEATURES:
            with self.subTest(feature=column):
                self.assertAlmostEqual(float(recursive[column].iloc[0]), float(historical[column]))

    def test_random_forest_is_deterministic_and_nonnegative(self):
        demand = product_history()
        first = forecast_next_seven("random_forest", demand)
        second = forecast_next_seven("random_forest", demand)
        pd.testing.assert_frame_equal(first, second)
        self.assertEqual(len(first), HORIZON)
        self.assertTrue(first["predicted_quantity"].ge(0).all())

    def test_rejects_short_history_unknown_model_and_mixed_products(self):
        with self.assertRaises(ValueError):
            forecast_next_seven("moving_average", product_history(days=6))
        with self.assertRaises(ValueError):
            forecast_next_seven("random_forest", product_history(days=28))
        with self.assertRaises(ValueError):
            forecast_next_seven("unknown", product_history())
        with self.assertRaises(ValueError):
            forecast_next_seven("seasonal_naive", pd.concat([product_history(1), product_history(2)]))


class ModelEvaluationTests(unittest.TestCase):
    def test_mae_and_rmse_are_correct(self):
        score = error_metrics([1, 4], [2, 2])
        self.assertEqual(score["sample_count"], 2)
        self.assertAlmostEqual(score["mae"], 1.5)
        self.assertAlmostEqual(score["rmse"], sqrt(2.5))

    def test_validation_and_test_forecasts_do_not_use_held_out_targets(self):
        demand = product_history()
        baseline = compare_models(demand)
        changed_validation = demand.copy()
        changed_validation.loc[changed_validation["date"] >= pd.Timestamp("2026-03-18"), "quantity"] += 100
        changed_result = compare_models(changed_validation)
        columns = ["product_id", "model_name", "forecast_date", "predicted_quantity"]
        pd.testing.assert_frame_equal(
            baseline.predictions.loc[baseline.predictions["split"] == "validation", columns],
            changed_result.predictions.loc[changed_result.predictions["split"] == "validation", columns],
        )

        changed_test = demand.copy()
        changed_test.loc[changed_test["date"] >= pd.Timestamp("2026-03-25"), "quantity"] += 100
        test_result = compare_models(changed_test)
        pd.testing.assert_frame_equal(baseline.predictions[columns], test_result.predictions[columns])
        self.assertEqual(baseline.selected_models["model_name"].tolist(), test_result.selected_models["model_name"].tolist())
        self.assertNotEqual(baseline.selected_models["test_mae"].tolist(), test_result.selected_models["test_mae"].tolist())

    def test_comparison_scores_and_forecasts_only_eligible_products(self):
        demand = pd.concat([product_history(1), product_history(2), product_history(3, days=10)], ignore_index=True)
        result = compare_models(demand)
        self.assertEqual(result.coverage["evaluation_ready"].tolist(), [True, True, False])
        self.assertEqual(len(result.product_metrics), 2 * len(MODEL_NAMES) * 2)
        self.assertEqual(len(result.predictions), 2 * len(MODEL_NAMES) * 2 * HORIZON)
        self.assertEqual(result.overall_metrics["sample_count"].tolist(), [14] * 6)
        self.assertEqual(len(result.forecasts), 2 * HORIZON)
        self.assertTrue(result.forecasts["predicted_quantity"].ge(0).all())
        self.assertEqual(result.forecasts["forecast_date"].min(), pd.Timestamp("2026-04-01"))
        self.assertEqual(result.forecasts["forecast_date"].max(), pd.Timestamp("2026-04-07"))

        for row in result.overall_metrics.itertuples(index=False):
            group = result.predictions[(result.predictions["model_name"] == row.model_name) & (result.predictions["split"] == row.split)]
            expected = error_metrics(group["actual_quantity"], group["predicted_quantity"])
            self.assertAlmostEqual(row.mae, expected["mae"])
            self.assertAlmostEqual(row.rmse, expected["rmse"])
        for row in result.selected_models.itertuples(index=False):
            scores = result.product_metrics[(result.product_metrics["product_id"] == row.product_id) & (result.product_metrics["split"] == "validation")]
            best = scores.sort_values(["mae", "rmse"], kind="stable").iloc[0]
            self.assertEqual(row.model_name, best["model_name"])
            self.assertEqual(set(result.forecasts.loc[result.forecasts["product_id"] == row.product_id, "model_name"]), {row.model_name})

    def test_insufficient_history_produces_coverage_without_forecasts(self):
        result = compare_models(product_history(days=10))
        self.assertFalse(result.coverage["evaluation_ready"].any())
        self.assertTrue(result.predictions.empty)
        self.assertTrue(result.selected_models.empty)
        self.assertTrue(result.forecasts.empty)
        empty = compare_models(product_history().iloc[:0])
        self.assertTrue(empty.coverage.empty)
        self.assertTrue(empty.forecasts.empty)
        self.assertTrue(empty.overall_metrics.empty)

    def test_misaligned_horizon_is_rejected(self):
        demand = product_history()
        with self.assertRaises(ValueError):
            evaluate_horizon("seasonal_naive", demand.iloc[:-7], demand.iloc[-8:-1], "test")

    def test_mismatched_target_product_is_rejected(self):
        demand = product_history()
        targets = product_history(product_id=2).iloc[-7:]
        with self.assertRaisesRegex(ValueError, "same product"):
            evaluate_horizon("seasonal_naive", demand.iloc[:-7], targets, "test")
