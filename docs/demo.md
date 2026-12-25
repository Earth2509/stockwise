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

## Role-based walkthrough

Start with a fresh demo and run the dataset verifier before recording any transactions. Use separate browser sessions or sign out between accounts. Demo sales have no assigned user, so a newly created Staff account starts with an empty sales history.

1. Sign in as Admin. Open **User management**, select **Add user** and create a Manager and a Staff account with distinct test emails and passwords. Note a historical sale URL from **Sales**. Try to disable the only active Admin and confirm that the app displays the rejection.
2. Sign in as Manager. Open **Forecasting**, select Mechanical Keyboard and generate a forecast. Check the seven predictions and reorder recommendation. Open the historical sale and check the cost and gross profit. Enter `/users` directly and verify that the app redirects to Dashboard.
3. Sign in as Staff. Confirm that **Products** has a category filter and no editing controls. In **Inventory**, check the balance for Mechanical Keyboard and confirm that only **Stock in** and **History** are available. Open **Sales** and confirm that **My sales** is empty.
4. Record a sale of one Mechanical Keyboard. The seeded selling price is THB 1,490. Verify that the stock balance falls by one, the new sale appears in **My sales**, and the dashboard shows only this sale. Check the daily data table and sale details for the absence of cost and profit fields.
5. Open the historical sale URL as Staff and expect **Sale not found**. Direct visits to `/users`, `/categories` and `/forecasting` should redirect to Dashboard. Use **Change password** to update the current account and verify the new credentials by signing in again.
6. Sign in as Admin and disable the test Staff account. A new login fails and an existing session returns to login on its next protected request. Re-enable the account to review its transaction history.

## Portfolio screenshots

The screenshots show a single run with synthetic data and an Admin account. The demo starts with 25 products, five categories and 180 completed days of sales. The dates and forecast values depend on when the database is initialized.

| Screen | What to look for |
| --- | --- |
| [Dashboard](screenshots/dashboard.jpg) | Revenue, cost, gross profit and the top five products. The inventory summary flags ten products at or below their thresholds, including five with zero stock. |
| [Products](screenshots/products.jpg) and [Categories](screenshots/categories.jpg) | The Peripherals filter narrows the catalog to five products. |
| [Inventory](screenshots/inventory.jpg) | The low-stock filter lists the 1080p Webcam with three units on hand before the sale. |
| [New sale](screenshots/sales.jpg) and [Sale details](screenshots/sale-detail.jpg) | One webcam and one mechanical keyboard total THB 2,480. The saved transaction shows THB 1,730 in costs and THB 750 in gross profit. |
| [Movement history](screenshots/movements.jpg) | The sale reduces the webcam balance from three units to two. The ledger records both balances and the sale ID. |
| [Forecast and reorder recommendation](screenshots/forecasting.jpg) | The seven-day forecast puts the reorder point at six units. With two on hand and a target of nine, the app suggests ordering seven. |
| [User management](screenshots/user-management.jpg) | An Admin can manage account status and roles for Admin, Manager and Staff. |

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

GitHub Actions starts the isolated full-stack demo Compose project, runs the verifier, verifies that the seed rejects a different database and a second run, tests the browser-facing API, and removes the disposable project. The HTTP check covers login, catalog search, manual stock movements, concurrent sale retries, historical sale labels, dashboard totals, demand history, forecasts, and reorder recommendations. The demo check also creates temporary Manager and Staff accounts, checks sales ownership and financial fields, and tests role changes and disabled accounts. The regular seed and backend integration fixtures remain unchanged.
