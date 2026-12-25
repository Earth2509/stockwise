import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import bcrypt from 'bcrypt';
import { createTestApi } from '../test-support/database.js';

const sales = '/api/sales';
let fixture;

before(async () => {
  fixture = await createTestApi();
});

after(async () => {
  await fixture?.close();
});

function admin(method, path) {
  return fixture.api[method](path).set('Authorization', `Bearer ${fixture.token}`);
}

async function createProduct(sku, stock = 0, unitPrice = '19.90', unitCost = '10.25') {
  const categories = await admin('get', '/api/categories').expect(200);
  const response = await admin('post', '/api/products').send({
    categoryId: categories.body.categories[0].id,
    sku, name: sku, unitPrice, unitCost, leadTimeDays: 1,
  }).expect(201);
  const { id } = response.body.product;
  if (stock > 0) {
    await admin('post', `/api/inventory/${id}/stock-in`).send({ quantity: stock }).expect(201);
  }
  return id;
}

function line(productId, quantity) {
  return { productId, quantity };
}

async function readInventory(productId) {
  const { body } = await admin('get', `/api/inventory/${productId}`).expect(200);
  return body.inventory;
}

async function databaseState(productIds) {
  const { pool } = fixture;
  const { rows: [counts] } = await pool.query(
    `SELECT (SELECT count(*)::integer FROM sales) AS sales,
            (SELECT count(*)::integer FROM sale_items) AS items,
            (SELECT count(*)::integer FROM stock_movements) AS movements`,
  );
  const { rows: balances } = await pool.query(
    `SELECT product_id, quantity_on_hand, updated_at::text
     FROM inventory WHERE product_id = ANY($1::integer[]) ORDER BY product_id`,
    [productIds],
  );
  return { ...counts, balances };
}

test('sales endpoints require an Admin token', async () => {
  await fixture.api.get(sales).expect(401);
  await fixture.api.get(`${sales}/1`).expect(401);
  await fixture.api.post(sales).send({ items: [line(1, 1)] }).expect(401);
  await fixture.api.get(sales).set('Authorization', 'Bearer invalid').expect(401);
});

test('sales history includes seeded sales, exact totals, and pagination', async () => {
  const list = await admin('get', sales).expect(200);
  assert.equal(list.body.sales.length, 4);
  assert.deepEqual(list.body.sales.map(({ saleNumber }) => saleNumber), [
    'DEMO-004', 'DEMO-003', 'DEMO-002', 'DEMO-001',
  ]);
  const latest = list.body.sales[0];
  assert.equal(latest.itemCount, 2);
  assert.equal(latest.createdBy, null);
  assert.equal(latest.totalAmount, '9850.00');
  assert.equal(latest.totalCost, '7380.00');
  assert.equal(latest.grossProfit, '2470.00');

  const page = await admin('get', `${sales}?limit=1&offset=1`).expect(200);
  assert.deepEqual(page.body.sales, [list.body.sales[1]]);
  await admin('get', `${sales}?limit=101`).expect(400);
  await admin('get', `${sales}?offset=-1`).expect(400);
  await admin('get', `${sales}/0`).expect(400);
  await admin('get', `${sales}/2147483647`).expect(404);

  const detail = await admin('get', `${sales}/${latest.id}`).expect(200);
  assert.equal(detail.body.sale.items.length, 2);
  const ssd = detail.body.sale.items.find(({ sku }) => sku === 'SSD-NVME-1TB');
  assert.equal(ssd.name, '1 TB NVMe SSD');
  assert.equal(ssd.unitPrice, '2290.00');
  assert.equal(ssd.lineTotal, '6870.00');
});

