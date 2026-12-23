import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestApi } from '../test-support/database.js';

const inventory = '/api/inventory';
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

async function addProduct(sku) {
  const categories = await admin('get', '/api/categories').expect(200);
  const { id: categoryId } = categories.body.categories[0];
  const response = await admin('post', '/api/products').send({
    categoryId, sku, name: sku, unitPrice: 10, unitCost: 5, leadTimeDays: 1, lowStockThreshold: 2,
  }).expect(201);
  return `${inventory}/${response.body.product.id}`;
}

test('inventory reads and writes require an Admin token', async () => {
  for (const [method, endpoint] of [
    ['get', inventory],
    ['get', `${inventory}/1`],
    ['get', `${inventory}/1/movements`],
    ['post', `${inventory}/1/stock-in`],
    ['post', `${inventory}/1/stock-out`],
  ]) {
    await fixture.api[method](endpoint).expect(401);
  }
  await fixture.api.get(inventory).set('Authorization', 'Bearer invalid').expect(401);
});

test('inventory returns current balances and filters low stock with pagination', async () => {
  const initial = await admin('get', inventory).expect(200);
  assert.equal(initial.body.inventory.length, 5);
  const keyboard = initial.body.inventory.find(({ sku }) => sku === 'KB-MECH-01');
  assert.ok(keyboard.quantityOnHand > keyboard.lowStockThreshold);
  assert.equal(keyboard.isLowStock, false);

  const path = await addProduct('TEST-LOW-STOCK');
  const detail = await admin('get', path).expect(200);
  assert.equal(detail.body.inventory.quantityOnHand, 0);
  assert.equal(detail.body.inventory.isLowStock, true);
  const seededLowStock = initial.body.inventory.filter((item) => item.quantityOnHand <= item.lowStockThreshold);
  const allLowStock = await admin('get', `${inventory}?lowStock=true`).expect(200);
  assert.deepEqual(allLowStock.body.inventory, [...seededLowStock, detail.body.inventory]);

  const offset = seededLowStock.length;
  const lowStockPage = await admin('get', `${inventory}?lowStock=true&limit=1&offset=${offset}`).expect(200);
  assert.deepEqual(lowStockPage.body.inventory, [detail.body.inventory]);
  const rest = await admin('get', `${inventory}?lowStock=true&limit=1&offset=${offset + 1}`).expect(200);
  assert.deepEqual(rest.body.inventory, []);
  const inStock = await admin('get', `${inventory}?lowStock=false`).expect(200);
  assert.equal(inStock.body.inventory.length, initial.body.inventory.length - offset);
  await admin('get', `${inventory}?lowStock=yes`).expect(400);
  await admin('get', `${inventory}?limit=101`).expect(400);
  await admin('get', `${inventory}/0`).expect(400);
  await admin('get', `${inventory}/2147483647`).expect(404);
});

test('stock in and stock out record balances and the authenticated Admin', async () => {
  const path = await addProduct('TEST-IN-OUT');
  const profile = await admin('get', '/api/auth/me').expect(200);
  const received = await admin('post', `${path}/stock-in`).send({ quantity: 7, note: '  Opening stock  ' }).expect(201);
  const inbound = received.body.movement;
  assert.equal(inbound.movementType, 'IN');
  assert.equal(inbound.quantity, 7);
  assert.equal(inbound.balanceBefore, 0);
  assert.equal(inbound.balanceAfter, 7);
  assert.equal(inbound.createdBy, profile.body.user.id);
  assert.equal(inbound.saleId, null);
  assert.equal(inbound.note, 'Opening stock');

  const left = await admin('post', `${path}/stock-out`).send({ quantity: 5 }).expect(201);
  const outbound = left.body.movement;
  assert.equal(outbound.movementType, 'OUT');
  assert.equal(outbound.quantity, 5);
  assert.equal(outbound.balanceBefore, 7);
  assert.equal(outbound.balanceAfter, 2);
  assert.equal(outbound.createdBy, profile.body.user.id);
  assert.equal(outbound.note, null);
  const state = await admin('get', path).expect(200);
  assert.equal(state.body.inventory.quantityOnHand, 2);
  assert.equal(state.body.inventory.isLowStock, true);
  assert.equal(state.body.inventory.updatedAt, outbound.occurredAt);

  const newest = await admin('get', `${path}/movements?limit=1`).expect(200);
  assert.deepEqual(newest.body.movements, [outbound]);
  const oldest = await admin('get', `${path}/movements?limit=1&offset=1`).expect(200);
  assert.deepEqual(oldest.body.movements, [inbound]);

  const empty = await admin('post', `${path}/stock-out`).send({ quantity: 2 }).expect(201);
  assert.equal(empty.body.movement.balanceAfter, 0);
});

test('invalid movements, insufficient stock, and stock overflow leave balances and history intact', async () => {
  const path = await addProduct('TEST-INVALID-STOCK');
  for (const invalid of [
    {}, { quantity: 0 }, { quantity: -1 }, { quantity: 1.5 }, { quantity: '2' },
    { quantity: 2147483648 }, { quantity: 1, note: 'x'.repeat(501) },
    { quantity: 1, note: 'bad\0note' }, { quantity: 1, createdBy: 1 },
  ]) {
    await admin('post', `${path}/stock-in`).send(invalid).expect(400);
  }
  await admin('post', `${path}/stock-out`).send({ quantity: 1 }).expect(409, { error: 'Insufficient stock' });
  await admin('get', `${path}/movements`).expect(200, { movements: [] });
  await admin('get', `${path}/movements?offset=-1`).expect(400);
  await admin('get', `${inventory}/2147483647/movements`).expect(404);
  await admin('post', `${inventory}/2147483647/stock-in`).send({ quantity: 1 }).expect(404);

  const full = await admin('post', `${path}/stock-in`).send({ quantity: 2147483647 }).expect(201);
  assert.equal(full.body.movement.balanceAfter, 2147483647);
  await admin('post', `${path}/stock-in`).send({ quantity: 1 }).expect(409, { error: 'Stock limit exceeded' });
  const current = await admin('get', path).expect(200);
  assert.equal(current.body.inventory.quantityOnHand, 2147483647);
  await admin('get', `${path}/movements`).expect(200, { movements: [full.body.movement] });
});

