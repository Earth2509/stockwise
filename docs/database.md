# StockWise database design

## Requirements

- Store one warehouse and one current stock balance per product. Track stock in, manual stock out, and sale deductions with the quantity and balance before and after each movement.
- Give each user a unique email, a password hash, a fixed role and an account status. Normalize emails to lowercase and SKUs to uppercase before writing them.
- Organize products by category and preserve sales and inventory history when a product is deactivated. Set `products.deleted_at` to deactivate a product and keep its SKU reserved.
- Store quantities as whole units and prices and costs as exact decimals in THB. Store event timestamps with `timestamptz` and group business dates in `Asia/Bangkok`.
- Record every completed sale and its item quantities, prices, and costs. Calculate sale totals from the recorded item prices and quantities, and gross profit from the recorded prices and costs.
- Store up to seven predictions per product and forecast run. Use the product's lead time and current balance for reorder recommendations. Use the configured low-stock threshold to flag products independently of forecasting.

## Entity relationship diagram

```mermaid
erDiagram
    categories ||..o{ products : groups
    products ||--o| inventory : balances
    products ||--o{ sale_items : appears_in
    sales ||--o{ sale_items : contains
    users |o..o{ sales : records
    users |o..o{ stock_movements : records
    inventory ||..o{ stock_movements : tracks
    sale_items |o..o| stock_movements : deducts
    products ||..o{ forecasts : has

    users {
        integer id PK
        text email UK
        text password_hash
        text name
        text role
        boolean is_active
        timestamptz created_at
    }
    categories {
        integer id PK
        text name UK
    }
    products {
        integer id PK
        integer category_id FK
        text sku UK
        numeric unit_price
        numeric unit_cost
        integer low_stock_threshold
        integer lead_time_days
        timestamptz deleted_at
    }
    inventory {
        integer product_id PK,FK
        integer quantity_on_hand
    }
    sales {
        integer id PK
        text sale_number UK
        integer created_by FK
        timestamptz sold_at
        text idempotency_key
    }
    sale_items {
        integer sale_id PK,FK
        integer product_id PK,FK
        text product_name
        text product_sku
        integer quantity
        numeric unit_price
        numeric unit_cost
    }
    stock_movements {
        integer id PK
        integer product_id FK
        integer sale_id FK
        integer created_by FK
        text movement_type
        integer quantity
        integer balance_before
        integer balance_after
        timestamptz occurred_at
    }
    forecasts {
        integer id PK
        integer product_id FK
        timestamptz run_at
        date forecast_date
        numeric predicted_quantity
        text model_name
        numeric mae
        numeric rmse
    }
```

## Tables and constraints

| Table | Responsibility and constraints |
| --- | --- |
| `users` | Account identity, normalized unique email, password hash, optional display name, role, active status, and creation time. |
| `categories` | Unique category name and creation time. Each product references one category. |
| `products` | Unique normalized SKU, name, description, current unit price and cost, low-stock threshold, lead time in days, and timestamps for creation, updates, and soft deletion. |
| `inventory` | The product ID is both the primary key and a product reference, which limits the table to one balance per product. A check enforces a nonnegative balance. The product creation workflow inserts its inventory row in the same transaction. |
| `sales` | Unique sale number, sale time, and actor. An optional idempotency key is unique per user. The sales workflow commits a header with at least one item. |
| `sale_items` | A composite key of sale ID and product ID gives each product one line per sale. Each line stores the product name, SKU, price, and cost captured at sale time alongside the positive quantity. |
| `stock_movements` | Records the actor, event time, and optional note with each balance change. A movement linked to a sale must match an existing item for the same product. A unique key permits at most one movement per sale item. Row constraints check the movement type, direction, and quantity. |
| `forecasts` | Stores a model, predicted quantity, and optional MAE and RMSE for each product, run timestamp, and target date. Each run has at most one row per target date, and the dates fall within days 1–7 in the business time zone. Publish all seven target dates with the same run timestamp in one transaction. |

