# Demo dataset

The synthetic portfolio dataset contains 25 active products across five categories and sales over the 180 completed business dates ending yesterday in Asia/Bangkok. It uses five demand patterns (steady, weekend peaks, growth, intermittent demand, and slow-moving products), up to three multi-item sales per day, opening stock, and weekly replenishment. Quantities and prices are synthetic and reproducible for the same initialization date. Stable product/day variation adds noise to the recurring demand patterns.

At initialization, 15 products are above their low-stock thresholds, five have positive low stock, and five are out of stock. Every sale item has a matching SALE movement, and every inventory balance is reconciled to the movement ledger. Prices and costs are recorded on sale items. No real customer data, admin credentials, or saved forecasts are included.

## Start an isolated demo database

Run the following from the repository root in PowerShell with Docker Desktop running. The demo Compose project is named stockwise-demo and uses database stockwise_demo, volume demo_data scoped to that project, and host port 35432. The regular Compose project's database, volume, and root .env do not participate.

Create an ignored .env.demo file once with separate generated credentials, or use the existing local demo environment file if it is already prepared. Keep it for subsequent starts because PostgreSQL uses its initial password when the volume is created.

```powershell
if (Test-Path '.env.demo') { throw 'Use the existing .env.demo file.' }
$demoPassword = node -e "process.stdout.write(require('node:crypto').randomBytes(24).toString('hex'))"
$demoJwt = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
@"
DEMO_POSTGRES_PASSWORD=$demoPassword
DEMO_POSTGRES_PORT=35432
POSTGRES_HOST=127.0.0.1
POSTGRES_HOST_PORT=35432
POSTGRES_DB=stockwise_demo
POSTGRES_USER=stockwise_demo
POSTGRES_PASSWORD=$demoPassword
JWT_SECRET=$demoJwt
API_HOST=127.0.0.1
API_PORT=4400
CORS_ORIGINS=http://127.0.0.1:5473,http://localhost:5473
ML_SERVICE_URL=http://127.0.0.1:8800
ML_SERVICE_TIMEOUT_MS=30000
"@ | Set-Content -LiteralPath '.env.demo' -Encoding utf8
```

For database-only development, start and verify the demo database.

```powershell
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml up -d --wait demo-postgres
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml ps
Get-Content -LiteralPath database/demo-verify.sql -Raw | docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml exec -T demo-postgres psql -X -v ON_ERROR_STOP=1 -U stockwise_demo -d stockwise_demo
```

The first initialization runs the existing schema and the dedicated demo seed. Restarting the same project retains its data. The seed rejects other database names and nonempty tables inside a transaction.

## Run the full-stack demo in Docker

Use the same `.env.demo` file and demo volume. Start all five services and create an admin once for a fresh demo database.

```powershell
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml up -d --build --wait
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml exec backend npm run create-admin -- admin@example.test
```

Open http://127.0.0.1:5473 and sign in. The demo API listens on 4400, FastAPI on 8800, Adminer on 18082, and PostgreSQL on 35432 by default. See the [full-stack Docker guide](docker.md) for custom ports and readiness checks.

## Native development alternative

Install the frontend, backend and ML dependencies using the existing setup guides. In separate PowerShell terminals from the repository root, create a demo admin once, start the backend, ML service, and frontend. These demo ports differ from the regular local services. The dotenv command explicitly overrides any PostgreSQL settings already exported in the terminal.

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

- Open Dashboard and select a date range (for example, the last 30 completed days) to see revenue, profit, and top products.
- Open Inventory and inspect a product's opening stock, weekly replenishments, and sale movements. The low-stock filter includes ten products, five of which have zero stock.
- Open Sales and view a historical multi-item transaction.
- Open Forecasting and generate a new forecast for a product such as the 1 TB NVMe SSD, Wireless Mouse, or 1080p Webcam. These demonstrate different demand patterns. Inspect the seven-day prediction, model metrics and reorder recommendation.

The demo dataset is a snapshot relative to the initialization date. As time passes, the application includes later dates with zero recorded sales. For a fresh 180-day snapshot, start a new dedicated demo project with a new project name and its own volume and free host port. Always keep demo data and credentials separate from real databases.

Stop the demo database while preserving its volume.

```powershell
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml stop
```

## Verification

database/demo-verify.sql checks the initial dataset in a read-only transaction. It verifies counts, 180 consecutive completed dates, multiple demand patterns, sale-item movements, nonnegative running balances, ledger reconciliation, and the stock distribution. Run it before performing new sales or inventory changes.

GitHub Actions starts the isolated full-stack demo Compose project, runs the verifier, verifies that the seed rejects a different database and a second run, tests the browser-facing API, and removes the disposable project. The HTTP check covers login, catalog search, manual stock movements, concurrent sale retries, historical sale labels, dashboard totals, demand history, forecasts, and reorder recommendations. The regular seed and backend integration fixtures remain unchanged.
