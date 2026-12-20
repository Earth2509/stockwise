import argparse
from datetime import date, timedelta
from pathlib import Path

import pandas as pd
import psycopg

from .data import connect_database, extract_daily_demand, latest_complete_date, validate_period
from .features import prepare_features, summarize_history


DEFAULT_HISTORY_DAYS = 180
DEFAULT_OUTPUT_DIR = Path(__file__).resolve().parents[1] / "data"


def write_datasets(demand: pd.DataFrame, features: pd.DataFrame, summary: pd.DataFrame, output_dir: Path) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    for filename, dataset in (
        ("daily-demand.csv", demand), ("features.csv", features), ("history-summary.csv", summary),
    ):
        dataset.to_csv(output_dir / filename, index=False, date_format="%Y-%m-%d")


def calendar_date(value: str) -> date:
    try:
        parsed = date.fromisoformat(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError("Use a date in YYYY-MM-DD format.") from error
    if parsed.isoformat() != value:
        raise argparse.ArgumentTypeError("Use a date in YYYY-MM-DD format.")
    return parsed


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare daily product demand for seven-day forecasting.")
    parser.add_argument("--start-date", type=calendar_date, help="First business date, inclusive.")
    parser.add_argument("--end-date", type=calendar_date, default=latest_complete_date(), help="Last completed business date, inclusive.")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR, help="Directory for generated CSV datasets.")
    args = parser.parse_args()
    try:
        start_date = args.start_date or args.end_date - timedelta(days=DEFAULT_HISTORY_DAYS - 1)
        validate_period(start_date, args.end_date)
        with connect_database() as connection:
            demand = extract_daily_demand(connection, start_date, args.end_date)
        features = prepare_features(demand, args.end_date)
        summary = summarize_history(features)
    except (ValueError, OverflowError) as error:
        parser.error(str(error))
    except psycopg.Error:
        parser.exit(1, "Unable to read demand from PostgreSQL. Check the database connection and schema.\n")

    write_datasets(demand, features, summary, args.output_dir)

    print(f"Business period: {start_date} to {args.end_date}")
    print(f"Products: {len(summary)} | Product-days: {len(demand)}")
    print(f"Products ready for evaluation: {int(summary['evaluation_ready'].sum())} / {len(summary)}")
    print(f"Datasets: {args.output_dir.resolve()}")


if __name__ == "__main__":
    main()
