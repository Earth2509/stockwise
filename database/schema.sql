BEGIN;

CREATE TABLE users (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL UNIQUE,
    password_hash text NOT NULL CHECK (btrim(password_hash) <> ''),
    name text CONSTRAINT users_name_valid CHECK (
        char_length(name) BETWEEN 1 AND 120 AND name = btrim(name) AND name ~ '[^[:space:]]'
    ),
    role text NOT NULL DEFAULT 'staff' CONSTRAINT users_role_valid CHECK (role IN ('admin', 'manager', 'staff')),
    is_active boolean NOT NULL DEFAULT TRUE,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT users_email_normalized CHECK (email = lower(btrim(email)) AND email <> '')
);

CREATE TABLE categories (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL UNIQUE CHECK (name = btrim(name) AND name <> ''),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE products (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id integer NOT NULL REFERENCES categories (id),
    sku text NOT NULL UNIQUE,
    name text NOT NULL CHECK (btrim(name) <> ''),
    description text,
    unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0 AND unit_price <> 'NaN'::numeric),
    unit_cost numeric(12, 2) NOT NULL CHECK (unit_cost >= 0 AND unit_cost <> 'NaN'::numeric),
    low_stock_threshold integer NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
    lead_time_days integer NOT NULL CHECK (lead_time_days >= 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at timestamptz,
    CONSTRAINT products_sku_normalized CHECK (sku = upper(btrim(sku)) AND sku <> '')
);

CREATE TABLE inventory (
    product_id integer PRIMARY KEY REFERENCES products (id),
    quantity_on_hand integer NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sales (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sale_number text NOT NULL UNIQUE CHECK (btrim(sale_number) <> ''),
    sold_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_by integer REFERENCES users (id),
    idempotency_key text CONSTRAINT sales_idempotency_key_valid CHECK (
        idempotency_key IS NULL OR (created_by IS NOT NULL AND idempotency_key ~ '^[A-Za-z0-9_-]{1,128}$')
    )
);

CREATE UNIQUE INDEX sales_admin_idempotency_key_idx ON sales (created_by, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE TABLE sale_items (
    sale_id integer NOT NULL REFERENCES sales (id),
    product_id integer NOT NULL REFERENCES products (id),
    product_name text NOT NULL,
    product_sku text NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0 AND unit_price <> 'NaN'::numeric),
    unit_cost numeric(12, 2) NOT NULL CHECK (unit_cost >= 0 AND unit_cost <> 'NaN'::numeric),
    PRIMARY KEY (sale_id, product_id)
);

CREATE TABLE stock_movements (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id integer NOT NULL REFERENCES inventory (product_id),
    sale_id integer,
    movement_type text NOT NULL CHECK (movement_type IN ('IN', 'OUT', 'SALE')),
    quantity integer NOT NULL CHECK (quantity > 0),
    balance_before integer NOT NULL CHECK (balance_before >= 0),
    balance_after integer NOT NULL CHECK (balance_after >= 0),
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    created_by integer REFERENCES users (id),
    note text,
    CONSTRAINT stock_movements_sale_item_fk
        FOREIGN KEY (sale_id, product_id) REFERENCES sale_items (sale_id, product_id),
    CONSTRAINT stock_movements_one_per_sale_item UNIQUE (sale_id, product_id),
    CONSTRAINT stock_movements_sale_link CHECK ((sale_id IS NOT NULL) = (movement_type = 'SALE')),
    CONSTRAINT stock_movements_balance_change CHECK (
        balance_after::bigint - balance_before =
            CASE WHEN movement_type = 'IN' THEN quantity ELSE -quantity::bigint END
    )
);

CREATE TABLE forecasts (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id integer NOT NULL REFERENCES products (id),
    run_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    forecast_date date NOT NULL,
    predicted_quantity numeric(12, 3) NOT NULL
        CHECK (predicted_quantity >= 0 AND predicted_quantity <> 'NaN'::numeric),
    model_name text NOT NULL CHECK (model_name IN ('moving_average', 'seasonal_naive', 'random_forest')),
    mae numeric(12, 3) CHECK (mae >= 0 AND mae <> 'NaN'::numeric),
    rmse numeric(12, 3) CHECK (rmse >= 0 AND rmse <> 'NaN'::numeric),
    CONSTRAINT forecasts_run_date_unique UNIQUE (product_id, run_at, forecast_date),
    CONSTRAINT forecasts_seven_day_horizon CHECK (
        forecast_date - (run_at AT TIME ZONE 'Asia/Bangkok')::date BETWEEN 1 AND 7
    )
);

CREATE INDEX products_category_idx ON products (category_id);
CREATE INDEX sales_sold_at_idx ON sales (sold_at DESC, id DESC);
CREATE INDEX sale_items_product_idx ON sale_items (product_id, sale_id);
CREATE INDEX stock_movements_product_history_idx
    ON stock_movements (product_id, occurred_at DESC, id DESC);

COMMIT;
