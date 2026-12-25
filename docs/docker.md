# StockWise Docker setup

StockWise runs as five Compose services on a local machine. The standard project, `stockwise`, starts with a small seed dataset. The isolated `stockwise-demo` project has its own database and volume for trying the forecast workflow with synthetic sales. [Demo dataset and setup](demo.md)

## 1. Clone and check Docker

Install Git and Docker Compose. Start Docker Desktop on Windows or macOS, or start Docker Engine with the Compose plugin on Linux. Continue when `docker version` shows both client and server information. [Install Docker Compose](https://docs.docker.com/compose/install/)

```sh
git clone https://github.com/Earth2509/stockwise.git
cd stockwise
docker version
docker compose version
```

Run the remaining commands from the repository root. Docker builds the frontend, backend, and forecast service from this checkout.

## 2. Configure .env

Create `.env` from `.env.example` for a new checkout. Keep the existing file when restarting or upgrading an existing database.

```sh
# Bash
if [ ! -f .env ]; then cp .env.example .env; fi
```

```powershell
# PowerShell
if (-not (Test-Path '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
```

Generate two values in your terminal. This command uses the same Node.js image as the app builds.

```sh
docker run --rm node:24-bookworm-slim node -e "for (let i = 0; i < 2; i++) console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Edit `.env` and paste the first line after `POSTGRES_PASSWORD=` and the second after `JWT_SECRET=`. PostgreSQL uses the password when it initializes its volume. The Admin password is separate and will be set in step 3. Keep `.env` local and use a different pair of values for the demo.

If you already have a StockWise volume from an earlier version, follow the migration steps before starting the updated backend. [Upgrade an existing database](database.md#upgrade-existing-databases)

## 3. Start the stack and create an Admin

```sh
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
docker compose exec backend npm run create-admin -- admin@example.com
```

The first startup builds images and initializes PostgreSQL with the schema and seed data. Once the stack is ready, choose an Admin password with at least 15 characters and at most 72 UTF-8 bytes and enter it twice at the prompts. Run the Admin creation command once per account. On later starts, run `docker compose up -d --wait` and sign in with your existing account.

Open the app and sign in with the Admin email and password. Use your configured `FRONTEND_PORT` if you changed it. [Open StockWise](http://127.0.0.1:5173/)

## 4. Verify the setup

```sh
curl -fsS http://127.0.0.1:5173/api/health
curl -fsS http://127.0.0.1:5173/api/ready
```

Use `curl.exe` in Windows PowerShell. Expect `{"status":"ok"}` from the health endpoint and `{"status":"ready","database":"connected"}` from readiness. Open Products to find the five seed products in a fresh standard database. The isolated demo includes a longer sales history for trying Forecasting and Reorder Recommendations. [Demo walkthrough](demo.md#demo-walkthrough)

To inspect the database in Adminer, select **PostgreSQL**, enter `postgres` as the server, and use `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` from `.env`. Adminer runs inside the Compose network and uses the PostgreSQL service name. [Open Adminer](http://127.0.0.1:8080/)

## Local ports

Published ports bind to `127.0.0.1`.

| Service | Standard port and setting in `.env` | Demo port and setting in `.env.demo` |
| --- | --- | --- |
| Frontend (NGINX) | `5173` · `FRONTEND_PORT` | `5473` · `DEMO_FRONTEND_PORT` |
| Backend (Express) | `4000` · `API_PORT` | `4400` · `DEMO_API_PORT` |
| PostgreSQL | `15432` · `POSTGRES_HOST_PORT` | `35432` · `DEMO_POSTGRES_PORT` |
| FastAPI | `8000` · `ML_SERVICE_HOST_PORT` | `8800` · `DEMO_ML_SERVICE_PORT` |
| Adminer | `8080` · `ADMINER_HOST_PORT` | `18082` · `DEMO_ADMINER_PORT` |

The browser requests `/api` through NGINX on the frontend origin. Inside the Compose network, Express connects to PostgreSQL on `5432` and to FastAPI at `http://ml-service:8000`. Changing a published port only changes how host programs connect. If a browser calls the API on a different origin, use `CORS_ORIGINS` to allow that origin.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Docker reports it cannot connect to the daemon | Start Docker and confirm that `docker version` shows a server. |
| Python installation fails with `WinError 206` | Use a shorter checkout path such as `C:\dev\stockwise`, or create the virtual environment in a short path outside the repository. Run the install command with that environment's Python executable. |
| Compose reports that no configuration file was provided | Change to the checkout directory that contains `docker-compose.yml`. |
| Startup reports a port bind error | Stop the process using that host port or set a free port in `.env`. Run `docker compose up -d --wait` again and use the new URL. |
| Adminer cannot resolve the database host | Check `docker compose ps` and use `postgres` in the standard project or `demo-postgres` in the demo. |
| The backend is unhealthy or readiness returns HTTP 503 | Check `docker compose logs --tail=100 postgres backend` and verify that your environment matches the existing database credentials. |
| Forecast generation fails | Check `docker compose logs --tail=100 ml-service backend`. Try a seeded product in the isolated demo to supply a longer demand history. |
| The Admin email already exists | Use the account's existing password or create an Admin with an unused email address. |

Stop the stack with `docker compose stop`. Its data volume is available when you start it again.

## Native app development

Use Node.js 24 and npm for Vite and Express and Python 3.12 for FastAPI. Follow [environment setup](#2-configure-env) first. If you already launched the full standard stack, stop its frontend, backend, and ML containers to free their ports. Start PostgreSQL and Adminer and install the app dependencies.

```sh
docker compose up -d --wait postgres adminer
npm --prefix client ci
npm --prefix server ci
npm --prefix server run create-admin -- admin@example.com
```

Create the Admin only if you need a new account. In Windows PowerShell, use `npm.cmd` if the npm wrapper is blocked.

Create the ML virtual environment and launch FastAPI in one terminal. Choose the commands for your shell. On Windows, if `py -3.12` reports no installed Python, use the full path to your Python 3.12 executable. For example, run `& "C:\Python312\python.exe" -m venv ml-service/.venv` if Python is installed there.

```sh
# Bash
python3.12 -m venv ml-service/.venv
ml-service/.venv/bin/python -m pip install -r ml-service/requirements.txt
ml-service/.venv/bin/python -m uvicorn stockwise_ml.api:app --app-dir ml-service --host 127.0.0.1 --port 8000
```

```powershell
py -3.12 -m venv ml-service/.venv
./ml-service/.venv/Scripts/python.exe -m pip install -r ml-service/requirements.txt
./ml-service/.venv/Scripts/python.exe -m uvicorn stockwise_ml.api:app --app-dir ml-service --host 127.0.0.1 --port 8000
```

Start Express and Vite in separate terminals from the repository root.

```sh
npm --prefix server run dev
```

```sh
npm --prefix client run dev
```

Vite listens on port `5173` and forwards `/api` to Express on `4000`. If you change the native API port, set `STOCKWISE_API_TARGET` to its URL in the terminal before starting Vite. Express and FastAPI read PostgreSQL settings from the root `.env`. If you change the native FastAPI port, set `ML_SERVICE_URL` in `.env` to match. [Open StockWise](http://127.0.0.1:5173/)

## Isolated portfolio demo

Use the separate demo project to try the forecast workflow on a seeded sales history. The demo guide covers credentials, startup, and data verification. [Start the isolated demo](demo.md#run-the-full-stack-demo-in-docker)

The local Compose setup uses loopback ports and the in-memory login rate limiter. [Security and deployment notes](security.md)
