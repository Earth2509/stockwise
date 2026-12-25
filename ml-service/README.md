# StockWise demand forecasting

The forecasting pipeline reads recorded sales from PostgreSQL, prepares daily demand for active products, and compares seven-day forecasting models. Python 3.12, Pandas, Psycopg and Scikit-learn provide the data and modeling workflow. FastAPI serves seven-day predictions to the Express backend.

## Setup

Start the local PostgreSQL database and configure the repository root `.env` using the existing PostgreSQL settings. The extraction uses a read-only database connection.

From the repository root in Windows PowerShell, use the Python 3.12 launcher. If the launcher cannot find Python, replace `py -3.12` with the full path to the Python 3.12 executable, for example `& "C:\Python312\python.exe"`.

```powershell
py -3.12 -m venv ml-service/.venv
ml-service/.venv/Scripts/python.exe -m pip install -r ml-service/requirements.txt
Set-Location ml-service
./.venv/Scripts/python.exe -m stockwise_ml.prepare
```

The default window is the latest 180 completed calendar days in `Asia/Bangkok`, including yesterday. Specify an inclusive historical range when reproducing an experiment. The end date must be before today's Bangkok date.

```powershell
./.venv/Scripts/python.exe -m stockwise_ml.prepare --start-date 2026-11-01 --end-date 2026-11-06
```

For an alternative destination, pass `--output-dir`. The default generated directory is `ml-service/data/`, which is ignored by Git.

## Dataset contract

The aggregation joins `sales` and `sale_items` and adds item quantities for each product and Bangkok business date. Multiple transactions on the same date become one daily total. Each eligible product has consecutive dates, including zero on dates without recorded sales. Products begin on their creation date or the requested start date, whichever is later. Eligibility is determined by active product status at the end of the requested period. Products archived afterward remain eligible for that historical cutoff.

Validation rejects duplicate product/date rows, missing dates or values, invalid calendar dates, and quantities outside the supported whole-number range. Integer quantities remain exact through ingestion and lag construction.

Recorded sales are a proxy for demand. When a product is out of stock, observed sales may underestimate customer demand. The data pipeline does not infer unobserved lost sales from a zero-sales date.

| Output | Contents |
| --- | --- |
| `daily-demand.csv` | `product_id`, `date`, `quantity` (observed whole units sold) |
| `features.csv` | Daily demand with day of week, month, lags, trailing rolling means, feature readiness, and chronological split |
| `history-summary.csv` | Date coverage, observed days, usable training rows, nonzero training days, validation/test coverage, and evaluation readiness per product |

## Features and chronological evaluation

The target is the quantity sold on the row's business date. Calendar features are available in advance. Sales features use the previous 1, 7, 14 and 28 days and shifted trailing means over 7, 14 and 28 days. The first 28 days lack a complete feature history and remain marked `feature_ready=false`. Missing warm-up values are kept empty rather than filled with zeros.

Every product uses the same chronological cutoffs. The last seven observed dates form the test period, the preceding seven form the validation period, and earlier dates form the training period. A product is marked `evaluation_ready` when it has at least 28 training rows with complete lag features and full seven-day validation and test periods. This is a data-coverage rule. The number of nonzero training days is also reported to help identify sparse sales history.

Historical lag features are computed from preceding actual observations. During seven-day validation and test forecasts, models must forecast recursively from each split's starting cutoff using their own earlier predictions within the horizon. Actual quantities inside a held-out horizon may only be used as evaluation targets. Model selection uses validation results, with the test set reserved for final evaluation.

The existing database seed contains only four transactions and eight sale lines. Use it to verify extraction. The following command creates a separate, reproducible synthetic demonstration dataset with five fictional product series over 180 days (900 product-days). It uses fixed seed 42 and includes weekly patterns, gradual variation, noise and zero-demand days. The command writes the same three CSV files to `data/synthetic-demo/` and performs no database operations.

```powershell
./.venv/Scripts/python.exe -m stockwise_ml.demo
```

Use additional real historical sales when evaluating real forecasting accuracy. Results from synthetic data describe the simulation and should be identified as such in a portfolio demonstration.

## Model comparison

Run the experiment using an explicit `daily-demand.csv` input after preparing the data. For the synthetic demonstration, use:

