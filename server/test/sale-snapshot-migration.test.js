import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createTestApi } from '../test-support/database.js';

test('snapshot migration backfills legacy sales and preserves captured labels when rerun', async (context) => {
  const { pool, api, token, close } = await createTestApi();
  context.after(close);

  // Recreate the legacy sale_items shape with existing sales and linked movements.
  await pool.query('ALTER TABLE sale_items DROP COLUMN product_name, DROP COLUMN product_sku');
  const legacyItems = `SELECT sale_id, product_id, quantity, unit_price, unit_cost
                       FROM sale_items ORDER BY sale_id, product_id`;
  const before = (await pool.query(legacyItems)).rows;
  const { rows: [legacyLine] } = await pool.query(
    `SELECT i.sale_id, p.id FROM sale_items i JOIN products p ON p.id = i.product_id
     ORDER BY i.sale_id, p.id LIMIT 1`,
  );
  await pool.query(
    `UPDATE products SET name = 'Name at migration', sku = 'SKU-AT-MIGRATION', deleted_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [legacyLine.id],
  );

  const migration = await readFile(
    new URL('../../database/migrations/001-sale-item-product-snapshots.sql', import.meta.url), 'utf8',
  );
  async function migrate() {
    const client = await pool.connect();
    try {
      await client.query(migration);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  await migrate();
  assert.deepEqual((await pool.query(legacyItems)).rows, before);
  const { rows: [backfill] } = await pool.query(
    `SELECT count(*)::integer AS count FROM sale_items i JOIN products p ON p.id = i.product_id
     WHERE i.product_name = p.name AND i.product_sku = p.sku`,
  );
  assert.equal(backfill.count, before.length);

  await pool.query(
    `UPDATE products SET name = 'Later name', sku = 'LATER-SKU' WHERE id = $1`, [legacyLine.id],
  );
  await migrate();

  const { body } = await api.get(`/api/sales/${legacyLine.sale_id}`)
    .set('Authorization', `Bearer ${token}`).expect(200);
  const item = body.sale.items.find(({ productId }) => productId === legacyLine.id);
  assert.equal(item.name, 'Name at migration');
  assert.equal(item.sku, 'SKU-AT-MIGRATION');
  assert.deepEqual((await pool.query(legacyItems)).rows, before);
});
