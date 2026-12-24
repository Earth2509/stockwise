# Demo dataset

The synthetic portfolio dataset contains 25 active products across five categories and sales over the 180 completed business dates ending yesterday in Asia/Bangkok. It uses five demand patterns (steady, weekend peaks, growth, intermittent demand, and slow-moving products), up to three multi-item sales per day, opening stock, and weekly replenishment. Quantities and prices are synthetic and reproducible for the same initialization date. Stable product/day variation adds noise to the recurring demand patterns.

At initialization, 15 products are above their low-stock thresholds, five have positive low stock, and five are out of stock. Every sale item has a matching SALE movement, and every inventory balance is reconciled to the movement ledger. Prices and costs are recorded on sale items. No real customer data, admin credentials, or saved forecasts are included.

## Run the full-stack demo in Docker

Run the commands from the repository root after cloning StockWise and starting Docker. The demo uses a separate Compose project called `stockwise-demo`. Its database is `stockwise_demo` and its data lives in the volume `demo_data` within that project. [Clone and check Docker](docker.md#1-clone-and-check-docker)

### Configure .env.demo

For the first run, create `.env.demo` in the repository root with the lines below. Generate two values as described in the Docker setup guide. Use the first for both demo database password settings and the second for `JWT_SECRET`. Replace every placeholder. Keep your existing `.env.demo` for later starts so it matches the demo volume. [Generate local credentials](docker.md#2-configure-env)

```dotenv
DEMO_POSTGRES_PASSWORD=YOUR_DEMO_DATABASE_PASSWORD
DEMO_POSTGRES_PORT=35432
POSTGRES_HOST=127.0.0.1
POSTGRES_HOST_PORT=35432
POSTGRES_DB=stockwise_demo
POSTGRES_USER=stockwise_demo
POSTGRES_PASSWORD=YOUR_DEMO_DATABASE_PASSWORD
JWT_SECRET=YOUR_DEMO_JWT_SECRET
API_HOST=127.0.0.1
API_PORT=4400
CORS_ORIGINS=http://127.0.0.1:5473,http://localhost:5473
ML_SERVICE_URL=http://127.0.0.1:8800
ML_SERVICE_TIMEOUT_MS=30000
```

### Start and sign in

```sh
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml config --quiet
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml up -d --build --wait
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml ps
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml exec backend npm run create-admin -- admin@example.test
```

Choose a password when prompted and sign in with `admin@example.test`. Reuse that account on later starts. If the existing demo volume was initialized with an earlier StockWise version, apply the documented migrations before starting the updated backend. [Open the demo](http://127.0.0.1:5473/) · [Upgrade an existing database](database.md#upgrade-existing-databases)

To inspect the database in Adminer, choose **PostgreSQL** and use server `demo-postgres`, database and username `stockwise_demo`, and the demo database password. [Open Demo Adminer](http://127.0.0.1:18082/) · [Change the published ports](docker.md#local-ports)

### Verify the initial dataset

Run the verifier before creating new sales or adjusting inventory.

```sh
# Bash
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml exec -T demo-postgres psql -X -v ON_ERROR_STOP=1 -U stockwise_demo -d stockwise_demo < database/demo-verify.sql
```

```powershell
Get-Content -LiteralPath 'database/demo-verify.sql' -Raw | docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml exec -T demo-postgres psql -X -v ON_ERROR_STOP=1 -U stockwise_demo -d stockwise_demo
```

## Native development alternative

Install the app and ML dependencies as described in the native development guide. If the full demo stack is already running, stop its `frontend`, `backend`, and `ml-service` containers to free their host ports. Start just the demo database for this setup. [Native development prerequisites](docker.md#native-app-development)

```powershell
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml up -d --wait demo-postgres
```

From the repository root in PowerShell, create an Admin once, then start Express, FastAPI, and Vite in separate terminals. The dotenv command overrides inherited variables with the demo settings.

```powershell
ml-service/.venv/Scripts/python.exe -m dotenv -f .env.demo run --override -- node server/src/scripts/create-admin.js admin@example.test
ml-service/.venv/Scripts/python.exe -m dotenv -f .env.demo run --override -- node server/src/server.js
```

```powershell
ml-service/.venv/Scripts/python.exe -m dotenv -f .env.demo run --override -- ml-service/.venv/Scripts/python.exe -m uvicorn stockwise_ml.api:app --app-dir ml-service --host 127.0.0.1 --port 8800
```

```powershell
$env:STOCKWISE_API_TARGET = 'http://127.0.0.1:4400'
npm.cmd --prefix client run dev -- --host 127.0.0.1 --port 5473 --strictPort
```

Open http://127.0.0.1:5473 and sign in using the demo admin. Use the native alternative only while the containerized frontend and backend are stopped to avoid port conflicts.

## Demo walkthrough

- Open Dashboard and select the last 30 completed days to see revenue, profit, and top products.
- Open Inventory and inspect a product's opening stock, weekly replenishments, and sale movements. The low-stock filter includes ten products, five of which have zero stock.
- Open Sales and view a historical multi-item transaction.
- Open Forecasting and generate a new forecast for a product such as the 1 TB NVMe SSD, Wireless Mouse, or 1080p Webcam. These demonstrate different demand patterns. Inspect the seven-day prediction, model metrics and reorder recommendation.

The demo dataset is relative to its initialization date. As time passes, the later dates have zero recorded sales until you add new ones. To create a fresh snapshot alongside an existing demo, use a different Compose project name and assign free host ports for its published services. The project name gives the new stack a separate volume.

Stop the demo stack and keep its volume.

```powershell
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml stop
```

## Verification

`database/demo-verify.sql` checks the initial dataset in a read-only transaction. It verifies counts, 180 consecutive completed dates, multiple demand patterns, sale-item movements, nonnegative running balances, ledger reconciliation, and the stock distribution. Run it before performing new sales or inventory changes.

GitHub Actions starts the isolated full-stack demo Compose project, runs the verifier, verifies that the seed rejects a different database and a second run, tests the browser-facing API, and removes the disposable project. The HTTP check covers login, catalog search, manual stock movements, concurrent sale retries, historical sale labels, dashboard totals, demand history, forecasts, and reorder recommendations. The regular seed and backend integration fixtures remain unchanged.
