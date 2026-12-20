"""Generate reproducible synthetic demand solely for forecasting demonstrations."""

from datetime import date, timedelta
from random import Random

import pandas as pd

from .data import validate_daily_demand
from .features import prepare_features, summarize_history
from .prepare import DEFAULT_OUTPUT_DIR, write_datasets


DEMO_END_DATE = date(2026, 11, 6)
DEMO_DAYS = 180
DEMO_SEED = 42


def generate_demo_demand() -> pd.DataFrame:
    random = Random(DEMO_SEED)
    first_date = DEMO_END_DATE - timedelta(days=DEMO_DAYS - 1)
    records = []
    # Profiles represent five fictional product series with weekly patterns and noise.
    for product_id, base in enumerate((3, 5, 2, 1, 4), start=1):
        for offset in range(DEMO_DAYS):
            business_date = first_date + timedelta(days=offset)
            weekly = 1.4 if business_date.weekday() >= 5 else 0.85
            trend = 1 + offset / (DEMO_DAYS * 5)
            quantity = max(0, round(base * weekly * trend + random.gauss(0, base * 0.45)))
            if random.random() < 0.08:
                quantity = 0
            records.append({"product_id": product_id, "date": business_date, "quantity": quantity})
    return validate_daily_demand(pd.DataFrame(records))


def main() -> None:
    demand = generate_demo_demand()
    features = prepare_features(demand, DEMO_END_DATE)
    summary = summarize_history(features)
    output_dir = DEFAULT_OUTPUT_DIR / "synthetic-demo"
    write_datasets(demand, features, summary, output_dir)
    print(f"Synthetic demonstration only | Seed: {DEMO_SEED} | Product-days: {len(demand)}")
    print(f"Products ready for evaluation: {int(summary['evaluation_ready'].sum())} / {len(summary)}")
    print(f"Datasets: {output_dir.resolve()}")


if __name__ == "__main__":
    main()
