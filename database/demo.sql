BEGIN;

-- The demo seed is intentionally restricted to a fresh, dedicated database.
DO $$
BEGIN
    IF current_database() <> 'stockwise_demo' THEN
        RAISE EXCEPTION 'Demo seed requires the dedicated stockwise_demo database';
    END IF;
END
$$;

SET LOCAL TIME ZONE 'Asia/Bangkok';
SET LOCAL search_path TO public, pg_temp;

LOCK TABLE users, categories, products, inventory, sales, sale_items, stock_movements, forecasts
    IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM users) OR EXISTS (SELECT 1 FROM categories)
        OR EXISTS (SELECT 1 FROM products) OR EXISTS (SELECT 1 FROM inventory)
        OR EXISTS (SELECT 1 FROM sales) OR EXISTS (SELECT 1 FROM sale_items)
        OR EXISTS (SELECT 1 FROM stock_movements) OR EXISTS (SELECT 1 FROM forecasts) THEN
        RAISE EXCEPTION 'Demo seed requires an empty schema; existing data was preserved';
    END IF;
END
$$;

CREATE TEMP TABLE demo_catalog (
    ordinal integer PRIMARY KEY,
    category_name text NOT NULL,
    sku text NOT NULL UNIQUE,
    name text NOT NULL,
    unit_price numeric(12, 2) NOT NULL,
    unit_cost numeric(12, 2) NOT NULL,
    low_stock_threshold integer NOT NULL,
    lead_time_days integer NOT NULL,
    demand_pattern text NOT NULL,
    base_units integer NOT NULL,
    target_stock integer NOT NULL
) ON COMMIT DROP;

INSERT INTO demo_catalog VALUES
    (1, 'Peripherals', 'DEMO-KB-MECH', 'Mechanical Keyboard', 1490, 1050, 10, 3, 'steady', 5, 36),
    (2, 'Peripherals', 'DEMO-MS-WLS', 'Wireless Mouse', 690, 410, 8, 3, 'weekend', 5, 28),
    (3, 'Peripherals', 'DEMO-MON-24', '24-inch IPS Monitor', 3890, 2950, 5, 7, 'growing', 2, 18),
    (4, 'Peripherals', 'DEMO-WEB-1080', '1080p Webcam', 990, 680, 6, 5, 'intermittent', 3, 3),
    (5, 'Peripherals', 'DEMO-HS-USB', 'USB Headset', 1190, 780, 6, 4, 'slow', 2, 0),
    (6, 'Storage', 'DEMO-SSD-1TB', '1 TB NVMe SSD', 2390, 1790, 8, 5, 'growing', 3, 30),
    (7, 'Storage', 'DEMO-SSD-500', '500 GB SATA SSD', 1190, 820, 6, 5, 'steady', 4, 25),
    (8, 'Storage', 'DEMO-HDD-2TB', '2 TB Desktop HDD', 1890, 1390, 5, 7, 'intermittent', 3, 15),
    (9, 'Storage', 'DEMO-USB-64', '64 GB USB Flash Drive', 290, 160, 10, 3, 'weekend', 7, 4),
    (10, 'Storage', 'DEMO-SD-128', '128 GB microSD Card', 490, 290, 8, 4, 'slow', 3, 0),
    (11, 'Memory', 'DEMO-RAM-DDR4-8', '8 GB DDR4 Memory', 790, 530, 5, 5, 'steady', 3, 23),
    (12, 'Memory', 'DEMO-RAM-DDR5-16', '16 GB DDR5 Memory', 1690, 1250, 8, 7, 'growing', 4, 32),
    (13, 'Memory', 'DEMO-RAM-DDR5-32', '32 GB DDR5 Memory', 2990, 2190, 5, 7, 'weekend', 2, 17),
    (14, 'Memory', 'DEMO-RAM-LAP-8', '8 GB Laptop Memory', 890, 610, 5, 5, 'intermittent', 2, 2),
    (15, 'Memory', 'DEMO-RAM-LAP-16', '16 GB Laptop Memory', 1590, 1100, 5, 5, 'slow', 1, 0),
    (16, 'Networking', 'DEMO-RT-WIFI6', 'Wi-Fi 6 Router', 2190, 1590, 5, 7, 'weekend', 3, 20),
    (17, 'Networking', 'DEMO-SW-8P', '8-port Gigabit Switch', 1090, 760, 5, 5, 'steady', 3, 21),
    (18, 'Networking', 'DEMO-USB-WIFI', 'Dual-band USB Wi-Fi Adapter', 650, 420, 8, 4, 'growing', 3, 26),
    (19, 'Networking', 'DEMO-CAT6-5M', '5 m Cat6 Ethernet Cable', 190, 90, 12, 3, 'intermittent', 5, 5),
    (20, 'Networking', 'DEMO-REPEATER', 'Wi-Fi Range Extender', 890, 590, 5, 5, 'slow', 2, 0),
    (21, 'Accessories', 'DEMO-HUB-USB', '4-port USB-C Hub', 890, 580, 8, 4, 'growing', 3, 29),
    (22, 'Accessories', 'DEMO-CABLE-HDMI', '2 m HDMI Cable', 250, 130, 12, 3, 'weekend', 6, 40),
    (23, 'Accessories', 'DEMO-CHG-65W', '65 W USB-C Charger', 1290, 870, 7, 5, 'steady', 4, 31),
    (24, 'Accessories', 'DEMO-MAT-DESK', 'Extended Desk Mat', 490, 260, 6, 3, 'intermittent', 4, 3),
    (25, 'Accessories', 'DEMO-STAND-LAP', 'Aluminum Laptop Stand', 790, 460, 5, 4, 'slow', 2, 0);