test('a multi-product sale combines quantities and atomically records exact prices and movements', async () => {
  const first = await createProduct('TEST-SALE-FIRST', 10);
  const second = await createProduct('TEST-SALE-SECOND', 5, '0.01', '1.23');
  const profile = await admin('get', '/api/auth/me').expect(200);
  const adminId = profile.body.user.id;

  const response = await admin('post', sales).send({
    items: [line(second, 2), line(first, 1), line(first, 2)],
  }).expect(201);
  const sale = response.body.sale;
  assert.match(sale.saleNumber, /^SALE-[0-9a-f-]{36}$/);
  assert.equal(response.headers.location, `${sales}/${sale.id}`);
  assert.equal(sale.createdBy, adminId);
  assert.equal(sale.itemCount, 2);
  assert.equal(sale.totalAmount, '59.72');
  assert.equal(sale.totalCost, '33.21');
  assert.equal(sale.grossProfit, '26.51');
  assert.deepEqual(sale.items.map(({ productId, quantity, unitPrice, unitCost, lineTotal }) => (
    [productId, quantity, unitPrice, unitCost, lineTotal]
  )), [[first, 3, '19.90', '10.25', '59.70'], [second, 2, '0.01', '1.23', '0.02']]);

  assert.equal((await readInventory(first)).quantityOnHand, 7);
  assert.equal((await readInventory(second)).quantityOnHand, 3);
  const { rows: movements } = await fixture.pool.query(
    `SELECT m.product_id, m.sale_id, m.quantity, m.balance_before, m.balance_after,
            m.movement_type, m.created_by, m.occurred_at = i.updated_at AS timestamps_match
     FROM stock_movements AS m JOIN inventory AS i ON i.product_id = m.product_id
     WHERE m.sale_id = $1 ORDER BY m.product_id`,
    [sale.id],
  );
  assert.deepEqual(movements, [
    {
      product_id: first, sale_id: sale.id, quantity: 3, balance_before: 10, balance_after: 7,
      movement_type: 'SALE', created_by: adminId, timestamps_match: true,
    },
    {
      product_id: second, sale_id: sale.id, quantity: 2, balance_before: 5, balance_after: 3,
      movement_type: 'SALE', created_by: adminId, timestamps_match: true,
    },
  ]);
  const history = await admin('get', `/api/inventory/${first}/movements`).expect(200);
  assert.equal(history.body.movements[0].saleId, sale.id);

  const stored = await admin('get', `${sales}/${sale.id}`).expect(200);
  assert.deepEqual(stored.body.sale, sale);
  assert.equal(sale.items[0].name, 'TEST-SALE-FIRST');
  assert.equal(sale.items[0].sku, 'TEST-SALE-FIRST');
  await admin('patch', `/api/products/${first}`).send({
    name: 'Updated product name', sku: 'TEST-SALE-RENAMED', unitPrice: '499.99', unitCost: '50.00',
  }).expect(200);
  await admin('delete', `/api/products/${second}`).expect(204);
  const afterChanges = await admin('get', `${sales}/${sale.id}`).expect(200);
  assert.deepEqual(afterChanges.body.sale, sale);

  const { body: latest } = await admin('post', sales).send({ items: [line(first, 1)] }).expect(201);
  const [newItem] = latest.sale.items;
  assert.equal(newItem.name, 'Updated product name');
  assert.equal(newItem.sku, 'TEST-SALE-RENAMED');
  assert.equal(newItem.unitPrice, '499.99');
});

test('invalid sale input and unavailable products produce no records or stock changes', async () => {
  const available = await createProduct('TEST-SALE-VALIDATION', 6);
  const inactive = await createProduct('TEST-SALE-INACTIVE', 3);
  const withoutInventory = await createProduct('TEST-SALE-NO-INVENTORY');
  await admin('delete', `/api/products/${inactive}`).expect(204);
  await fixture.pool.query('DELETE FROM inventory WHERE product_id = $1', [withoutInventory]);
  const productIds = [available, inactive, withoutInventory];
  const before = await databaseState(productIds);

  for (const invalid of [
    {}, { items: [] }, { items: null }, { items: [null] },
    { items: [line(available, 0)] }, { items: [line(available, -1)] },
    { items: [line(available, 1.5)] }, { items: [line(String(available), 1)] },
    { items: [line(available, '1')] }, { items: [line(available, 2147483648)] },
    { items: [line(available, 2147483647), line(available, 1)] },
    { items: [line(2147483648, 1)] },
    { items: [{ ...line(available, 1), unitPrice: '0.00' }] },
    { items: [line(available, 1)], createdBy: 1 },
    { items: Array.from({ length: 101 }, () => line(available, 1)) },
  ]) {
    await admin('post', sales).send(invalid).expect(400);
  }
  for (const productId of [2147483647, inactive]) {
    const response = await admin('post', sales).send({
      items: [line(available, 1), line(productId, 1)],
    }).expect(422);
    assert.equal(response.body.productId, productId);
  }
  const missingInventory = await admin('post', sales).send({
    items: [line(available, 1), line(withoutInventory, 1)],
  }).expect(409);
  assert.equal(missingInventory.body.productId, withoutInventory);
  assert.deepEqual(await databaseState(productIds), before);
});

