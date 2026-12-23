# Full-stack Docker Compose

StockWise has two independent Compose projects. Both use a Vite production build served by unprivileged NGINX, a non-root Node.js Express API, PostgreSQL, FastAPI, and Adminer. The existing regular and demo database volumes are preserved.

The browser requests /api on the same frontend origin. NGINX resolves the backend by its Compose service name, forwards the request path and query, and serves the React entry page for client-side navigation. The backend connects to PostgreSQL on port 5432 and to the ML service at http://ml-service:8000 inside the project network. Host ports are for local browser access and diagnostics. NGINX and backend containers have health checks, and the backend waits for PostgreSQL to become healthy.

## Local ports

All published ports bind to 127.0.0.1. These are the defaults when no host override is configured.

| Service | Regular project | Demo project |
| --- | ---: | ---: |
| Frontend (NGINX) | 5173 | 5473 |
| Backend (Express) | 4000 | 4400 |
| PostgreSQL | 15432 | 35432 |
| ML service (FastAPI) | 8000 | 8800 |
| Adminer | 8080 | 18082 |

The regular project's ports can be configured in the root .env using FRONTEND_PORT, API_PORT, POSTGRES_HOST_PORT, ML_SERVICE_HOST_PORT, and ADMINER_HOST_PORT. The demo project uses DEMO_FRONTEND_PORT, DEMO_API_PORT, DEMO_POSTGRES_PORT, DEMO_ML_SERVICE_PORT, and DEMO_ADMINER_PORT in .env.demo. Update CORS_ORIGINS if cross-origin API requests need to be permitted from a different frontend port. Browser requests through the NGINX proxy stay same-origin.

## Regular full stack

From the repository root, create .env from .env.example if it does not already exist. Configure POSTGRES_PASSWORD and a JWT_SECRET of at least 32 UTF-8 bytes. Keep the current database password if an existing volume is in use. Never commit the environment file.

Stop native frontend, backend, or ML processes that are using the same host ports before launching the containers.

```powershell
docker compose up -d --build --wait
docker compose ps
docker compose exec backend npm run create-admin -- admin@example.com
```

Create the Admin only for a fresh database. The command prompts for a password. If an account already exists, sign in with it.

Open http://127.0.0.1:5173 (or your configured frontend port). The health and readiness endpoints are also available through the frontend proxy.

```powershell
Invoke-RestMethod http://127.0.0.1:5173/api/health
Invoke-RestMethod http://127.0.0.1:5173/api/ready
```

To access Adminer, open the configured Adminer host port and use server postgres, plus the database name, user and password from .env.

The backend container requires a valid JWT secret and database password at startup. Database-only development remains available with:

```powershell
docker compose up -d --wait postgres adminer
```

Stop the regular project without deleting its volumes:

```powershell
docker compose stop
```

## Isolated portfolio demo

Follow the [demo dataset guide](demo.md) to generate or reuse .env.demo. Start the complete demo stack using its own Compose project:

```powershell
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml up -d --build --wait
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml ps
docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml exec backend npm run create-admin -- admin@example.test
```

Open http://127.0.0.1:5473. For the separate Adminer instance at http://127.0.0.1:18082, use server demo-postgres, database stockwise_demo, user stockwise_demo, and the demo password. The existing demo volume is reused, including any account already created.

The full-stack smoke checks write a test sale and, for the demo, generate a forecast only inside the disposable CI projects. They verify rendered assets, SPA deep links, API proxy routing, login, protected endpoints, stock movement integrity, and forecasting. CI also verifies the isolated demo seed before making any test sales.

For local development, the NGINX proxy clears client-provided forwarding headers. The API's in-memory login limiter sees the proxy as the direct peer, consistent with the single-admin local deployment. See the [security guide](security.md) for deployment boundaries.

References: [Docker Compose extends](https://docs.docker.com/compose/how-tos/multiple-compose-files/extends/), [NGINX unprivileged image](https://github.com/nginx/docker-nginx-unprivileged).
