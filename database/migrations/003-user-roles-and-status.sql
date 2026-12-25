BEGIN;

SET LOCAL lock_timeout = '5s';

-- The legacy system had only administrators. Apply that default only to existing rows.
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS name text CONSTRAINT users_name_valid CHECK (
        char_length(name) BETWEEN 1 AND 120 AND name = btrim(name) AND name ~ '[^[:space:]]'
    ),
    ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'admin'
        CONSTRAINT users_role_valid CHECK (role IN ('admin', 'manager', 'staff')),
    ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT TRUE;

-- Changing the default leaves existing roles intact, including on a repeat migration.
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'staff';

COMMIT;