test('insufficient stock on a later line rolls back the complete sale', async () => {
  const first = await createProduct('TEST-SALE-ROLLBACK-FIRST', 8);
  const second = await createProduct('TEST-SALE-ROLLBACK-SECOND', 2);
  assert.ok(first < second);
  const before = await databaseState([first, second]);

  const rejected = await admin('post', sales).send({
    items: [line(first, 3), line(second, 4)],
  }).expect(409);
  assert.equal(rejected.body.productId, second);
  assert.deepEqual(await databaseState([first, second]), before);

  const retry = await admin('post', sales).send({
    items: [line(first, 3), line(second, 2)],
  }).expect(201);
  assert.equal(retry.body.sale.itemCount, 2);
  assert.equal((await readInventory(first)).quantityOnHand, 5);
  assert.equal((await readInventory(second)).quantityOnHand, 0);
});

test('a later stock movement failure rolls back the sale, stock and idempotency key', async () => {
  const first = await createProduct('TEST-SALE-FAIL-FIRST', 5);
  const second = await createProduct('TEST-SALE-FAIL-SECOND', 5);
  assert.ok(first < second);
  const before = await databaseState([first, second]);

  await fixture.pool.query(
    `ALTER TABLE stock_movements ADD CONSTRAINT test_reject_sale_movement
     CHECK (movement_type <> 'SALE' OR product_id <> ${second}) NOT VALID`,
  );
  const record = () => admin('post', sales).set('Idempotency-Key', 'rollback-sale')
    .send({ items: [line(first, 3), line(second, 2)] });
  try {
    await record().expect(500);
    assert.deepEqual(await databaseState([first, second]), before);
  } finally {
    await fixture.pool.query('ALTER TABLE stock_movements DROP CONSTRAINT test_reject_sale_movement');
  }
  const retry = await record().expect(201);
  assert.deepEqual((await record().expect(201)).body, retry.body);
  assert.equal(retry.body.sale.itemCount, 2);
  assert.equal((await readInventory(first)).quantityOnHand, 2);
  assert.equal((await readInventory(second)).quantityOnHand, 3);
});

