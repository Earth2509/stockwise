"""Read-only forecasting service for completed Bangkok business dates."""

from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Annotated, Literal

import pandas as pd
import psycopg
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .data import connect_database, extract_daily_demand, latest_complete_date
from .evaluation import compare_models
from .features import HORIZON
from .models import forecast_next_seven
from .prepare import DEFAULT_HISTORY_DAYS

app = FastAPI(title="StockWise Forecast Service", version="1.0.0")
Quantity = Annotated[str, Field(pattern=r"^[0-9]{1,9}\.[0-9]{3}$")]
ModelName = Literal["moving_average", "seasonal_naive", "random_forest"]


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    productId: Annotated[int, Field(strict=True, ge=1, le=2**31 - 1)]
    runDate: date

    @field_validator("runDate", mode="before")
    @classmethod
    def validate_run_date(cls, value):
        if not isinstance(value, str):
            raise ValueError("runDate must use YYYY-MM-DD.")
        try:
            parsed = date.fromisoformat(value)
        except ValueError as error:
            raise ValueError("runDate must use YYYY-MM-DD.") from error
        if parsed.isoformat() != value or parsed <= date(1900, 1, 1):
            raise ValueError("runDate must be a supported YYYY-MM-DD date.")
        if parsed > latest_complete_date() + timedelta(days=1):
            raise ValueError("runDate cannot be in the future.")
        return parsed


class ForecastPoint(BaseModel):
    forecastDate: date
    predictedQuantity: Quantity


class ForecastResponse(BaseModel):
    productId: int
    runDate: date
    modelName: ModelName
    mae: Quantity | None
    rmse: Quantity | None
    predictions: Annotated[list[ForecastPoint], Field(min_length=HORIZON, max_length=HORIZON)]


def storage_quantity(value: float) -> str:
    quantity = Decimal(str(value))
    if not quantity.is_finite() or quantity < 0 or quantity >= Decimal("1000000000"):
        raise HTTPException(422, "Forecast exceeds the supported quantity range.")
    rounded = quantity.quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    if rounded > Decimal("999999999.999"):
        raise HTTPException(422, "Forecast exceeds the supported quantity range.")
    return format(rounded, ".3f")


def load_history(product_id: int, run_date: date) -> pd.DataFrame:
    try:
        with connect_database() as connection:
            exists = connection.execute(
                "SELECT 1 FROM products WHERE id = %s AND deleted_at IS NULL", (product_id,)
            ).fetchone()
            if not exists:
                raise HTTPException(404, "Active product not found.")
            return extract_daily_demand(
                connection, run_date - timedelta(days=DEFAULT_HISTORY_DAYS),
                run_date - timedelta(days=1), product_id=product_id,
            )
    except psycopg.Error as error:
        raise HTTPException(503, "Forecast database unavailable.") from error


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/ready")
def ready():
    try:
        with connect_database() as connection:
            connection.execute("SELECT 1")
    except psycopg.Error as error:
        raise HTTPException(503, "Forecast database unavailable.") from error
    return {"status": "ready"}


@app.post("/forecast", response_model=ForecastResponse)
def forecast(request: ForecastRequest):
    history = load_history(request.productId, request.runDate)
    if len(history) < HORIZON:
        raise HTTPException(422, "At least seven completed daily observations are required.")

    # Predict the unfinished business day recursively before forecasting tomorrow.
    result = compare_models(history, skip_first_forecast_day=True)
    if result.forecasts.empty:
        model_name = "moving_average"
        mae = rmse = None
        rows = forecast_next_seven(model_name, history, skip_first_day=True)
    else:
        rows = result.forecasts
        first = rows.iloc[0]
        model_name = first["model_name"]
        mae, rmse = storage_quantity(first["mae"]), storage_quantity(first["rmse"])

    return ForecastResponse(
        productId=request.productId,
        runDate=request.runDate,
        modelName=model_name,
        mae=mae,
        rmse=rmse,
        predictions=[
            ForecastPoint(
                forecastDate=row.forecast_date.date(),
                predictedQuantity=storage_quantity(row.predicted_quantity),
            )
            for row in rows.itertuples(index=False)
        ],
    )
