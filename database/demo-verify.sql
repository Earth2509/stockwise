BEGIN READ ONLY;

SET LOCAL TIME ZONE 'Asia/Bangkok';
SET LOCAL search_path TO public, pg_temp;

DO $$
DECLARE
    first_day date;
    last_day date;
    covered_days integer;
BEGIN
    IF current_database() <> 'stockwise_demo' THEN
        RAISE EXCEPTION 'Demo verification requires stockwise_demo';
    END IF;

    IF (SELECT COUNT(*) FROM categories) <> 5 OR (SELECT COUNT(*) FROM products) <> 25
        OR (SELECT COUNT(*) FROM inventory) <> 25
        OR EXISTS (SELECT 1 FROM products WHERE deleted_at IS NOT NULL)
        OR EXISTS (
            SELECT c.id FROM categories c LEFT JOIN products p ON p.category_id = c.id
            GROUP BY c.id HAVING COUNT(p.id) <> 5
        ) THEN
        RAISE EXCEPTION 'Expected five categories with five active products each';
    END IF;

    SELECT MIN(sold_at::date), MAX(sold_at::date), COUNT(DISTINCT sold_at::date)
    INTO first_day, last_day, covered_days
    FROM sales;

    IF covered_days <> 180 OR last_day - first_day <> 179 OR last_day >= CURRENT_DATE
        OR EXISTS (SELECT 1 FROM products WHERE created_at::date <> first_day) THEN
        RAISE EXCEPTION 'Expected 180 consecutive completed Bangkok dates starting at product creation';
    END IF;

    IF EXISTS (SELECT 1 FROM sales s WHERE NOT EXISTS (SELECT 1 FROM sale_items i WHERE i.sale_id = s.id))
        OR EXISTS (SELECT 1 FROM products p WHERE NOT EXISTS (SELECT 1 FROM sale_items i WHERE i.product_id = p.id))
        OR NOT EXISTS (SELECT sale_id FROM sale_items GROUP BY sale_id HAVING COUNT(*) > 1)
        OR NOT EXISTS (
            SELECT i.product_id FROM sale_items i JOIN sales s ON s.id = i.sale_id
            GROUP BY i.product_id HAVING COUNT(DISTINCT s.sold_at::date) = 180
        )
        OR NOT EXISTS (
            SELECT i.product_id FROM sale_items i JOIN sales s ON s.id = i.sale_id
            GROUP BY i.product_id HAVING COUNT(DISTINCT s.sold_at::date) < 180
        ) THEN
        RAISE EXCEPTION 'Expected sales for all products, multi-item transactions, and varied demand patterns';
    END IF;

    IF EXISTS (
        SELECT 1 FROM sale_items i JOIN products p ON p.id = i.product_id
        WHERE i.product_name IS DISTINCT FROM p.name OR i.product_sku IS DISTINCT FROM p.sku
    ) THEN
        RAISE EXCEPTION 'Expected sale item snapshots to match the seeded catalog';
    END IF;

    IF EXISTS (
        SELECT 1 FROM sale_items i
        JOIN sales s ON s.id = i.sale_id
        LEFT JOIN stock_movements m
            ON m.sale_id = i.sale_id AND m.product_id = i.product_id
        WHERE m.id IS NULL OR m.movement_type <> 'SALE'
            OR m.quantity <> i.quantity OR m.occurred_at <> s.sold_at
    ) OR (SELECT COUNT(*) FROM sale_items) <> (
        SELECT COUNT(*) FROM stock_movements WHERE movement_type = 'SALE'
    ) THEN
        RAISE EXCEPTION 'Each sale item must have exactly one matching stock movement';
    END IF;

    IF EXISTS (
        SELECT 1 FROM (
            SELECT product_id, movement_type, balance_before, balance_after, quantity,
                   LAG(balance_after, 1, 0) OVER (
                       PARTITION BY product_id ORDER BY occurred_at, id
                   ) AS previous_balance
            FROM stock_movements
        ) m
        WHERE m.balance_before <> m.previous_balance OR m.balance_after < 0
            OR m.balance_after - m.balance_before <>
                CASE WHEN m.movement_type = 'IN' THEN m.quantity ELSE -m.quantity END
    ) THEN
        RAISE EXCEPTION 'Stock movement ledger is discontinuous or contains negative stock';
    END IF;

    IF EXISTS (
        SELECT 1 FROM inventory i
        LEFT JOIN LATERAL (
            SELECT balance_after, occurred_at
            FROM stock_movements m WHERE m.product_id = i.product_id
            ORDER BY occurred_at DESC, id DESC LIMIT 1
        ) latest ON true
        LEFT JOIN LATERAL (
            SELECT SUM(CASE WHEN movement_type = 'IN' THEN quantity ELSE -quantity END) AS net_quantity,
                   COUNT(*) FILTER (WHERE movement_type = 'IN') AS receipts
            FROM stock_movements m WHERE m.product_id = i.product_id
        ) totals ON true
        WHERE latest.balance_after IS DISTINCT FROM i.quantity_on_hand
            OR latest.occurred_at IS DISTINCT FROM i.updated_at
            OR totals.net_quantity IS DISTINCT FROM i.quantity_on_hand::bigint
            OR totals.receipts < 2
    ) THEN
        RAISE EXCEPTION 'Inventory must reconcile to the final ledger balance and include replenishment';
    END IF;

    IF (
        SELECT COUNT(*) FROM inventory i JOIN products p ON p.id = i.product_id
        WHERE i.quantity_on_hand > p.low_stock_threshold
    ) <> 15 OR (
        SELECT COUNT(*) FROM inventory i JOIN products p ON p.id = i.product_id
        WHERE i.quantity_on_hand BETWEEN 1 AND p.low_stock_threshold
    ) <> 5 OR (
        SELECT COUNT(*) FROM inventory WHERE quantity_on_hand = 0
    ) <> 5 THEN
        RAISE EXCEPTION 'Expected 15 healthy, five low-stock, and five out-of-stock products';
    END IF;
END
$$;

SELECT (SELECT COUNT(*) FROM categories) AS categories,
       (SELECT COUNT(*) FROM products) AS products,
       (SELECT COUNT(*) FROM sales) AS sales,
       (SELECT COUNT(*) FROM sale_items) AS sale_items,
       (SELECT COUNT(*) FROM stock_movements) AS stock_movements,
       (SELECT SUM(quantity) FROM sale_items) AS units_sold,
       (SELECT MIN(sold_at::date) FROM sales) AS first_sale_date,
       (SELECT MAX(sold_at::date) FROM sales) AS last_sale_date,
       (SELECT COUNT(DISTINCT sold_at::date) FROM sales) AS sale_days;

SELECT COUNT(*) FILTER (WHERE i.quantity_on_hand > p.low_stock_threshold) AS healthy,
       COUNT(*) FILTER (WHERE i.quantity_on_hand BETWEEN 1 AND p.low_stock_threshold) AS low_stock,
       COUNT(*) FILTER (WHERE i.quantity_on_hand = 0) AS out_of_stock
FROM inventory i JOIN products p ON p.id = i.product_id;

COMMIT;
