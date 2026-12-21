from datetime import timedelta
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

import pandas as pd
import psycopg
from httpx import ASGITransport, AsyncClient

from stockwise_ml.api import app
from stockwise_ml.data import latest_complete_date


class ForecastApiTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver")
        self.addAsyncCleanup(self.client.aclose)
        self.run_date = latest_complete_date() + timedelta(days=1)
        self.request = {"productId": 1, "runDate": self.run_date.isoformat()}

    def history(self, quantities):
        return pd.DataFrame({
            "product_id": 1,
            "date": pd.date_range(end=self.run_date - timedelta(days=1), periods=len(quantities)),
            "quantity": quantities,
        })

    async def test_health_readiness_and_database_failure(self):
        self.assertEqual((await self.client.get("/health")).json(), {"status": "ok"})
        with patch("stockwise_ml.api.connect_database"):
            self.assertEqual((await self.client.get("/ready")).json(), {"status": "ready"})
        with patch("stockwise_ml.api.connect_database", side_effect=psycopg.OperationalError):
            self.assertEqual((await self.client.get("/ready")).status_code, 503)
            self.assertEqual((await self.client.post("/forecast", json=self.request)).status_code, 503)

    async def test_invalid_requests(self):
        with patch("stockwise_ml.api.load_history") as load:
            for change in [
                {"productId": 0}, {"productId": True}, {"productId": "1"},
                {"productId": 2**31}, {"runDate": "2026-02-30"}, {"runDate": 123},
                {"runDate": (self.run_date + timedelta(days=1)).isoformat()}, {"extra": True},
            ]:
                with self.subTest(change=change):
                    self.assertEqual((await self.client.post("/forecast", json={**self.request, **change})).status_code, 422)
            load.assert_not_called()

    async def test_missing_product_and_insufficient_history(self):
        with patch("stockwise_ml.api.connect_database") as connect:
            connect.return_value.__enter__.return_value.execute.return_value.fetchone.return_value = None
            self.assertEqual((await self.client.post("/forecast", json=self.request)).status_code, 404)
        with patch("stockwise_ml.api.load_history", return_value=self.history([1] * 6)):
            self.assertEqual((await self.client.post("/forecast", json=self.request)).status_code, 422)

    async def test_moving_average_fallback_predicts_today_before_the_persistable_horizon(self):
        with patch("stockwise_ml.api.load_history", return_value=self.history(list(range(1, 8)))) as load:
            response = await self.client.post("/forecast", json=self.request)
        self.assertEqual(response.status_code, 200, response.text)
        load.assert_called_once_with(1, self.run_date)
        result = response.json()
        self.assertEqual(result["modelName"], "moving_average")
        self.assertIsNone(result["mae"])
        self.assertIsNone(result["rmse"])
        self.assertEqual(result["predictions"][0]["predictedQuantity"], "4.429")
        self.assertEqual([point["forecastDate"] for point in result["predictions"]],
                         [(self.run_date + timedelta(days=day)).isoformat() for day in range(1, 8)])

    async def test_evaluated_model_returns_holdout_metrics(self):
        with patch("stockwise_ml.api.load_history", return_value=self.history([1, 2, 3, 4, 5, 6, 7] * 14)):
            response = await self.client.post("/forecast", json=self.request)
        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()
        self.assertEqual(result["modelName"], "seasonal_naive")
        self.assertEqual(result["mae"], "0.000")
        self.assertEqual(result["rmse"], "0.000")
        self.assertEqual(result["predictions"][0]["predictedQuantity"], "2.000")
        self.assertEqual(len(result["predictions"]), 7)

    async def test_quantity_outside_database_range(self):
        with patch("stockwise_ml.api.load_history", return_value=self.history([1000000000] * 7)):
            self.assertEqual((await self.client.post("/forecast", json=self.request)).status_code, 422)