test('concurrent sales cannot sell the same stock twice', async () => {
  const productId = await createProduct('TEST-SALE-CONCURRENT', 5);
  const before = await databaseState([productId]);
  const results = await Promise.all([
    admin('post', sales).send({ items: [line(productId, 4)] }),
    admin('post', sales).send({ items: [line(productId, 4)] }),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
  assert.equal((await readInventory(productId)).quantityOnHand, 1);
  const after = await databaseState([productId]);
  assert.equal(after.sales, before.sales + 1);
  assert.equal(after.items, before.items + 1);
  assert.equal(after.movements, before.movements + 1);
  const history = await admin('get', `/api/inventory/${productId}/movements`).expect(200);
  assert.deepEqual(history.body.movements.map(({ movementType, balanceBefore, balanceAfter }) => (
    [movementType, balanceBefore, balanceAfter]
  )), [['SALE', 5, 1], ['IN', 0, 5]]);
});

test('concurrent multi-product sales with reversed item order lock products consistently', async () => {
  const first = await createProduct('TEST-SALE-ORDER-FIRST', 12);
  const second = await createProduct('TEST-SALE-ORDER-SECOND', 12);
  const results = await Promise.all([
    admin('post', sales).send({ items: [line(first, 3), line(second, 2)] }),
    admin('post', sales).send({ items: [line(second, 1), line(first, 4)] }),
  ]);
  assert.deepEqual(results.map(({ status }) => status), [201, 201]);
  assert.notEqual(results[0].body.sale.saleNumber, results[1].body.sale.saleNumber);
  assert.equal((await readInventory(first)).quantityOnHand, 5);
  assert.equal((await readInventory(second)).quantityOnHand, 9);
});

test('a sale and a manual withdrawal compete for the same stock', async () => {
  const productId = await createProduct('TEST-SALE-MANUAL-RACE', 5);
  const results = await Promise.all([
    admin('post', sales).send({ items: [line(productId, 4)] }),
    admin('post', `/api/inventory/${productId}/stock-out`).send({ quantity: 4 }),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
  assert.equal((await readInventory(productId)).quantityOnHand, 1);
  const history = await admin('get', `/api/inventory/${productId}/movements`).expect(200);
  assert.equal(history.body.movements.length, 2);
  assert.equal(history.body.movements[0].balanceAfter, 1);
  assert.equal(history.body.movements[0].movementType, results[0].status === 201 ? 'SALE' : 'OUT');
});

test('matching keyed retries return the stored sale even after catalog changes', async () => {
  const first = await createProduct('TEST-SALE-REPLAY-FIRST', 12);
  const second = await createProduct('TEST-SALE-REPLAY-SECOND', 12);
  const record = (items) => admin('post', sales).set('Idempotency-Key', 'sequential-sale').send({ items });
  const sale = await record([line(second, 2), line(first, 1), line(first, 2)]).expect(201);
  await admin('patch', `/api/products/${first}`).send({ name: 'Updated name', sku: 'UPDATED-REPLAY-SKU' }).expect(200);
  await admin('delete', `/api/products/${second}`).expect(204);
  const beforeReplay = await databaseState([first, second]);

  const replay = await record([line(first, 3), line(second, 2)]).expect(201);
  assert.equal(replay.headers.location, sale.headers.location);
  assert.deepEqual(replay.body, sale.body);
  const conflict = await record([line(first, 4), line(second, 2)]).expect(409);
  assert.equal(conflict.body.error, 'Idempotency-Key already used for a different sale');
  assert.deepEqual(await databaseState([first, second]), beforeReplay);
});

test('simultaneous matching requests record one sale, one line and one stock deduction', async () => {
  const productId = await createProduct('TEST-SALE-SIMULTANEOUS-REPLAY', 30);
  const before = await databaseState([productId]);
  const results = await Promise.all(Array.from({ length: 6 }, () =>
    admin('post', sales).set('Idempotency-Key', 'concurrent-sale').send({ items: [line(productId, 3)] }).expect(201)));
  for (const result of results) {
    assert.deepEqual(result.body, results[0].body);
    assert.equal(result.headers.location, results[0].headers.location);
  }

  const after = await databaseState([productId]);
  assert.equal(after.sales, before.sales + 1);
  assert.equal(after.items, before.items + 1);
  assert.equal(after.movements, before.movements + 1);
  assert.equal(after.balances[0].quantity_on_hand, 27);
});

test('simultaneous different requests using one key accept exactly one payload', async () => {
  const first = await createProduct('TEST-SALE-KEY-CONFLICT-FIRST', 10);
  const second = await createProduct('TEST-SALE-KEY-CONFLICT-SECOND', 10);
  const before = await databaseState([first, second]);
  const results = await Promise.all([first, second].map((productId) =>
    admin('post', sales).set('Idempotency-Key', 'concurrent-conflict').send({ items: [line(productId, 2)] })));
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
  const winner = results.find(({ status }) => status === 201).body.sale.items[0].productId;
  const loser = results.find(({ status }) => status === 409);
  assert.equal(loser.body.error, 'Idempotency-Key already used for a different sale');

  const after = await databaseState([first, second]);
  assert.equal(after.sales, before.sales + 1);
  assert.equal(after.items, before.items + 1);
  assert.equal(after.movements, before.movements + 1);
  for (const balance of after.balances) {
    assert.equal(balance.quantity_on_hand, balance.product_id === winner ? 8 : 10);
  }
});

test('invalid keys leave sales untouched and valid keys are scoped to an admin', async () => {
  const productId = await createProduct('TEST-SALE-KEY-VALIDATION', 10);
  const payload = { items: [line(productId, 2)] };
  const before = await databaseState([productId]);
  for (const key of ['', 'invalid key', 'invalid/key', 'x'.repeat(129), ['one', 'two']]) {
    await admin('post', sales).set('Idempotency-Key', key).send(payload).expect(400);
  }
  assert.deepEqual(await databaseState([productId]), before);

  const email = 'second-sales-admin@example.test';
  await fixture.pool.query(`INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'admin')`, [
    email, await bcrypt.hash(fixture.password, 4),
  ]);
  const login = await fixture.api.post('/api/auth/login').send({ email, password: fixture.password }).expect(200);
  const key = 'shared-between-admins';
  const first = await admin('post', sales).set('Idempotency-Key', key).send(payload).expect(201);
  const second = await fixture.api.post(sales).set('Authorization', `Bearer ${login.body.token}`)
    .set('Idempotency-Key', key).send(payload).expect(201);
  assert.notEqual(first.body.sale.id, second.body.sale.id);
  assert.notEqual(first.body.sale.createdBy, second.body.sale.createdBy);
  assert.equal((await readInventory(productId)).quantityOnHand, 6);
});
