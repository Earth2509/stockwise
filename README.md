# StockWise

StockWise helps a single warehouse track stock, record sales and decide when to replenish each product. It forecasts daily demand for the next seven days and recommends an order quantity based on current stock and supplier lead time.

[Quick start](#getting-started) · [Portfolio demo](docs/demo.md) · [Screenshots](docs/demo.md#portfolio-screenshots) · [Interview demo](docs/portfolio.md#two-minute-demo) · [Resume bullets](docs/portfolio.md#resume-bullets) · [Architecture](#architecture) · [Forecast results](#forecast-results) · [CI and testing](#automated-testing-and-security) · [Limitations](#known-limitations) · [API reference](#api-reference)

## Key features

- **Inventory** — Search by SKU or name, filter by stock level and trace each balance change through the movement history.
- **Sales** — Lock products in a consistent order and check stock inside a PostgreSQL transaction. A failed sale rolls back every line. Retrying a sale with the same idempotency key avoids a second stock deduction.
- **Access control** — Admins manage accounts. Managers manage the catalog, issue stock and plan replenishment. Staff can receive stock and record sales. Staff see only their own sales and the API omits costs and profits. [Permission matrix](docs/role-based-access-control.md#permission-matrix)
- **Planning** — Compare recent sales with a seven-day forecast. The reorder point combines lead-time demand with two days of safety stock. The recommended quantity covers the lead time and a seven-day review period. [Calculation policy](#calculation-policy)

[Dashboard](docs/screenshots/dashboard.jpg) · [Inventory](docs/screenshots/inventory.jpg) · [Sale details](docs/screenshots/sale-detail.jpg) · [Forecast and reorder](docs/screenshots/forecasting.jpg)

## Architecture

```mermaid
flowchart LR
    Browser[React client] -->|/api| Proxy[NGINX or Vite]
    Proxy --> API[Express]
    API -->|Transactions and queries| DB[(PostgreSQL)]
    API -->|Forecast request| ML[FastAPI]
    ML -->|Read sales history| DB
```

Express checks the account's current role and status on every protected request. For a forecast, it validates the FastAPI response and saves all seven predictions in one transaction. The reorder endpoint combines the saved forecast with the current inventory balance and lead time. [Database schema and ERD](docs/database.md#entity-relationship-diagram)

| Layer | Technology |
| --- | --- |
| Web | React, TypeScript, Vite, Tailwind CSS, Recharts |
| API | Node.js 24, Express, JWT, bcrypt, node-postgres |
| Data | PostgreSQL 18, SQL migrations, Adminer |
| Forecasting | Python 3.12, FastAPI, Pandas, Scikit-learn |
| Delivery and testing | Docker Compose, NGINX, GitHub Actions, Supertest, Python unittest |

## Forecast results

The [synthetic experiment](docs/forecasting.md#reproducible-synthetic-results) uses five products with 180 days each. The pipeline selects a model per product using a seven-day validation window, then evaluates the next seven days. Each forecast uses only information available at its cutoff. The table pools 35 test predictions per model. Errors are in units sold.

| Model | Test MAE | Test RMSE |
| --- | ---: | ---: |
| Moving Average | 1.9611 | 2.6746 |
| Seasonal Naive | 2.0000 | 2.7464 |
| Random Forest | **1.3324** | **1.8177** |

Random Forest had the lowest pooled error. Validation selected it for two products, Moving Average for two and Seasonal Naive for one. [Reproduce the comparison](ml-service/README.md#model-comparison)

## Getting started

Install Git and start Docker with the Compose plugin. The Docker setup runs the app, PostgreSQL, Adminer, and the forecast service in containers. [Install Docker Compose](https://docs.docker.com/compose/install/)

```sh
git clone https://github.com/Earth2509/stockwise.git
cd stockwise
docker version
docker compose version
```

For a first-time setup, copy `.env.example` to `.env` in the repository root. Use `cp .env.example .env` in Bash or `Copy-Item .env.example .env` in PowerShell. In `.env`, set `POSTGRES_PASSWORD` and `JWT_SECRET` to two different generated values. The JWT secret must be at least 32 bytes. The setup guide includes a secret generation command that runs in Docker. [Configure the environment](docs/docker.md#2-configure-env)

```sh
docker compose up -d --build --wait
docker compose ps
docker compose exec backend npm run create-admin -- admin@example.com
```

Enter and confirm an Admin password of at least 15 characters and at most 72 UTF-8 bytes. Sign in with `admin@example.com` and that password. Open **Products** to check for five seed products. For later starts, keep your `.env` and use `docker compose up -d --wait` with the existing account. [Open StockWise](http://127.0.0.1:5173/)

- **Docker setup** covers configuration, startup checks, Adminer, port conflicts, and stopping the stack. [Docker setup guide](docs/docker.md)
- **Portfolio demo** uses a separate database with 25 products and 180 completed Bangkok business dates of synthetic sales. [Start the isolated demo](docs/demo.md#run-the-full-stack-demo-in-docker) · [Try all three roles](docs/demo.md#role-based-walkthrough)
- **Existing volumes** need the database migrations before using the updated backend. [Upgrade an existing database](docs/database.md#upgrade-existing-databases)

### Native local development

Use Node.js 24 and npm for the app and Python 3.12 for FastAPI. You can run Vite, Express, and FastAPI locally with PostgreSQL and Adminer in Docker. [Native development setup](docs/docker.md#native-app-development)

## Automated testing and security

[![StockWise CI](https://github.com/Earth2509/stockwise/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Earth2509/stockwise/actions/workflows/ci.yml)

[GitHub Actions](.github/workflows/ci.yml) runs on pull requests and pushes to `main`. Each job uses its own disposable database.

- `verify` checks frontend lint and build, backend and Python tests, HTTP integration, forecast availability during an ML outage and dependency audits.
- `verify-demo-dataset` validates the seeded data and exercises sales, forecasting and all three roles through the frontend proxy.

[Run the checks locally](docs/security.md#verification) · [Security controls](docs/security.md#implemented-controls)

## Known limitations

- The system supports one warehouse and three fixed roles. Reorder recommendations are advisory. Purchasing happens outside the app.
- Sales measure fulfilled demand. Stockouts can hide unmet demand, and the synthetic experiment cannot establish accuracy for a real warehouse.
- Forecasts require at least seven completed days. Short histories use Moving Average without error metrics. For lead times beyond the forecast horizon, the planner extends demand using the seven-day mean.
- The local deployment uses in-memory rate limits. Existing JWTs remain valid until expiry after a password change. Keep FastAPI and database tools private. [Deployment boundaries](docs/security.md#deployment-boundaries)

## API reference

[Authentication](#admin-authentication) · [Catalog](#product-and-category-api) · [Inventory](#inventory-api) · [Sales](#sales-api) · [Dashboard](#dashboard-api) · [Forecasts](#forecast-api) · [Reorder](#reorder-recommendation-api)

## Health check

With the API running, send `GET /api/health`.

```sh
curl -i http://127.0.0.1:4000/api/health
```

Use `curl.exe` in Windows PowerShell. The expected response is HTTP `200 OK` with this JSON body.

```json
{"status":"ok"}
```

## Database readiness

Start PostgreSQL through Docker Compose and start the API. The API reads the root `.env` from either the repository root or the `server/` directory. It uses `POSTGRES_HOST` and `POSTGRES_HOST_PORT` to reach the database published on the host. For example, a local override of `POSTGRES_HOST_PORT=25432` connects the API to port `25432`.

```sh
curl -i http://127.0.0.1:4000/api/ready
```

`GET /api/health` verifies that Express is serving requests. `GET /api/ready` runs `SELECT 1` through the PostgreSQL connection pool. It returns HTTP `200` with `{"status":"ready","database":"connected"}` on success and HTTP `503` with `{"status":"unavailable","database":"unavailable"}` on failure.

Use `API_PORT` to choose another listening port and `CORS_ORIGINS` to set the comma-separated list of allowed browser origins. The default list permits the Vite dev server at `http://127.0.0.1:5173` and `http://localhost:5173`.

## Admin authentication

Start PostgreSQL and set `JWT_SECRET` in the root `.env`. Use at least 32 bytes of secret material. A fresh local secret can be generated with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.

Create an admin from the repository root. Enter and confirm a password at the masked prompts. The application accepts passwords of at least 15 characters and up to 72 UTF-8 bytes for new accounts.

```sh
npm --prefix server run create-admin -- admin@example.com
```

| Endpoint | Request | Successful response |
| --- | --- | --- |
| `POST /api/auth/login` | JSON with `email` and `password` | `200` with `token`, `tokenType`, and `expiresIn` in seconds |
| `GET /api/auth/me` | `Authorization: Bearer <token>` | `200` with `id`, `email`, and the current `role` under `user` |
| `PATCH /api/auth/password` | Bearer token and JSON with `currentPassword` and `newPassword` | `204` with an empty body |

### API access by role

The API checks account status and role on each protected request. Admin and Manager can manage the catalog, issue stock and access planning tools. Staff can receive stock, record sales and review their own sales. The API omits costs and gross profit for Staff. Admin accounts can create and manage users through `/api/users`. The web app offers User management to Admins and Change password to every signed-in user. [Permissions and account management API](docs/role-based-access-control.md)

Tokens expire after one hour. A login rate limit permits 10 requests per client IP in a 15-minute window and then returns `429`. Invalid credentials, inactive accounts or invalid tokens return `401`. A blocked action returns `403`. Staff requests for sales outside their account return `404`. When `JWT_SECRET` is missing or too short, authentication returns `503` while the health and database readiness endpoints stay available.

## Product and category API

Send `Authorization: Bearer <token>` on every catalog request. Get a token from the login endpoint.

| Method | Endpoint | Result |
| --- | --- | --- |
| `GET` | `/api/categories` | `200` with `{ categories }`, sorted by name |
| `POST` | `/api/categories` | `201` with `{ category }` |
| `GET`, `PATCH` | `/api/categories/:id` | `200` with `{ category }` |
| `DELETE` | `/api/categories/:id` | `204` when no products reference the category |
| `GET` | `/api/products` | `200` with `{ products }`, ordered by ID by default |
| `POST` | `/api/products` | `201` with `{ product }` and a zero-stock inventory record |
| `GET`, `PATCH` | `/api/products/:id` | `200` with `{ product }` |
| `DELETE` | `/api/products/:id` | `204` after deactivating the product |

Staff can read categories and products for filtering and sales. Product responses for Staff omit `unitCost`. Catalog changes require Admin or Manager access.

For category creation and updates, send a JSON object with a `name` of up to 120 characters. Names are trimmed and compared case-sensitively.

For product creation, send `categoryId`, `sku` (up to 64 characters), `name` (up to 160), `unitPrice`, `unitCost`, and `leadTimeDays`. Optional fields are `description` (up to 2,000 characters or `null`) and `lowStockThreshold` (defaults to zero). Send `PATCH` with the fields to change. Prices and costs accept nonnegative numbers or decimal strings with up to ten integer digits and two fractional digits. The API returns money as decimal strings, such as `"1490.90"`, to preserve precision. Lead time and threshold are nonnegative integers.

Product lists accept an optional `categoryId`, `search`, `sortBy`, and `sortDir`, plus a `limit` between 1 and 100 (default 50) and an `offset` starting at 0. Search accepts up to 160 characters and matches literal substrings in the name or SKU without regard to case. Surrounding whitespace is ignored. Sort fields are `id` (default), `name`, `sku`, `unitPrice`, and `createdAt`. Use `sortDir=asc` (default) or `sortDir=desc`. Ties are ordered by ascending product ID. For example, `GET /api/products?categoryId=1&search=keyboard&sortBy=unitPrice&sortDir=asc&limit=20` searches the selected category and sorts all matches before returning the first page. Deactivated products are excluded from lists and return `404` on detail, update, and delete requests. They keep their SKU, inventory, and history.

The API returns `400` for invalid input, `401` for missing or invalid credentials, `404` for missing records, `409` for duplicate names or SKUs and for referenced categories, and `422` when a product references a category that does not exist.

## Inventory API

Send `Authorization: Bearer <token>` for all inventory requests. The inventory list and detail endpoints cover active products and return the balance, low-stock threshold, and `isLowStock`. A balance at or below its threshold is low stock.

| Method | Endpoint | Result |
| --- | --- | --- |
| `GET` | `/api/inventory` | `200` with `{ inventory }`, ordered by product ID by default |
| `GET` | `/api/inventory/:productId` | `200` with `{ inventory }` for one product |
| `POST` | `/api/inventory/:productId/stock-in` | `201` with the recorded `{ movement }` |
| `POST` | `/api/inventory/:productId/stock-out` | `201` with the recorded `{ movement }` |
| `GET` | `/api/inventory/:productId/movements` | `200` with `{ movements }`, newest first |

The list and movement history accept `limit` from 1 to 100 (default 50) and `offset` starting at 0. The inventory list also accepts `lowStock=true` or `lowStock=false` and the same literal `search` option as products. Inventory supports `sortBy=id` (default), `name`, `sku`, or `quantityOnHand`, and `sortDir=asc` (default) or `desc`. Filtering and sorting take place before pagination. Ties use ascending product ID. For example, `GET /api/inventory?lowStock=true&search=ssd&sortBy=quantityOnHand` shows the matching low-stock items from lowest to highest balance. Movement history remains available by product ID after deactivation and includes manual and sale movements.

Stock in and stock out accept a positive integer `quantity` and an optional `note` of up to 500 characters. For example, send the following JSON when receiving five units.

```json
{"quantity":5,"note":"Opening stock"}
```

Each movement records the user, direction, quantity, timestamp, and balance before and after the change. Updating the balance and inserting the movement run as one atomic database statement. The API returns `400` for invalid input, `401` for missing or invalid credentials, `404` when the requested inventory or product is unavailable, and `409` when the change would take the balance outside the supported range of 0 through 2,147,483,647.

## Sales API

Send `Authorization: Bearer <token>` for every sales request.

| Method | Endpoint | Result |
| --- | --- | --- |
| `POST` | `/api/sales` | `201` with `{ sale }` including its items and a location header |
| `GET` | `/api/sales` | `200` with `{ sales }`, newest sales first |
| `GET` | `/api/sales/:id` | `200` with `{ sale }` including its items |

To record a sale, send one to 100 items containing a positive integer `productId` and `quantity`. The maximum quantity per product is 2,147,483,647. Repeated product IDs are combined into one sale item.

```json
{
  "items": [
    { "productId": 1, "quantity": 2 },
    { "productId": 3, "quantity": 1 }
  ]
}
```

The server generates the sale number, uses the database time for the sale, and records the authenticated user. It locks the requested products in ascending ID order and captures their names, SKUs, unit prices, and costs from the locked rows. A single transaction creates the sale header, deducts stock, saves the sale items, and records their `SALE` movements. If any step fails, the transaction rolls back all writes.

Staff see only their own sales. The API omits `totalCost`, `grossProfit` and item `unitCost` for Staff on reads, creation and retries. Admins and Managers can also see historical demo sales without an assigned user.

Full sale summaries include `saleNumber`, `soldAt`, `createdBy`, `itemCount` (distinct product lines), `totalAmount`, `totalCost`, and `grossProfit`. Money is returned as exact decimal strings in THB, including negative gross profit when costs exceed revenue. Sale detail returns item quantities, line totals, and the stored `sku`, `name`, `unitPrice`, and `unitCost` for each line. Catalog edits and deactivation leave these details intact. Apply the [sales migrations](docs/database.md#upgrade-existing-databases) before starting the updated backend with an existing database.

Clients can send an optional `Idempotency-Key` header on `POST /api/sales`. Use 1–128 ASCII letters, digits, underscores, or hyphens. Use a fresh key for each new sale and reuse it for retries of that sale, including after a timeout. A matching retry returns the original `201` response and `Location`, including when requests arrive concurrently. The server compares the combined quantities per product, so line order and repeated lines do not change the request identity. Reusing a successful key with different products or quantities returns `409`. Keys belong to a user and are committed only for successful sales. Requests without a key are processed separately. The Sales page saves the original request in the tab session and offers **Retry previous sale** when it cannot confirm the outcome.

Sale lists support `limit` from 1 to 100 (default 50) and `offset` starting at 0. The API returns `400` for invalid requests, `401` for missing or invalid credentials, `404` for an unknown sale, `422` for an unknown or inactive product, and `409` for insufficient stock or missing inventory. Product-related conflicts include the affected `productId`.

## Dashboard API

Send `Authorization: Bearer <token>` with `GET /api/dashboard` to retrieve a dashboard snapshot. Staff see inventory and their own sales, including daily totals and top products. Admin and Manager see all sales.

The optional `startDate` and `endDate` parameters use `YYYY-MM-DD`. Supply both dates for an inclusive range of up to 366 calendar days. With both omitted, the API uses the last seven calendar days including today. All business dates use `Asia/Bangkok`. An invalid date range returns `400` and missing or invalid credentials return `401`.

The regular seed includes sales for the following date range. Use an Admin or Manager token to view them. For the rolling demo dataset, select the latest 30 completed business dates.

```sh
curl -H "Authorization: Bearer <token>" "http://127.0.0.1:4000/api/dashboard?startDate=2026-11-01&endDate=2026-11-06"
```

| Field | Contents |
| --- | --- |
| `period` | Inclusive `startDate`, `endDate`, and `timeZone` |
| `summary` | `saleCount`, `unitsSold`, `revenue`, `cost`, `grossProfit`, `activeProductCount`, `lowStockCount`, and `outOfStockCount` |
| `dailySales` | One entry per date with `date`, sale count, units sold, revenue, cost, and gross profit. Days without sales have zero totals. |
| `topProducts` | Up to five products with `productId`, `sku`, `name`, `unitsSold`, and `revenue`, ranked by units sold, then revenue and product ID. |
| `lowStockProducts` | Up to ten active products with `productId`, `sku`, `name`, `quantityOnHand`, and `lowStockThreshold`, ordered by balance and product ID. |

Staff responses omit `cost` and `grossProfit` from the summary and daily rows. Sales metrics and top products use the selected period and the recorded sale-item prices and costs. Revenue and cost are quantity-weighted, and gross profit is revenue minus cost. Previously sold products remain in historical sales metrics after deactivation. Monetary amounts in THB and aggregate units sold are exact decimal strings.

Inventory metrics show current active products regardless of the selected sales period. The low-stock count includes products whose recorded balance is at or below their threshold, including products with zero balance. Products without an inventory record are included in the active product count but have no recorded stock balance. Counts cover all eligible products, while the low-stock preview is limited to ten. Use `GET /api/inventory?lowStock=true` for the paginated list.

## API integration tests

Run the tests against a PostgreSQL test database. Use a connection URL with the database host, port, name, and credentials. The database user needs permission to create a schema. The tests load the repository schema and seed data into a uniquely named schema and drop it at the end.

```powershell
$env:STOCKWISE_TEST_DATABASE_URL = 'postgresql://test_user:TEST_PASSWORD@127.0.0.1:25432/stockwise_test'
npm.cmd --prefix server test
```

## Frontend development

The frontend uses Tailwind CSS and React Router for the responsive application shell, role-based navigation and protected routes, product and category management, inventory management, sales management, and forecasting. The dashboard displays sales trends, top products, and current inventory metrics using the Dashboard API and Recharts. The Forecasting page shows product-specific actual and predicted demand, model metrics, and reorder guidance. For local startup and API proxy settings, follow [native development setup](docs/docker.md#native-app-development). The frontend guide lists the routes and checks. [Frontend guide](client/README.md)

### Frontend checks

```sh
npm --prefix client run lint
npm --prefix client run build
```

## Local database

Docker Compose defaults to PostgreSQL at `127.0.0.1:15432` and Adminer at `127.0.0.1:8080`. Both host ports can be configured in `.env`. The database guide covers configuration, startup, and verification. [Database setup](docs/database.md#local-database-with-docker-compose)

## Forecasting data preparation

The Python data pipeline aggregates daily units sold using Bangkok business dates, fills zero-sales dates, validates product-level history, and prepares past-only lag and rolling features with chronological training, validation, and test periods. Moving Average, Seasonal Naive and Random Forest models produce recursive seven-day forecasts and are compared using MAE and RMSE. See the [forecasting guide](ml-service/README.md) for setup and experiments, and the [model comparison report](docs/forecasting.md) for the evaluation method and results.

## Forecast API

Start the forecast service alongside PostgreSQL using Docker Compose:

```sh
docker compose up -d --build --wait postgres ml-service
```

The service listens on port 8000 by default. If the host port changes, update both `ML_SERVICE_HOST_PORT` and `ML_SERVICE_URL` in the local `.env`. For native development, Express uses `ML_SERVICE_URL`. Within Compose, Express connects to `ml-service:8000` over the internal network. The browser only needs the Express API.

Send an Admin or Manager bearer token for all forecast endpoints. Staff requests return HTTP `403`.

| Method | Endpoint | Result |
| --- | --- | --- |
| `POST` | `/api/forecasts/:productId` | `201` with `{ forecast }` and seven saved predictions |
| `GET` | `/api/forecasts/:productId` | `200` with the latest saved `{ forecast }`, or `{ forecast: null }` |
| `GET` | `/api/forecasts/:productId/history` | `200` with `{ history }` containing recent actual demand |

The POST accepts an empty body and calculates a new forecast for an active product. The response contains `productId`, `runAt`, `modelName`, `mae`, `rmse`, and seven `predictions` with `forecastDate` and `predictedQuantity`. Quantities and error metrics are decimal strings with three fractional digits.

Live forecasts use up to 180 completed Bangkok business dates. The seven saved predictions cover tomorrow through seven days after the run date. A recursive prediction for the unfinished day bridges the gap. If history is too short for model comparison but spans at least seven days, the service uses Moving Average with null MAE and RMSE. The API stores all seven rows atomically and preserves earlier runs.

The API returns `400` for invalid requests, `401` for missing or invalid credentials, `403` for Staff, `404` for an unknown or inactive product, `422` for insufficient or unsupported demand data, `502` for an invalid service response, and `503` when the forecast service is unavailable. Saved forecasts remain accessible even when the ML service is offline.

The history endpoint returns `productId`, the current Bangkok `asOfDate`, and up to 14 completed daily `actuals` with `date` and `quantity` as an exact integer string. History starts on the product creation date, fills dates without sales with zero, and excludes the unfinished current business day. Unknown or inactive products return `404`.

See the [forecast service guide](ml-service/README.md#fastapi-forecast-service) for the internal API and local development.

## Reorder Recommendation API

Send an Admin or Manager token in `Authorization: Bearer <token>` with `GET /api/reorder-recommendations/:productId` to retrieve replenishment guidance for an active product. Generate the product's forecast using the Forecast API first.

The API reads the latest forecast, the product's configured lead time, and current inventory in one PostgreSQL snapshot. It uses the Bangkok business date to determine forecast freshness and calculates guidance for the upcoming days. Recommendations are read-only and recalculate when the stock balance or lead time changes.

### Calculation policy

The seven-day forecast supplies the expected demand for the first seven upcoming dates. For longer periods, each extra day uses the mean of the seven forecast quantities. This is a planning assumption for demand beyond the model's horizon.

| Measure | Calculation |
| --- | --- |
| Average daily demand | Sum of the seven predictions / 7 |
| Lead-time demand | Expected total demand over the product's lead time |
| Safety stock | Round up two days of average daily demand to whole units |
| Reorder point | Round up lead-time demand to whole units, then add safety stock |
| Target stock | Round up expected demand over lead time plus a seven-day review period, then add safety stock |
| Recommended order quantity | When stock is at or below the reorder point and below target stock, order target stock minus current stock. Otherwise, order zero. |

The two-day safety stock and seven-day review period are fixed planning assumptions for the single-warehouse project. The existing low-stock threshold continues to drive inventory alerts independently. Expected demand is retained at full precision during calculation. Whole-unit decisions are rounded upward.

For example, a forecast of 1, 2, 3, 4, 5, 6 and 7 units with a three-day lead time gives a lead-time demand of 6, safety stock of 8, reorder point of 14, and target stock of 48. With 14 units on hand, 34 units are recommended. With 15 units on hand, no order is recommended.

### Response

The endpoint returns `200` with `{ recommendation }`. The object includes `productId`, `quantityOnHand`, `leadTimeDays`, `asOfDate`, `forecastRunAt`, `modelName`, `safetyStockDays`, `reviewPeriodDays` and `status`, plus the calculated fields `forecastDemand7Days`, `averageDailyDemand`, `leadTimeDemand`, `safetyStock`, `reorderPoint`, `targetStock`, `shouldReorder` and `recommendedOrderQuantity`.

Forecast demands are decimal strings with three fractional digits. Calculated whole-unit quantities are integer strings to preserve exact values for large lead times and demand. The current inventory balance and lead time remain numbers.

| Status | Meaning |
| --- | --- |
| `available` | A complete forecast for the current Bangkok date and an inventory balance are available. |
| `forecast_required` | No forecast exists yet, including products with insufficient historical data. Generate a forecast when sufficient history is available. |
| `forecast_stale` | The latest run is from a different business date. Generate a fresh forecast. |
| `forecast_incomplete` | The latest run contains fewer than seven forecast points. Generate a complete forecast. |
| `inventory_unavailable` | The product has no inventory record. |

Unavailable recommendations return null for the calculated quantities and `shouldReorder`. The endpoint returns `400` for invalid IDs, `401` for missing or invalid credentials, `403` for Staff and `404` for unknown or inactive products.

## Project structure

| Directory | Purpose |
| --- | --- |
| [`client/`](client/) | React, TypeScript, and Vite frontend |
| [`server/`](server/) | Node.js and Express API |
| [`ml-service/`](ml-service/) | Python demand preparation, model comparison, and FastAPI forecasting service |
| [`database/`](database/) | PostgreSQL schema and seed data |
| [`docs/`](docs/) | Project documentation |

## License

[MIT](LICENSE)
