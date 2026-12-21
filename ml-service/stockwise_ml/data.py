from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from numbers import Integral, Real
import os
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
import psycopg
from dotenv import load_dotenv


BUSINESS_TIME_ZONE = "Asia/Bangkok"
DAILY_COLUMNS = ["product_id", "date", "quantity"]
PROJECT_ROOT = Path(__file__).resolve().parents[2]

# Use a half-open business-date interval to keep the sales timestamp index usable.
# A product contributes rows from its creation date if it is active at the cutoff.
DAILY_DEMAND_SQL = """
WITH bounds AS (
    SELECT %(start_date)s::date AS start_date, %(end_date)s::date AS end_date
), eligible_products AS (
    SELECT p.id AS product_id,
           greatest(b.start_date, (p.created_at AT TIME ZONE 'Asia/Bangkok')::date) AS first_date
    FROM products AS p CROSS JOIN bounds AS b
    WHERE (%(product_id)s::integer IS NULL OR p.id = %(product_id)s) AND p.created_at < ((b.end_date + 1)::timestamp AT TIME ZONE 'Asia/Bangkok')
      AND (p.deleted_at IS NULL OR p.deleted_at >= ((b.end_date + 1)::timestamp AT TIME ZONE 'Asia/Bangkok'))
), daily_sales AS (
    SELECT i.product_id, (s.sold_at AT TIME ZONE 'Asia/Bangkok')::date AS sale_date,
           sum(i.quantity)::bigint AS quantity
    FROM sales AS s
    JOIN sale_items AS i ON i.sale_id = s.id
    JOIN eligible_products AS p ON p.product_id = i.product_id
    CROSS JOIN bounds AS b
    WHERE s.sold_at >= (b.start_date::timestamp AT TIME ZONE 'Asia/Bangkok')
      AND s.sold_at < ((b.end_date + 1)::timestamp AT TIME ZONE 'Asia/Bangkok')
    GROUP BY i.product_id, sale_date
)
SELECT p.product_id, p.first_date + offsets.day_offset AS date,
       coalesce(d.quantity, 0)::bigint AS quantity
FROM eligible_products AS p CROSS JOIN bounds AS b
CROSS JOIN LATERAL generate_series(0, b.end_date - p.first_date) AS offsets(day_offset)
LEFT JOIN daily_sales AS d
  ON d.product_id = p.product_id AND d.sale_date = p.first_date + offsets.day_offset
ORDER BY p.product_id, date
"""


def latest_complete_date() -> date:
    return datetime.now(ZoneInfo(BUSINESS_TIME_ZONE)).date() - timedelta(days=1)


def validate_period(start_date: date, end_date: date) -> None:
    if start_date > end_date:
        raise ValueError("The start date must be on or before the end date.")
    if end_date > latest_complete_date():
        raise ValueError("The end date must be a completed Bangkok business date.")


def connect_database() -> psycopg.Connection:
    load_dotenv(PROJECT_ROOT / ".env")
    connection = psycopg.connect(
        host=os.getenv("POSTGRES_HOST", "127.0.0.1"),
        port=os.getenv("POSTGRES_HOST_PORT", "15432"),
        dbname=os.getenv("POSTGRES_DB", "stockwise"),
        user=os.getenv("POSTGRES_USER", "stockwise"),
        password=os.getenv("POSTGRES_PASSWORD"),
        connect_timeout=5,
    )
    connection.read_only = True
    return connection


def extract_daily_demand(connection: psycopg.Connection, start_date: date, end_date: date, *, product_id: int | None = None) -> pd.DataFrame:
    validate_period(start_date, end_date)
    with connection.cursor() as cursor:
        cursor.execute(DAILY_DEMAND_SQL, {"start_date": start_date, "end_date": end_date, "product_id": product_id})
        rows = cursor.fetchall()
    return validate_daily_demand(pd.DataFrame(rows, columns=DAILY_COLUMNS))


def whole_number(value: object, minimum: int, maximum: int) -> int:
    # Large floating-point inputs may already have lost integer precision upstream.
    if isinstance(value, Real) and not isinstance(value, Integral) and abs(value) > 2**53 - 1:
        raise ValueError("Floating-point value exceeds the safe integer range.")
    try:
        number = Decimal(str(value))
    except InvalidOperation as error:
        raise ValueError("Expected a whole number.") from error
    if not number.is_finite() or not minimum <= number <= maximum or number != number.to_integral_value():
        raise ValueError("Whole number is outside the supported range.")
    return int(number)


def calendar_value(value: object) -> date:
    if isinstance(value, str):
        parsed = date.fromisoformat(value)
        if parsed.isoformat() != value:
            raise ValueError("Daily demand strings must use the YYYY-MM-DD format.")
        return parsed
    if isinstance(value, date) and not (isinstance(value, datetime) and value.tzinfo is not None):
        return value
    raise ValueError("Daily demand dates must be timezone-free calendar dates.")


def validate_daily_demand(demand: pd.DataFrame) -> pd.DataFrame:
    if not set(DAILY_COLUMNS).issubset(demand.columns):
        raise ValueError("Daily demand must contain product_id, date and quantity.")
    frame = demand[DAILY_COLUMNS].copy()
    if frame.isna().any().any():
        raise ValueError("Daily demand contains missing values.")

    for column, minimum, maximum in (("product_id", 1, 2**31 - 1), ("quantity", 0, 2**63 - 1)):
        try:
            values = [whole_number(value, minimum, maximum) for value in frame[column]]
            frame[column] = pd.array(values, dtype="Int64")
        except ValueError as error:
            raise ValueError(f"{column} must contain whole numbers in the supported range.") from error

    dates = pd.to_datetime(frame["date"].map(calendar_value), errors="raise")
    if dates.dt.tz is not None or not dates.eq(dates.dt.normalize()).all():
        raise ValueError("Daily demand dates must be timezone-free calendar dates.")
    frame["date"] = dates
    if frame.duplicated(["product_id", "date"]).any():
        raise ValueError("Daily demand contains duplicate product/date rows.")

    frame = frame.sort_values(["product_id", "date"]).reset_index(drop=True)
    gaps = frame.groupby("product_id", sort=False)["date"].diff().dropna()
    if not gaps.dt.days.eq(1).all():
        raise ValueError("Daily demand must contain consecutive dates for each product.")
    return frame