test('concurrent withdrawals cannot take the same stock twice', async () => {
  const path = await addProduct('TEST-CONCURRENT-OUT');
  await admin('post', `${path}/stock-in`).send({ quantity: 5 }).expect(201);
  const results = await Promise.all([
    admin('post', `${path}/stock-out`).send({ quantity: 4 }),
    admin('post', `${path}/stock-out`).send({ quantity: 4 }),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
  const current = await admin('get', path).expect(200);
  assert.equal(current.body.inventory.quantityOnHand, 1);
  const history = await admin('get', `${path}/movements`).expect(200);
  assert.deepEqual(history.body.movements.map(({ movementType, balanceBefore, balanceAfter }) => (
    [movementType, balanceBefore, balanceAfter]
  )), [['OUT', 5, 1], ['IN', 0, 5]]);
});

test('a movement insert failure rolls back the balance change', async () => {
  const path = await addProduct('TEST-MOVEMENT-ROLLBACK');
  const opening = await admin('post', `${path}/stock-in`).send({ quantity: 8 }).expect(201);
  const { pool } = fixture;
  await pool.query(`ALTER TABLE stock_movements ADD CONSTRAINT test_reject_movement
    CHECK (note IS DISTINCT FROM 'Forced rollback') NOT VALID`);
  try {
    await admin('post', `${path}/stock-out`).send({ quantity: 3, note: 'Forced rollback' }).expect(500);
    const current = await admin('get', path).expect(200);
    assert.equal(current.body.inventory.quantityOnHand, 8);
    await admin('get', `${path}/movements`).expect(200, { movements: [opening.body.movement] });
  } finally {
    await pool.query('ALTER TABLE stock_movements DROP CONSTRAINT test_reject_movement');
  }
  const retry = await admin('post', `${path}/stock-out`).send({ quantity: 3, note: 'Forced rollback' }).expect(201);
  assert.equal(retry.body.movement.balanceAfter, 5);
});

test('archived products retain movement history, including seeded sales', async () => {
  const list = await admin('get', inventory).expect(200);
  const { productId } = list.body.inventory.find(({ sku }) => sku === 'KB-MECH-01');
  const path = `${inventory}/${productId}`;
  const beforeArchive = await admin('get', `${path}/movements`).expect(200);
  assert.ok(beforeArchive.body.movements.some(({ movementType, saleId }) => movementType === 'SALE' && saleId > 0));

  await admin('delete', `/api/products/${productId}`).expect(204);
  await admin('get', path).expect(404);
  const afterArchive = await admin('get', inventory).expect(200);
  assert.ok(afterArchive.body.inventory.every((item) => item.productId !== productId));
  await admin('post', `${path}/stock-in`).send({ quantity: 1 }).expect(404);
  await admin('post', `${path}/stock-out`).send({ quantity: 1 }).expect(404);
  await admin('get', `${path}/movements`).expect(200, beforeArchive.body);
});

test('inventory search and quantity sort work with stock status and stable pagination', async () => {
  const first = await addProduct('QTY-FIND-A');
  const second = await addProduct('QTY-FIND-B');
  const third = await addProduct('QTY-FIND-C');
  const archived = await addProduct('QTY-FIND-D');
  await admin('post', `${third}/stock-in`).send({ quantity: 4 }).expect(201);
  await admin('delete', archived.replace(inventory, '/api/products')).expect(204);
  const ids = [first, second, third].map((path) => Number(path.split('/').at(-1)));

  async function productIds(query) {
    const { body } = await admin('get', inventory).query(query).expect(200);
    return body.inventory.map(({ productId }) => productId);
  }
  const filter = { search: '  qty-find  ', sortBy: 'quantityOnHand', sortDir: 'desc' };
  assert.deepEqual(await productIds(filter), [ids[2], ids[0], ids[1]]);
  assert.deepEqual(await productIds({ ...filter, lowStock: true, limit: 1 }), [ids[0]]);
  assert.deepEqual(await productIds({ ...filter, lowStock: true, limit: 1, offset: 1 }), [ids[1]]);
  assert.deepEqual(await productIds({ ...filter, lowStock: false }), [ids[2]]);
  assert.deepEqual(await productIds({ ...filter, sortDir: 'asc' }), ids);
  assert.deepEqual(await productIds({ search: 'qty-find-a', sortBy: 'sku' }), [ids[0]]);
  assert.deepEqual(await productIds({ search: '%' }), []);
});

test('inventory listing rejects invalid search and sort values', async () => {
  for (const query of [
    'search=one&search=two', 'search=%00', `search=${'x'.repeat(161)}`,
    'sortBy=unitPrice', 'sortBy=constructor', 'sortDir=up',
  ]) {
    await admin('get', `${inventory}?${query}`).expect(400);
  }
});
