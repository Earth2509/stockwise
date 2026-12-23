BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS idempotency_key text
    CONSTRAINT sales_idempotency_key_valid CHECK (
        idempotency_key IS NULL OR (created_by IS NOT NULL AND idempotency_key ~ '^[A-Za-z0-9_-]{1,128}$')
    );

CREATE UNIQUE INDEX IF NOT EXISTS sales_admin_idempotency_key_idx ON sales (created_by, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

COMMIT;
