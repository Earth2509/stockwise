import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { createTestApi } from '../test-support/database.js';

let fixture;

before(async () => {
  fixture = await createTestApi();
});

after(async () => {
  await fixture?.close();
});

test('fresh account schema defaults to active staff and rejects invalid roles and names', async (context) => {
  const { pool } = fixture;
  const { rows: [staff] } = await pool.query(
    `INSERT INTO users (email, password_hash) SELECT 'staff@example.test', password_hash FROM users
     RETURNING id, role, is_active`,
  );
  context.after(() => pool.query('DELETE FROM users WHERE id = $1', [staff.id]));
  assert.equal(staff.role, 'staff');
  assert.equal(staff.is_active, true);
  await assert.rejects(pool.query("UPDATE users SET role = 'owner' WHERE id = $1", [staff.id]), {
    constraint: 'users_role_valid',
  });
  await assert.rejects(pool.query("UPDATE users SET name = '   ' WHERE id = $1", [staff.id]), {
    constraint: 'users_name_valid',
  });
  await assert.rejects(pool.query('UPDATE users SET is_active = NULL WHERE id = $1', [staff.id]), { code: '23502' });
});

test('migration 003 preserves legacy administrators, transaction history and later role changes', async () => {
  const { pool } = fixture;
  const migration = await readFile(
    new URL('../../database/migrations/003-user-roles-and-status.sql', import.meta.url), 'utf8',
  );

  // Recreate the old account columns and link the seeded transactions to real user IDs.
  await pool.query('ALTER TABLE users DROP COLUMN name, DROP COLUMN role, DROP COLUMN is_active');
  await pool.query(`INSERT INTO users (email, password_hash)
                    SELECT 'second-admin@example.test', password_hash FROM users`);
  await pool.query('UPDATE sales SET created_by = (SELECT min(id) FROM users) WHERE id = 1');
  await pool.query('UPDATE stock_movements SET created_by = (SELECT min(id) FROM users) WHERE sale_id = 1');

  const accounts = 'SELECT id, email, password_hash, created_at FROM users ORDER BY id';
  const history = [
    'SELECT * FROM sales ORDER BY id',
    'SELECT * FROM sale_items ORDER BY sale_id, product_id',
    'SELECT * FROM stock_movements ORDER BY id',
    'SELECT * FROM inventory ORDER BY product_id',
  ];
  const before = (await pool.query(accounts)).rows;
  const snapshots = await Promise.all(history.map(async (sql) => (await pool.query(sql)).rows));

  await pool.query(migration);
  assert.deepEqual((await pool.query(accounts)).rows, before);
  for (const [index, sql] of history.entries()) {
    assert.deepEqual((await pool.query(sql)).rows, snapshots[index]);
  }
  const roles = 'SELECT name, role, is_active FROM users ORDER BY id';
  assert.deepEqual((await pool.query(roles)).rows, before.map(() => ({
    name: null, role: 'admin', is_active: true,
  })));

  await pool.query("UPDATE users SET name = 'Store Manager', role = 'manager', is_active = false WHERE id = $1", [
    before[1].id,
  ]);
  const changed = (await pool.query(roles)).rows;
  await pool.query(migration);
  assert.deepEqual((await pool.query(roles)).rows, changed);
  const { rows: [staff] } = await pool.query(
    `INSERT INTO users (email, password_hash) SELECT 'staff@example.test', password_hash FROM users WHERE id = $1
     RETURNING role, is_active`, [before[0].id],
  );
  assert.deepEqual(staff, { role: 'staff', is_active: true });
});