`sales.created_by` and `stock_movements.created_by` are nullable for imported and demo history. The live API supplies the authenticated user ID. See the [role and permission design](role-based-access-control.md).

The category index supports product filtering. The sales time index supports dashboard date ranges and sales history. The item product index supports per-product demand queries, and the movement index supports chronological history for a selected product. The forecast uniqueness index also supports per-product run history. [PostgreSQL constraints](https://www.postgresql.org/docs/18/ddl-constraints.html)

## Inventory and sales transactions

The Inventory API locks the active product row before updating its inventory. Its guarded update checks that the new balance stays within the PostgreSQL integer range. The same statement inserts the movement using the balance returned by the update. If the movement insert fails, PostgreSQL rolls back the balance change. Concurrent requests for the same product serialize on its row before they change inventory.

The Sales API uses one checked-out PostgreSQL client for the complete transaction. It applies the steps below and commits only after all sale items and stock movements have been written.

1. Validate a nonempty sale with positive quantities and combine repeated product IDs into one line. Begin a transaction on one database connection.
2. Lock the referenced products in ascending product ID order, verify they are active, and capture their name, SKU, unit price, and unit cost. Insert the sale header and use the guarded update below for each deduction in ascending product ID order.
3. Accept a deduction only when the update returns one row. Insert the corresponding sale item and stock movement with the returned balances. Keep the inventory lock through the commit.
4. Roll back the full transaction when any product has insufficient stock or any write fails. Use the same guarded deduction and movement recording for manual stock out. Record stock in and its movement together.

```sql
UPDATE inventory
SET quantity_on_hand = quantity_on_hand - $2,
    updated_at = clock_timestamp()
WHERE product_id = $1
  AND $2::integer > 0
  AND quantity_on_hand >= $2
RETURNING quantity_on_hand + $2 AS balance_before,
          quantity_on_hand AS balance_after;
```

`$1` is the product ID and `$2` is the quantity to deduct. In PostgreSQL's Read Committed isolation level, a concurrent updater waits on the same row and rechecks the quantity predicate after the first transaction commits. When five units are available and two sales each request four, one update succeeds and the other returns zero rows. [PostgreSQL transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html#XACT-READ-COMMITTED)

For a keyed sale, the API takes a PostgreSQL transaction-level advisory lock scoped to the user and key before reading sales or locking inventory. The sale header stores the full key, and the saved product IDs and quantities identify the original request. A matching retry returns the original details. The unique index on the full key and user also enforces the invariant at the database level. Rollback releases the lock and discards the header, leaving the key available for another attempt.

## Dashboard aggregation

The Dashboard API computes period revenue, cost, gross profit, and units sold from the historical `sale_items` snapshots. The date filter uses a half-open interval from the first Bangkok midnight through the midnight after the end date, preserving the index on `sales.sold_at`. Daily aggregates fill missing dates with zeroes. Current active inventory and historical sales metrics are read in one SQL statement so each dashboard response uses a consistent PostgreSQL snapshot.

## Local database with Docker Compose

From the repository root, copy `.env.example` to `.env` if you need a new local configuration, then set `POSTGRES_PASSWORD` in `.env`. The default database and user are both `stockwise`.

```sh
docker compose up -d --wait postgres adminer
docker compose ps
docker compose exec -T postgres psql -U stockwise -d stockwise -c '\dt'
```

The `psql` example uses the default user and database. Substitute your values from `.env` if you changed them. The expected tables in the `public` schema are `categories`, `forecasts`, `inventory`, `products`, `sale_items`, `sales`, `stock_movements`, and `users`.

The default host ports are `15432` for PostgreSQL and `8080` for Adminer. If those ports are in use, set `POSTGRES_HOST_PORT` and `ADMINER_HOST_PORT` in `.env` to available ports, such as `25432` and `18080`. The named volume `postgres_data` holds its data across container restarts. PostgreSQL runs the mounted schema and seed scripts in order when initializing an empty volume. `docker compose stop` stops the services and keeps their data. The TCP health check waits for the regular PostgreSQL listener after initialization. [PostgreSQL Docker image setup](https://hub.docker.com/_/postgres) · [Docker Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/)

Open Adminer at the configured host port and use the settings below. Its server name is the PostgreSQL service name on the Compose network. After signing in, select `public` to see the tables and open `products` to verify the five demo rows. [Adminer on the default port](http://127.0.0.1:8080/)

| Field | Value |
| --- | --- |
| System | PostgreSQL |
| Server | `postgres` |
| Username | `POSTGRES_USER` from `.env` |
| Password | `POSTGRES_PASSWORD` from `.env` |
| Database | `POSTGRES_DB` from `.env` |

## Upgrade existing databases

Apply [migration 001](../database/migrations/001-sale-item-product-snapshots.sql) for product snapshots, [migration 002](../database/migrations/002-sale-idempotency-key.sql) for sales idempotency and [migration 003](../database/migrations/003-user-roles-and-status.sql) for user roles and account status. Fresh databases get all three changes from `schema.sql`. Back up the target database and stop the application services that use it before migrating. Each migration rolls back if it cannot acquire a required lock within five seconds.

From the repository root in PowerShell, with the regular `postgres` service running, use the configured database and user from `.env`.

```powershell
docker compose stop frontend backend ml-service
if ($LASTEXITCODE -ne 0) { throw 'Could not stop application services.' }
$migrations = @(
    'database/migrations/001-sale-item-product-snapshots.sql',
    'database/migrations/002-sale-idempotency-key.sql',
    'database/migrations/003-user-roles-and-status.sql'
)
foreach ($migration in $migrations) {
    Get-Content -LiteralPath $migration -Raw | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U stockwise -d stockwise
    if ($LASTEXITCODE -ne 0) { throw "Migration failed. Check $migration." }
}
docker compose up -d --build --wait
```

For the isolated demo stack, pipe the same files in order to `docker compose -p stockwise-demo --env-file .env.demo -f docker-compose.demo.yml exec -T demo-postgres psql -X -v ON_ERROR_STOP=1 -U stockwise_demo -d stockwise_demo` before rebuilding and starting that stack. For native PostgreSQL, apply each file with `psql -X -v ON_ERROR_STOP=1 -d stockwise_dev -f <migration>` and the connection settings for your target.

Migration 003 assigns existing accounts the `admin` role and sets `is_active` to `true`. The optional `name` stays null because legacy accounts only recorded email addresses. New rows default to `staff` and active. The `create-admin` command explicitly assigns `admin`. Reapplying the migration preserves later role, status and name changes. The backend requires these columns to enforce the [permission matrix](role-based-access-control.md).

After upgrading, check the account counts with `SELECT role, is_active, count(*) FROM users GROUP BY role, is_active;`. On the first upgrade from the Admin-only schema, all existing users should appear under `admin` and `true`. If the database has no accounts, run `create-admin` once before signing in. The migration preserves user IDs and leaves historical sales and movements linked to their original actors.

Migration 002 leaves existing sales unkeyed and can be reapplied. Migration 001 fills the snapshot columns using each linked product's values at migration time, including archived products. Earlier names or SKUs that were changed before the migration cannot be recovered from the previous schema. Reapplying the migration preserves snapshots already stored. Future sales capture their labels when the sale is recorded.

## Demo data

Apply the schema and demo seed once to an empty development database. The seed adds three categories, five computer accessory products, opening balances, and four sales with eight line items and matching movements. Create the admin account through the authentication setup and generate forecast training data in the forecasting stage.

```sh
psql -X -v ON_ERROR_STOP=1 -d stockwise_dev -f database/schema.sql
psql -X -v ON_ERROR_STOP=1 -d stockwise_dev -f database/seed.sql
```
