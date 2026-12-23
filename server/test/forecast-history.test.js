import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestApi } from '../test-support/database.js';

let fixture;
let asOfDate;

before(async () => {
  fixture = await createTestApi();
  const { rows: [row] } = await fixture.pool.query(
    "SELECT to_char(statement_timestamp() AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS today",
  );
  asOfDate = row.today;
});

after(async () => {
  await fixture?.close();
});

function dateBefore(days) {
  const date = new Date(`${asOfDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function adminGet(id) {
  return fixture.api.get(`/api/forecasts/${id}/history`).set('Authorization', `Bearer ${fixture.token}`);
}

async function createProduct(sku, daysAgo) {
  const { rows: [product] } = await fixture.pool.query(
    `INSERT INTO products (category_id, sku, name, unit_price, unit_cost, lead_time_days, created_at)
     VALUES (1, $1, $1, 10, 7, 3, $2::date::timestamp AT TIME ZONE 'Asia/Bangkok') RETURNING id`,
    [sku, dateBefore(daysAgo)],
  );
  return product.id;
}

async function sale(productId, number, daysAgo, time, quantity) {
  const { rows: [record] } = await fixture.pool.query(
    `INSERT INTO sales (sale_number, sold_at)
     VALUES ($1, ($2::date + $3::time) AT TIME ZONE 'Asia/Bangkok') RETURNING id`,
    [number, dateBefore(daysAgo), time],
  );
  await fixture.pool.query(
    `INSERT INTO sale_items (sale_id, product_id, product_name, product_sku, quantity, unit_price, unit_cost)
     SELECT $1, id, name, sku, $3, 10, 7 FROM products WHERE id = $2`,
    [record.id, productId, quantity],
  );
}

test('demand history requires an Admin and validates active products', async () => {
  await fixture.api.get('/api/forecasts/1/history').expect(401);
  await adminGet('abc').expect(400);
  await adminGet(999999).expect(404);
  const productId = await createProduct('HISTORY-ARCHIVED', 3);
  await fixture.pool.query('UPDATE products SET deleted_at = now() WHERE id = $1', [productId]);
  await adminGet(productId).expect(404);
});

test('history includes fourteen completed Bangkok dates, zeros and only selected-product sales', async () => {
  const productId = await createProduct('HISTORY-ESTABLISHED', 20);
  await sale(productId, 'HISTORY-BEFORE', 15, '23:59:59', 9);
  await sale(productId, 'HISTORY-FIRST', 14, '00:00:00', 3);
  await sale(productId, 'HISTORY-LAST', 1, '23:59:59', 4);
  await sale(productId, 'HISTORY-LAST-2', 1, '12:00:00', 2);
  await sale(productId, 'HISTORY-TODAY', 0, '00:00:00', 99);
  await sale(1, 'HISTORY-OTHER-PRODUCT', 14, '12:00:00', 100);

  const { body, headers } = await adminGet(productId).expect(200);
  assert.equal(headers['cache-control'], 'no-store');
  assert.equal(body.history.productId, productId);
  assert.equal(body.history.asOfDate, asOfDate);
  assert.deepEqual(body.history.actuals, Array.from({ length: 14 }, (_, index) => ({
    date: dateBefore(14 - index),
    quantity: index === 0 ? '3' : index === 13 ? '6' : '0',
  })));
});

test('history starts at product creation and is empty for a product created today', async () => {
  const newId = await createProduct('HISTORY-RECENT', 3);
  const { body } = await adminGet(newId).expect(200);
  assert.deepEqual(body.history.actuals, [3, 2, 1].map((days) => ({ date: dateBefore(days), quantity: '0' })));

  const todayId = await createProduct('HISTORY-TODAY-PRODUCT', 0);
  const today = await adminGet(todayId).expect(200);
  assert.deepEqual(today.body.history.actuals, []);
});