INSERT INTO categories (name, created_at)
SELECT DISTINCT category_name, (CURRENT_DATE - 180)::timestamp
FROM demo_catalog
ORDER BY category_name;

INSERT INTO products (category_id, sku, name, description, unit_price, unit_cost,
                      low_stock_threshold, lead_time_days, created_at, updated_at)
SELECT c.id, d.sku, d.name, 'Synthetic portfolio demo product', d.unit_price, d.unit_cost,
       d.low_stock_threshold, d.lead_time_days, (CURRENT_DATE - 180)::timestamp,
       (CURRENT_DATE - 180)::timestamp
FROM demo_catalog d
JOIN categories c ON c.name = d.category_name
ORDER BY d.ordinal;

INSERT INTO inventory (product_id, quantity_on_hand, updated_at)
SELECT id, 0, created_at
FROM products;

-- Generate deterministic per-product demand over the latest 180 completed Bangkok dates.
-- A stable hash supplies daily variation without random state or external data.
CREATE TEMP TABLE demo_demand ON COMMIT DROP AS
WITH calendar AS (
    SELECT day_offset, CURRENT_DATE - 180 + day_offset AS business_date
    FROM generate_series(0, 179) AS days(day_offset)
)
SELECT p.id AS product_id, d.ordinal, calendar.day_offset, calendar.business_date,
       (d.ordinal + calendar.day_offset) % 3 AS sale_slot,
       CASE d.demand_pattern
           WHEN 'steady' THEN GREATEST(1, d.base_units + noise.variation - 1)
           WHEN 'weekend' THEN GREATEST(1, d.base_units + noise.variation - 1
               + CASE WHEN EXTRACT(ISODOW FROM calendar.business_date) IN (6, 7) THEN d.base_units ELSE 0 END)
           WHEN 'growing' THEN GREATEST(1, d.base_units + calendar.day_offset / 30
               + noise.variation - 1)
           WHEN 'intermittent' THEN CASE WHEN (calendar.day_offset + d.ordinal) % 4 = 0
               THEN d.base_units + noise.variation ELSE 0 END
           WHEN 'slow' THEN CASE WHEN (calendar.day_offset + d.ordinal) % 5 = 0
               THEN d.base_units + CASE WHEN noise.variation = 2 THEN 1 ELSE 0 END ELSE 0 END
       END AS quantity
