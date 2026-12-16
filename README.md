# StockWise

StockWise is a portfolio project for a single-warehouse inventory management system with seven-day demand forecasting. It is designed for one admin workflow covering products, categories, stock movements, sales, and reorder recommendations.

The current setup includes a React and TypeScript starter powered by Vite and an Express API with PostgreSQL connectivity, health, and readiness checks.

## Getting started

Use Node.js 24 and npm. The local setup was verified with Node.js `24.14.0` and npm `11.9.0`.

From the repository root, install dependencies for both applications.

```sh
npm --prefix client ci
npm --prefix server ci
```

Start the frontend in one terminal from the repository root.

```sh
npm --prefix client run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open the [frontend](http://127.0.0.1:5173/).

Start the API in another terminal from the repository root.

```sh
npm --prefix server run dev
```

The API listens at `http://127.0.0.1:4000`. If PowerShell blocks the `npm.ps1` script, use `npm.cmd` in place of `npm`.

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

## Frontend checks

```sh
npm --prefix client run lint
npm --prefix client run build
```

## Local database

Docker Compose defaults to PostgreSQL at `127.0.0.1:15432` and Adminer at `127.0.0.1:8080`. Both host ports can be configured in `.env`. The database guide covers configuration, startup, and verification. [Database setup](docs/database.md#local-database-with-docker-compose)

## Project structure

| Directory | Purpose |
| --- | --- |
| [`client/`](client/) | React, TypeScript, and Vite frontend |
| [`server/`](server/) | Node.js and Express API |
| [`ml-service/`](ml-service/) | Planned Python and FastAPI forecasting service |
| [`database/`](database/) | PostgreSQL schema and seed data |
| [`docs/`](docs/) | Project documentation |

## Roadmap

- **Database and authentication** — Set up PostgreSQL with Docker Compose and implement admin sign-in with bcrypt and JWT.
- **Inventory and sales** — Add product and category management, stock in and out, movement history, and sales. Use PostgreSQL transactions and rollbacks to keep sales and stock updates consistent and prevent concurrent sales from driving stock below zero.
- **Dashboard** — Build sales and inventory views with React, Tailwind CSS, and Recharts.
- **Forecasting** — Use daily sales history to compare Moving Average, Seasonal Naive, and Random Forest models with MAE and RMSE. Evaluate on later dates to avoid data leakage, and use the seven-day forecast to calculate reorder points and suggested quantities.

## License

[MIT](LICENSE)