```powershell
./.venv/Scripts/python.exe -m stockwise_ml.demo
./.venv/Scripts/python.exe -m stockwise_ml.compare --input data/synthetic-demo/daily-demand.csv
```

For recorded sales, first run `stockwise_ml.prepare` and then use `--input data/daily-demand.csv`. Comparison results are written to `comparison/` beside the input dataset, or to the directory specified by `--output-dir`.

The models use the same seven-day forecast horizon. Moving Average uses a trailing seven-day mean, Seasonal Naive repeats the same weekday from the previous week, and Random Forest Regressor uses the calendar, lag and rolling features described above. See the [model comparison report](../docs/forecasting.md) for the evaluation method, hyperparameters, sample results and model-selection decisions.

| Output | Contents |
| --- | --- |
| `coverage.csv` | Product history and evaluation readiness |
| `predictions.csv` | Actual and forecast quantities for each product, model, held-out period and date |
| `metrics-by-product.csv` | MAE and RMSE per product, model and evaluation period |
| `metrics-overall.csv` | Pooled MAE and RMSE per model and evaluation period |
| `selected-models.csv` | Validation-selected model and its validation and test errors per product |
| `forecasts.csv` | Seven predicted quantities per eligible product after the dataset cutoff, with model name and test errors |

Products with insufficient history remain in the coverage report. If no products are eligible, including when the input dataset has no observations, the command writes the coverage report and empty result files, replacing any previous results for that output directory before exiting with an informative error. Generated comparisons stay in `ml-service/data/` by default and are ignored by Git.

## FastAPI forecast service

From the repository root, start the database and service:

```sh
docker compose up -d --build --wait postgres ml-service
```

For local Python development, install the dependencies as described above, then run from `ml-service/` with the PostgreSQL settings in the root `.env`:

```powershell
./.venv/Scripts/python.exe -m uvicorn stockwise_ml.api:app --host 127.0.0.1 --port 8000
```

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/health` | Process health |
| GET | `/ready` | PostgreSQL connectivity; returns 503 when unavailable |
| POST | `/forecast` | Calculate a seven-day forecast for an active product |

Open `http://127.0.0.1:8000/docs` for the OpenAPI interface. The internal POST accepts the product ID and Bangkok run date:

```json
{"productId": 1, "runDate": "2026-12-20"}
```

The response contains the same product ID and run date, a model name, nullable MAE and RMSE, and exactly seven forecast points for the days after the run date. Each quantity and non-null metric is a three-decimal string within PostgreSQL's supported numeric range.

The service reads up to 180 completed days from PostgreSQL. For products eligible for comparison, model selection uses validation scores and reports held-out test scores. Products with at least seven days but insufficient comparison history use Moving Average and return null metrics. Products with fewer than seven days return 422. The model predicts the run date recursively to bridge the unfinished business day, then returns the next seven dates.

The ML service reads history using a read-only database connection. Express authorizes Admin and Manager accounts, validates the service response, and saves the seven predictions together. The ML service is bound to the host loopback interface by Compose.

## Tests

From `ml-service/`, run:

```powershell
./.venv/Scripts/python.exe -m unittest discover -s tests -v
```

For PostgreSQL integration coverage, set `STOCKWISE_TEST_DATABASE_URL` to a dedicated test database connection URL before running the same command. The tests create a uniquely named schema, apply the existing schema and seed, verify Bangkok boundaries, zero-sales dates and product eligibility, and remove the test schema when finished.

## Module responsibilities

- `stockwise_ml/data.py` reads PostgreSQL, aggregates daily sales and validates the input dataset.
- `stockwise_ml/features.py` creates past-only features, assigns chronological splits and summarizes available history.
- `stockwise_ml/prepare.py` provides the command-line entry point and writes CSV datasets.
- `stockwise_ml/demo.py` generates the separate synthetic dataset for demonstration and testing.
- `stockwise_ml/models.py` implements Moving Average, Seasonal Naive and Random Forest forecasts.
- `stockwise_ml/evaluation.py` evaluates each model across held-out horizons, selects a model per product and produces the next seven-day forecasts.
- `stockwise_ml/compare.py` provides the model comparison command and exports results.
- `stockwise_ml/api.py` exposes health, readiness, and validated forecast endpoints.
- `tests/` contains data validation, feature leakage, model, API and PostgreSQL integration tests.