FROM demo_catalog d
JOIN products p ON p.sku = d.sku
CROSS JOIN calendar
CROSS JOIN LATERAL (
    SELECT (('x' || SUBSTR(MD5(d.ordinal::text || ':' || calendar.day_offset::text), 1, 8))::bit(32)::bigint % 3)::integer AS variation
) noise;

-- Group products into up to three multi-item sales per day.
CREATE TEMP TABLE demo_sale_lines ON COMMIT DROP AS
SELECT product_id, quantity, business_date, sale_slot, ordinal,
       'DEMO-' || TO_CHAR(business_date, 'YYYYMMDD') || '-' || (sale_slot + 1)::text AS sale_number
FROM demo_demand
WHERE quantity > 0;

INSERT INTO sales (sale_number, sold_at)
SELECT DISTINCT sale_number, (business_date + MAKE_INTERVAL(hours => 10 + sale_slot * 3))::timestamptz AS sold_at
FROM demo_sale_lines
ORDER BY sold_at, sale_number;

INSERT INTO sale_items (sale_id, product_id, product_name, product_sku, quantity, unit_price, unit_cost)
SELECT s.id, l.product_id, p.name, p.sku, l.quantity,
       CASE WHEN l.ordinal % 5 = 1 AND EXTRACT(ISODOW FROM l.business_date) IN (6, 7)
            THEN ROUND(p.unit_price * 0.95, 2) ELSE p.unit_price END,
       p.unit_cost
FROM demo_sale_lines l
JOIN sales s ON s.sale_number = l.sale_number
JOIN products p ON p.id = l.product_id;

-- Restock at the beginning of each seven-day block. The opening delivery also
-- includes the chosen reserve, which remains after the planned weekly sales.
WITH weekly_demand AS (
    SELECT product_id, (day_offset / 7) * 7 AS restock_offset, SUM(quantity)::integer AS units
    FROM demo_demand
    GROUP BY product_id, (day_offset / 7) * 7
), receipts AS (
    SELECT w.product_id, w.restock_offset,
           w.units + CASE WHEN w.restock_offset = 0 THEN d.target_stock ELSE 0 END AS quantity
    FROM weekly_demand w
    JOIN products p ON p.id = w.product_id
    JOIN demo_catalog d ON d.sku = p.sku
), events AS (
    SELECT r.product_id, NULL::integer AS sale_id, 'IN'::text AS movement_type, r.quantity,
           r.quantity AS delta,
           ((CURRENT_DATE - 180 + r.restock_offset) + INTERVAL '8 hours')::timestamptz AS occurred_at,
           CASE WHEN r.restock_offset = 0 THEN 'Demo opening stock' ELSE 'Demo weekly replenishment' END AS note
    FROM receipts r
    WHERE r.quantity > 0
    UNION ALL
    SELECT i.product_id, i.sale_id, 'SALE', i.quantity, -i.quantity, s.sold_at, NULL::text
    FROM sale_items i
    JOIN sales s ON s.id = i.sale_id
), ledger AS (
    SELECT *, SUM(delta) OVER (
        PARTITION BY product_id ORDER BY occurred_at, sale_id NULLS FIRST
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    )::integer AS balance_after
    FROM events
)
INSERT INTO stock_movements
    (product_id, sale_id, movement_type, quantity, balance_before, balance_after, occurred_at, note)
SELECT product_id, sale_id, movement_type, quantity, balance_after - delta, balance_after, occurred_at, note
FROM ledger
ORDER BY product_id, occurred_at, sale_id NULLS FIRST;

WITH latest AS (
    SELECT DISTINCT ON (product_id) product_id, balance_after, occurred_at
    FROM stock_movements
    ORDER BY product_id, occurred_at DESC, id DESC
)
UPDATE inventory i
SET quantity_on_hand = latest.balance_after, updated_at = latest.occurred_at
FROM latest
WHERE i.product_id = latest.product_id;

COMMIT;
