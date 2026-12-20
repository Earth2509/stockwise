"""Run the model comparison and export auditable evaluation and forecast CSVs."""

import argparse
from pathlib import Path

import pandas as pd

from .evaluation import ComparisonResult, compare_models


def write_comparison(result: ComparisonResult, output_dir: Path) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    for filename, dataset in (
        ("coverage.csv", result.coverage),
        ("predictions.csv", result.predictions),
        ("metrics-by-product.csv", result.product_metrics),
        ("metrics-overall.csv", result.overall_metrics),
        ("selected-models.csv", result.selected_models),
        ("forecasts.csv", result.forecasts),
    ):
        dataset.to_csv(output_dir / filename, index=False, date_format="%Y-%m-%d", float_format="%.6f")


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare seven-day demand forecasting models.")
    parser.add_argument("--input", type=Path, required=True, help="Path to the daily-demand.csv prepared in Step 24.")
    parser.add_argument("--output-dir", type=Path, help="Output directory (defaults to comparison/ beside the input).")
    args = parser.parse_args()

    try:
        # Read quantities as strings to preserve exact integers through validation.
        demand = pd.read_csv(args.input, dtype={"product_id": "string", "date": "string", "quantity": "string"})
        result = compare_models(demand)
    except (OSError, ValueError, OverflowError) as error:
        parser.exit(1, f"Unable to compare models: {error}\n")

    output_dir = args.output_dir or args.input.parent / "comparison"
    write_comparison(result, output_dir)
    print(f"Input dataset: {args.input.resolve()}")
    print(f"Products evaluated: {len(result.selected_models)} / {len(result.coverage)}")
    print(f"Comparison results: {output_dir.resolve()}")
    if result.selected_models.empty:
        parser.exit(1, "No products have sufficient history for model evaluation. Review coverage.csv.\n")
    print("\nOverall metrics (pooled product-days):")
    print(result.overall_metrics.to_string(index=False, float_format=lambda value: f"{value:.4f}"))
    print("\nSelected models (validation MAE, then RMSE):")
    print(result.selected_models.to_string(index=False, float_format=lambda value: f"{value:.4f}"))


if __name__ == "__main__":
    main()
