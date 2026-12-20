from datetime import date
import unittest

import pandas as pd

from stockwise_ml.demo import DEMO_DAYS, DEMO_END_DATE, generate_demo_demand
from stockwise_ml.features import HISTORY_FEATURES, prepare_features, summarize_history


def history(product_id: int, length: int, shift: int = 0) -> pd.DataFrame:
    dates = pd.date_range("2026-03-31", periods=length, freq="-1D")[::-1]
    return pd.DataFrame({"product_id": product_id, "date": dates, "quantity": range(shift, shift + length)})


class FeatureTests(unittest.TestCase):
    def test_lags_and_rolling_means_are_shifted_and_product_specific(self):
        demand = pd.concat([history(1, 90), history(2, 90, 1000)], ignore_index=True)
        result = prepare_features(demand, date(2026, 3, 31))
        first = result[result["product_id"] == 1].reset_index(drop=True)
        self.assertTrue(pd.isna(first.loc[0, "lag_1"]))
        self.assertFalse(first.loc[27, "feature_ready"])
        self.assertTrue(first.loc[28, "feature_ready"])
        self.assertEqual(first.loc[28, "lag_1"], 27)
        self.assertEqual(first.loc[28, "lag_7"], 21)
        self.assertEqual(first.loc[28, "lag_28"], 0)
        self.assertEqual(first.loc[28, "rolling_mean_7"], 24)
        self.assertEqual(first.loc[28, "rolling_mean_28"], 13.5)
        second = result[result["product_id"] == 2].reset_index(drop=True)
        self.assertTrue(pd.isna(second.loc[0, "lag_1"]))
        self.assertEqual(second.loc[28, "lag_28"], 1000)

    def test_future_and_current_targets_do_not_affect_features(self):
        demand = history(1, 90)
        baseline = prepare_features(demand, date(2026, 3, 31))
        cutoff = pd.Timestamp("2026-03-12")
        changed = demand.copy()
        changed.loc[changed["date"] >= cutoff, "quantity"] = 9999
        recalculated = prepare_features(changed, date(2026, 3, 31))
        rows = baseline["date"] <= cutoff
        pd.testing.assert_frame_equal(baseline.loc[rows, HISTORY_FEATURES], recalculated.loc[rows, HISTORY_FEATURES])

    def test_global_chronological_split_and_short_history(self):
        demand = pd.concat([history(1, 90), history(2, 10)], ignore_index=True)
        result = prepare_features(demand, date(2026, 3, 31))
        first = result[result["product_id"] == 1]
        self.assertEqual(first[first["split"] == "train"]["date"].max(), pd.Timestamp("2026-03-17"))
        self.assertEqual(first[first["split"] == "validation"]["date"].min(), pd.Timestamp("2026-03-18"))
        self.assertEqual(first[first["split"] == "test"]["date"].min(), pd.Timestamp("2026-03-25"))
        self.assertEqual(first["split"].value_counts().to_dict(), {"train": 76, "validation": 7, "test": 7})
        summary = summarize_history(result).set_index("product_id")
        self.assertTrue(summary.loc[1, "evaluation_ready"])
        self.assertFalse(summary.loc[2, "evaluation_ready"])
        self.assertEqual(summary.loc[2, "train_rows_ready"], 0)

    def test_empty_dataset_and_misaligned_cutoff(self):
        empty = prepare_features(pd.DataFrame(columns=["product_id", "date", "quantity"]), date(2026, 3, 31))
        self.assertTrue(empty.empty)
        self.assertTrue(summarize_history(empty).empty)
        with self.assertRaises(ValueError):
            prepare_features(history(1, 30), date(2026, 4, 1))

    def test_synthetic_demo_is_repeatable_and_has_complete_splits(self):
        demand = generate_demo_demand()
        pd.testing.assert_frame_equal(demand, generate_demo_demand())
        self.assertEqual(len(demand), 5 * DEMO_DAYS)
        self.assertTrue(demand["quantity"].ge(0).all())
        self.assertTrue(demand["quantity"].eq(0).any())
        summary = summarize_history(prepare_features(demand, DEMO_END_DATE))
        self.assertTrue(summary["evaluation_ready"].all())
        self.assertTrue(summary["validation_days"].eq(7).all())
        self.assertTrue(summary["test_days"].eq(7).all())
