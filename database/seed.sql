BEGIN;

INSERT INTO categories (name, created_at)
VALUES
    ('Peripherals', TIMESTAMPTZ '2026-11-01 08:00:00+07'),
    ('Storage', TIMESTAMPTZ '2026-11-01 08:00:00+07'),
    ('Memory', TIMESTAMPTZ '2026-11-01 08:00:00+07');

INSERT INTO products (category_id, sku, name, unit_price, unit_cost,
                      low_stock_threshold, lead_time_days, created_at, updated_at)
SELECT categories.id, demo.sku, demo.name, demo.unit_price, demo.unit_cost,
       demo.low_stock_threshold, demo.lead_time_days,
       TIMESTAMPTZ '2026-11-01 08:00:00+07', TIMESTAMPTZ '2026-11-01 08:00:00+07'
FROM (VALUES
    ('Peripherals', 'KB-MECH-01', 'Mechanical Keyboard', 1490.00, 1050.00, 5, 3),
    ('Peripherals', 'MS-WLS-01', 'Wireless Mouse', 690.00, 410.00, 5, 3),
    ('Storage', 'SSD-NVME-1TB', '1 TB NVMe SSD', 2390.00, 1790.00, 4, 5),
    ('Storage', 'SSD-SATA-500GB', '500 GB SATA SSD', 1190.00, 820.00, 4, 5),
    ('Memory', 'RAM-DDR5-16GB', '16 GB DDR5 Memory', 1690.00, 1250.00, 4, 7)
) AS demo(category_name, sku, name, unit_price, unit_cost, low_stock_threshold, lead_time_days)
JOIN categories ON categories.name = demo.category_name;

WITH opening_inventory AS (
    INSERT INTO inventory (product_id, quantity_on_hand, updated_at)
    SELECT products.id, opening.quantity, TIMESTAMPTZ '2026-11-01 09:00:00+07'
    FROM (VALUES
        ('KB-MECH-01', 12),
        ('MS-WLS-01', 20),
        ('SSD-NVME-1TB', 8),
        ('SSD-SATA-500GB', 6),
        ('RAM-DDR5-16GB', 15)
    ) AS opening(sku, quantity)
    JOIN products ON products.sku = opening.sku
    RETURNING product_id, quantity_on_hand, updated_at
)
INSERT INTO stock_movements (
    product_id, movement_type, quantity, balance_before, balance_after, occurred_at, note
)
SELECT product_id, 'IN', quantity_on_hand, 0, quantity_on_hand, updated_at, 'Demo opening stock'
FROM opening_inventory;

WITH demo_sales AS (
    INSERT INTO sales (sale_number, sold_at)
    VALUES
        ('DEMO-001', TIMESTAMPTZ '2026-11-01 11:15:00+07'),
        ('DEMO-002', TIMESTAMPTZ '2026-11-02 10:30:00+07'),
        ('DEMO-003', TIMESTAMPTZ '2026-11-03 13:45:00+07'),
        ('DEMO-004', TIMESTAMPTZ '2026-11-04 16:00:00+07')
    RETURNING id, sale_number, sold_at
), demo_items AS (
    INSERT INTO sale_items (sale_id, product_id, product_name, product_sku, quantity, unit_price, unit_cost)
    SELECT demo_sales.id, products.id, products.name, products.sku, line.quantity, line.unit_price, line.unit_cost
    FROM (VALUES
        ('DEMO-001', 'KB-MECH-01', 1, 1390.00, 1020.00),
        ('DEMO-001', 'MS-WLS-01', 2, 650.00, 390.00),
        ('DEMO-002', 'SSD-NVME-1TB', 2, 2390.00, 1790.00),
        ('DEMO-002', 'RAM-DDR5-16GB', 1, 1690.00, 1250.00),
        ('DEMO-003', 'MS-WLS-01', 1, 690.00, 410.00),
        ('DEMO-003', 'SSD-SATA-500GB', 3, 1190.00, 820.00),
        ('DEMO-004', 'KB-MECH-01', 2, 1490.00, 1050.00),
        ('DEMO-004', 'SSD-NVME-1TB', 3, 2290.00, 1760.00)
    ) AS line(sale_number, sku, quantity, unit_price, unit_cost)
    JOIN demo_sales ON demo_sales.sale_number = line.sale_number
    JOIN products ON products.sku = line.sku
    RETURNING sale_id, product_id, quantity
), balances AS (
    SELECT demo_items.sale_id, demo_items.product_id, demo_items.quantity, demo_sales.sold_at,
           inventory.quantity_on_hand - SUM(demo_items.quantity) OVER (
               PARTITION BY demo_items.product_id
               ORDER BY demo_sales.sold_at, demo_items.sale_id
               ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
           ) AS balance_after
    FROM demo_items
    JOIN demo_sales ON demo_sales.id = demo_items.sale_id
    JOIN inventory ON inventory.product_id = demo_items.product_id
), sale_movements AS (
    INSERT INTO stock_movements (
        product_id, sale_id, movement_type, quantity, balance_before, balance_after, occurred_at
    )
    SELECT product_id, sale_id, 'SALE', quantity, balance_after + quantity, balance_after, sold_at
    FROM balances
    RETURNING id, product_id, balance_after, occurred_at
), latest_balances AS (
    SELECT DISTINCT ON (product_id) product_id, balance_after, occurred_at
    FROM sale_movements
    ORDER BY product_id, occurred_at DESC, id DESC
)
UPDATE inventory
SET quantity_on_hand = latest_balances.balance_after, updated_at = latest_balances.occurred_at
FROM latest_balances
WHERE inventory.product_id = latest_balances.product_id;

COMMIT;
