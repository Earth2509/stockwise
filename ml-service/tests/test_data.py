from datetime import date, timedelta
import os
import unittest
from uuid import uuid4

import pandas as pd
import psycopg
from psycopg import sql

from stockwise_ml.data import PROJECT_ROOT, extract_daily_demand, latest_complete_date, validate_daily_demand, validate_period


class DemandValidationTests(unittest.TestCase):
    def test_sorts_and_preserves_zero_quantities(self):
        result = validate_daily_demand(pd.DataFrame({
            "product_id": [2, 1, 1], "date": ["2026-01-03", "2026-01-02", "2026-01-01"], "quantity": [0, 3, 0],
        }))
        self.assertEqual(result["product_id"].tolist(), [1, 1, 2])
        self.assertEqual(result["quantity"].tolist(), [0, 3, 0])

    def test_rejects_invalid_quantities_and_dates(self):
        for value in [-1, 1.5, None, True, float("inf"), 2**63, float(2**53)]:
            with self.subTest(quantity=value), self.assertRaises(ValueError):
                validate_daily_demand(pd.DataFrame({"product_id": [1], "date": ["2026-01-01"], "quantity": [value]}))
        for value in ["2026-02-30", "2026-01-01T12:00:00", "2026-01-01T00:00:00+07:00", "01/02/2026", 0]:
            with self.subTest(date=value), self.assertRaises(ValueError):
                validate_daily_demand(pd.DataFrame({"product_id": [1], "date": [value], "quantity": [1]}))

    def test_preserves_exact_large_quantities_in_mixed_numeric_strings(self):
        result = validate_daily_demand(pd.DataFrame({
            "product_id": [1, 1], "date": ["2026-01-01", "2026-01-02"], "quantity": ["9007199254740993", "1.0"],
        }))
        self.assertEqual(result["quantity"].tolist(), [9007199254740993, 1])

    def test_rejects_duplicate_rows_and_gaps(self):
        for dates in [["2026-01-01", "2026-01-01"], ["2026-01-01", "2026-01-03"]]:
            with self.subTest(dates=dates), self.assertRaises(ValueError):
                validate_daily_demand(pd.DataFrame({"product_id": [1, 1], "date": dates, "quantity": [0, 1]}))

    def test_rejects_current_or_reversed_period(self):
        cutoff = latest_complete_date()
        validate_period(cutoff, cutoff)
        with self.assertRaises(ValueError):
            validate_period(cutoff, cutoff + timedelta(days=1))
        with self.assertRaises(ValueError):
            validate_period(cutoff, cutoff - timedelta(days=1))


@unittest.skipUnless(os.getenv("STOCKWISE_TEST_DATABASE_URL"), "Set STOCKWISE_TEST_DATABASE_URL to run PostgreSQL tests.")
class DemandDatabaseTests(unittest.TestCase):
    def test_extracts_bangkok_dates_zero_days_and_active_products_at_cutoff(self):
        schema = sql.Identifier(f"ml_test_{uuid4().hex}")
        with psycopg.connect(os.environ["STOCKWISE_TEST_DATABASE_URL"], autocommit=True) as connection:
            connection.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
            try:
                connection.execute(sql.SQL("SET search_path TO {}").format(schema))
                for filename in ("schema.sql", "seed.sql"):
                    connection.execute((PROJECT_ROOT / "database" / filename).read_text(encoding="utf-8"))

                start, end = date(2026, 11, 1), date(2026, 11, 6)
                demand = extract_daily_demand(connection, start, end)
                self.assertEqual(len(demand), 30)
                self.assertEqual(int(demand["quantity"].sum()), 15)
                filtered = extract_daily_demand(connection, start, end, product_id=1)
                pd.testing.assert_frame_equal(filtered, demand[demand["product_id"] == 1].reset_index(drop=True))
                self.assertEqual(demand.loc[demand["product_id"] == 1, "quantity"].tolist(), [1, 0, 0, 2, 0, 0])

                new_product = connection.execute("""
                    INSERT INTO products(category_id, sku, name, unit_price, unit_cost, lead_time_days, created_at)
                    VALUES (1, 'NEW-TEST', 'New test product', 1, 1, 1, '2026-11-03 12:00:00+07') RETURNING id
                """).fetchone()[0]
                # Product 2 is inactive at the cutoff; product 3 is archived only afterward.
                connection.execute("UPDATE products SET deleted_at = '2026-11-04 12:00:00+07' WHERE id = 2")
                connection.execute("UPDATE products SET deleted_at = '2026-11-07 00:00:00+07' WHERE id = 3")
                for number, timestamp, quantity in [
                    ("BOUNDARY-IN", "2026-11-06 23:59:59+07", 2),
                    ("BOUNDARY-OUT", "2026-11-07 00:00:00+07", 99),
                ]:
                    sale_id = connection.execute(
                        "INSERT INTO sales(sale_number, sold_at) VALUES (%s, %s) RETURNING id", (number, timestamp),
                    ).fetchone()[0]
                    connection.execute(
                        """INSERT INTO sale_items(sale_id, product_id, product_name, product_sku,
                                                  quantity, unit_price, unit_cost)
                           SELECT %s, id, name, sku, %s, 1, 1 FROM products WHERE id = 1""",
                        (sale_id, quantity),
                    )

                demand = extract_daily_demand(connection, start, end)
                self.assertNotIn(2, demand["product_id"].tolist())
                self.assertIn(3, demand["product_id"].tolist())
                self.assertEqual(demand.loc[demand["product_id"] == 1, "quantity"].tolist(), [1, 0, 0, 2, 0, 2])
                launched = demand[demand["product_id"] == new_product]
                self.assertEqual(len(launched), 4)
                self.assertEqual(launched["date"].min(), pd.Timestamp("2026-11-03"))
                self.assertEqual(launched["quantity"].tolist(), [0, 0, 0, 0])
                self.assertTrue(extract_daily_demand(connection, date(2025, 1, 1), date(2025, 1, 7)).empty)
            finally:
                connection.execute("SET search_path TO public")
                connection.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
