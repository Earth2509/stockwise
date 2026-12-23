import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestApi } from '../test-support/database.js';

const products = '/api/products';
const categories = '/api/categories';
let pool;
let api;
let token;
let close;

before(async () => {
  ({ pool, api, token, close } = await createTestApi());
});

after(async () => {
  await close?.();
});

function admin(method, path) {
  return api[method](path).set('Authorization', `Bearer ${token}`);
}

async function createCategory(name) {
  const result = await admin('post', categories).send({ name }).expect(201);
  return result.body.category;
}

function productFields(categoryId, sku) {
  return { categoryId, sku, name: 'USB-C Hub', unitPrice: '1490.90', unitCost: 920, leadTimeDays: 3 };
}

test('catalog routes require a valid Admin token', async () => {
  for (const path of [categories, products]) {
    for (const [method, endpoint] of [
      ['get', path], ['get', `${path}/1`], ['post', path], ['patch', `${path}/1`], ['delete', `${path}/1`],
    ]) {
      await api[method](endpoint).expect('WWW-Authenticate', 'Bearer').expect(401);
    }
    await api.get(path).set('Authorization', 'Bearer invalid').expect(401);
  }
  await api.get('/api/health').expect(200);
  await api.get('/api/ready').expect(200);
});

test('categories support CRUD and enforce names and references', async () => {
  const list = await admin('get', categories).expect(200);
  assert.equal(list.body.categories.length, 3);

  const category = await createCategory('  Test Accessories  ');
  const path = `${categories}/${category.id}`;
  assert.equal(category.name, 'Test Accessories');
  const read = await admin('get', path).expect(200);
  assert.deepEqual(read.body.category, category);

  await admin('post', categories).send({ name: 'Test Accessories' }).expect(409);
  await admin('post', categories).send({ name: ' ' }).expect(400);
  await admin('post', categories).send({ name: 'New', id: 100 }).expect(400);
  await admin('get', `${categories}/2147483648`).expect(400);
  await admin('patch', path).send({ name: 'Storage' }).expect(409);
  const updated = await admin('patch', path).send({ name: 'Test Cables' }).expect(200);
  assert.equal(updated.body.category.name, 'Test Cables');
  await admin('delete', path).expect(204);
  await admin('get', path).expect(404);
  await admin('patch', path).send({ name: 'Test Cables' }).expect(404);

  const seeded = list.body.categories.find(({ name }) => name === 'Storage');
  await admin('delete', `${categories}/${seeded.id}`).expect(409);
});

test('products read seed data, create zero stock, and support filtered lists and partial updates', async () => {
  const seed = await admin('get', products).expect(200);
  assert.equal(seed.body.products.length, 5);
  const keyboard = seed.body.products.find(({ sku }) => sku === 'KB-MECH-01');
  assert.equal(keyboard.unitPrice, '1490.00');

  const category = await createCategory('Test Hubs');
  const fields = productFields(category.id, '  hub-test-01 ');
  const created = await admin('post', products).send(fields).expect(201);
  const product = created.body.product;
  const path = `${products}/${product.id}`;
  assert.equal(created.headers.location, path);
  assert.equal(product.sku, 'HUB-TEST-01');
  assert.equal(product.unitPrice, '1490.90');
  assert.equal(product.unitCost, '920.00');
  assert.equal(product.lowStockThreshold, 0);
  assert.equal(product.description, null);
  const { rows: stock } = await pool.query('SELECT quantity_on_hand FROM inventory WHERE product_id = $1', [product.id]);
  assert.deepEqual(stock, [{ quantity_on_hand: 0 }]);

  const second = await admin('post', products).send(productFields(category.id, 'HUB-TEST-02')).expect(201);
  const page = await admin('get', `${products}?categoryId=${category.id}&limit=1&offset=1`).expect(200);
  assert.deepEqual(page.body.products.map(({ id }) => id), [second.body.product.id]);
  const read = await admin('get', path).expect(200);
  assert.deepEqual(read.body.product, product);

  const update = await admin('patch', path).send({ sku: ' hub-test-renamed ', description: '  Four ports  ', lowStockThreshold: 5 }).expect(200);
  assert.equal(update.body.product.sku, 'HUB-TEST-RENAMED');
  assert.equal(update.body.product.description, 'Four ports');
  assert.equal(update.body.product.lowStockThreshold, 5);
  assert.equal(update.body.product.name, fields.name);
  assert.equal(update.body.product.unitPrice, product.unitPrice);
  const cleared = await admin('patch', path).send({ description: null, categoryId: keyboard.categoryId }).expect(200);
  assert.equal(cleared.body.product.description, null);
  assert.equal(cleared.body.product.categoryId, keyboard.categoryId);
});

test('products reject invalid fields, duplicate SKUs, and missing categories', async () => {
  const category = await createCategory('Test Validation');
  const fields = productFields(category.id, 'TEST-VALIDATION');
  for (const invalid of [
    { ...fields, unitPrice: '1.001' }, { ...fields, unitPrice: '10000000000.00' },
    { ...fields, unitCost: -1 }, { ...fields, categoryId: 0 }, { ...fields, leadTimeDays: 1.5 },
    { ...fields, sku: '   ' }, { ...fields, name: 'no\0null' },
    { ...fields, lowStockThreshold: 2147483648 }, { ...fields, quantityOnHand: 12 }, { name: 'Incomplete' },
  ]) {
    await admin('post', products).send(invalid).expect(400);
  }
  await admin('get', `${products}?limit=101`).expect(400);
  await admin('get', `${products}?categoryId=1&categoryId=2`).expect(400);
  await admin('get', `${products}?offset=-1`).expect(400);
  await admin('get', `${products}/1.2`).expect(400);
  await admin('get', `${products}/2147483647`).expect(404);
  await admin('post', products).send({ ...fields, categoryId: 2147483647 }).expect(422);
  const created = await admin('post', products).send(fields).expect(201);
  const path = `${products}/${created.body.product.id}`;
  await admin('post', products).send({ ...fields, sku: ' test-validation ' }).expect(409);
  await admin('patch', path).send({ sku: 'kb-mech-01' }).expect(409);
  await admin('patch', path).send({ categoryId: 2147483647 }).expect(422);
  await admin('patch', path).send({}).expect(400);
});

