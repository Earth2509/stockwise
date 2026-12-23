BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE sale_items
    ADD COLUMN IF NOT EXISTS product_name text,
    ADD COLUMN IF NOT EXISTS product_sku text;

UPDATE sale_items AS i
SET product_name = COALESCE(i.product_name, p.name),
    product_sku = COALESCE(i.product_sku, p.sku)
FROM products AS p
WHERE p.id = i.product_id
  AND (i.product_name IS NULL OR i.product_sku IS NULL);

ALTER TABLE sale_items
    ALTER COLUMN product_name SET NOT NULL,
    ALTER COLUMN product_sku SET NOT NULL;

COMMIT;