test('concurrent product creation reserves a SKU exactly once', async () => {
  const category = await createCategory('Test Concurrent Writes');
  const fields = productFields(category.id, 'TEST-CONCURRENT');
  const results = await Promise.all([
    admin('post', products).send(fields),
    admin('post', products).send(fields),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
  const { rows } = await pool.query(
    'SELECT quantity_on_hand FROM products JOIN inventory ON inventory.product_id = products.id WHERE sku = $1',
    [fields.sku],
  );
  assert.deepEqual(rows, [{ quantity_on_hand: 0 }]);
});

test('an inventory insert failure rolls back the product insert', async () => {
  const category = await createCategory('Test Rollback');
  const fields = productFields(category.id, 'TEST-ROLLBACK');
  await pool.query('ALTER TABLE inventory ADD CONSTRAINT test_reject_zero CHECK (quantity_on_hand <> 0) NOT VALID');
  try {
    await admin('post', products).send(fields).expect(500, { error: 'Internal Server Error' });
    const { rowCount } = await pool.query('SELECT id FROM products WHERE sku = $1', [fields.sku]);
    assert.equal(rowCount, 0);
  } finally {
    await pool.query('ALTER TABLE inventory DROP CONSTRAINT test_reject_zero');
  }
  await admin('post', products).send(fields).expect(201);
});

test('product deletion preserves stock and sales history and keeps SKUs reserved', async () => {
  const seed = await admin('get', products).expect(200);
  const keyboard = seed.body.products.find(({ sku }) => sku === 'KB-MECH-01');
  const category = await createCategory('Test Inactive Products');
  const path = `${products}/${keyboard.id}`;
  await admin('patch', path).send({ categoryId: category.id }).expect(200);

  const readHistory = async () => (await pool.query(
    `SELECT quantity_on_hand,
       (SELECT COUNT(*)::integer FROM sale_items WHERE product_id = $1) AS sales,
       (SELECT COUNT(*)::integer FROM stock_movements WHERE product_id = $1) AS movements
     FROM inventory WHERE product_id = $1`,
    [keyboard.id],
  )).rows[0];
  const history = await readHistory();
  assert.ok(history.quantity_on_hand > 0 && history.sales > 0 && history.movements > 0);

  await admin('delete', path).expect(204);
  await admin('get', path).expect(404);
  await admin('patch', path).send({ name: 'Inactive keyboard' }).expect(404);
  await admin('delete', path).expect(404);
  await admin('get', `${products}?categoryId=${category.id}`).expect(200, { products: [] });
  await admin('post', products).send(productFields(category.id, keyboard.sku)).expect(409);
  await admin('delete', `${categories}/${category.id}`).expect(409);
  assert.deepEqual(await readHistory(), history);
});

test('product search combines literal name and SKU matching with category, sort and pagination', async () => {
  const group = await createCategory('Search Fixtures');
  const other = await createCategory('Other Search Fixtures');
  const matchingName = 'Adapter_Pro 100%';
  async function add(categoryId, sku, name, unitPrice) {
    const { body } = await admin('post', products)
      .send({ ...productFields(categoryId, sku), name, unitPrice }).expect(201);
    return body.product.id;
  }
  const first = await add(group.id, 'FIND-C', matchingName, '100.00');
  const second = await add(group.id, 'FIND-B', matchingName.toLowerCase(), '9.90');
  await add(group.id, 'FIND-D', 'AdapterXPro 100X', '1.00');
  await add(other.id, 'FIND-E', matchingName, '2.00');
  const archived = await add(group.id, 'FIND-F', matchingName, '3.00');
  await admin('delete', `${products}/${archived}`).expect(204);

  async function ids(query) {
    const { body } = await admin('get', products).query(query).expect(200);
    return body.products.map(({ id }) => id);
  }
  const filter = { search: '  adapter_pro 100%  ', categoryId: group.id };
  assert.deepEqual(await ids(filter), [first, second]);
  assert.deepEqual(await ids({ ...filter, sortBy: 'name', sortDir: 'desc', limit: 1 }), [first]);
  assert.deepEqual(await ids({ ...filter, sortBy: 'name', sortDir: 'desc', limit: 1, offset: 1 }), [second]);
  assert.deepEqual(await ids({ ...filter, sortBy: 'unitPrice' }), [second, first]);
  assert.deepEqual(await ids({ ...filter, sortBy: 'sku', sortDir: 'desc' }), [first, second]);
  await pool.query('UPDATE products SET created_at = CURRENT_TIMESTAMP - interval \'1 day\' WHERE id = $1', [second]);
  assert.deepEqual(await ids({ ...filter, sortBy: 'createdAt', sortDir: 'desc' }), [first, second]);
  assert.deepEqual(await ids({ search: 'find-b' }), [second]);
  assert.deepEqual(await ids({ search: 'No matching product' }), []);
});

test('product listing rejects invalid search and sort values', async () => {
  for (const query of [
    'search=one&search=two', 'search=%00', `search=${'x'.repeat(161)}`,
    'sortBy=quantityOnHand', 'sortBy=constructor', 'sortBy=name&sortBy=sku',
    'sortDir=up', 'sortDir=asc&sortDir=desc',
  ]) {
    await admin('get', `${products}?${query}`).expect(400);
  }
});
