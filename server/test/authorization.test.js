import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestApi } from '../test-support/database.js';

let fixture;
const accounts = {};

before(async () => {
  fixture = await createTestApi();
  const { api, pool, password } = fixture;
  accounts.admin = { token: fixture.token };
  for (const role of ['manager', 'staff']) {
    const email = `${role}@example.test`;
    const { rows: [account] } = await pool.query(
      `INSERT INTO users (email, password_hash, role)
       SELECT $1, password_hash, $2 FROM users WHERE email = $3 RETURNING id`,
      [email, role, fixture.email],
    );
    const { body } = await api.post('/api/auth/login').send({ email, password }).expect(200);
    accounts[role] = { ...account, email, token: body.token };
  }
});

after(async () => {
  await fixture?.close();
});

function request(role, method, path) {
  return fixture.api[method](`/api${path}`).set('Authorization', `Bearer ${accounts[role].token}`);
}

function assertNoFinancialDetails(value) {
  assert.doesNotMatch(JSON.stringify(value), /"(unitCost|cost|totalCost|grossProfit)":/);
}

test('all roles can read the catalog and stock history, with costs restricted to management', async () => {
  for (const role of ['admin', 'manager', 'staff']) {
    const { body } = await request(role, 'get', '/auth/me').expect(200);
    assert.equal(body.user.role, role);
    const { body: { products } } = await request(role, 'get', '/products?limit=1').expect(200);
    const { body: { product } } = await request(role, 'get', `/products/${products[0].id}`).expect(200);
    assert.deepEqual(product, products[0]);
    assert.equal(Object.hasOwn(product, 'unitCost'), role !== 'staff');
    for (const path of ['/categories', '/categories/1', '/inventory', '/inventory/1', '/inventory/1/movements']) {
      const result = await request(role, 'get', path).expect(200);
      assertNoFinancialDetails(result.body);
    }
  }
});

test('Staff cannot change catalog entries, issue stock or access forecasting and reorder APIs', async () => {
  const denied = [
    ['post', '/products'], ['patch', '/products/1'], ['delete', '/products/1'],
    ['post', '/categories'], ['patch', '/categories/1'], ['delete', '/categories/1'],
    ['post', '/inventory/1/stock-out'], ['post', '/forecasts/1'], ['get', '/forecasts/1'],
    ['get', '/forecasts/1/history'], ['get', '/reorder-recommendations/1'],
  ];
  for (const [method, path] of denied) {
    const result = await request('staff', method, path).set('X-Role', 'admin').expect(403);
    assert.deepEqual(result.body, { error: 'Forbidden' });
  }
  const { body: { inventory } } = await request('staff', 'get', '/inventory/1').expect(200);
  const { body: { movement } } = await request('staff', 'post', '/inventory/1/stock-in')
    .send({ quantity: 2 }).expect(201);
  assert.equal(movement.createdBy, accounts.staff.id);
  assert.equal(movement.balanceBefore, inventory.quantityOnHand);
  assert.equal(movement.balanceAfter, inventory.quantityOnHand + 2);
});

test('Manager can manage products and categories, issue stock and access planning APIs', async () => {
  const manager = (method, path) => request('manager', method, path);
  const { body: { category } } = await manager('post', '/categories').send({ name: 'Manager catalog' }).expect(201);
  const categoryPath = `/categories/${category.id}`;
  await manager('patch', categoryPath).send({ name: 'Updated catalog' }).expect(200);
  await manager('delete', categoryPath).expect(204);
  const { body: { product } } = await manager('post', '/products').send({
    categoryId: 1, sku: 'MANAGER-1', name: 'Manager product',
    unitPrice: '10.00', unitCost: '7.00', leadTimeDays: 3,
  }).expect(201);
  const productPath = `/products/${product.id}`;
  await manager('patch', productPath).send({ unitCost: '8.00' }).expect(200);
  await manager('delete', productPath).expect(204);
  await manager('post', '/inventory/1/stock-out').send({ quantity: 1 }).expect(201);
  await manager('get', '/forecasts/1').expect(200);
  await manager('get', '/forecasts/1/history').expect(200);
  await manager('get', '/reorder-recommendations/1').expect(200);
});

test('Staff sees only personal sales before pagination, including keyed retries and dashboard totals', async () => {
  const payload = { items: [{ productId: 1, quantity: 1 }] };
  const sell = (role, key) => request(role, 'post', '/sales').set('Idempotency-Key', key)
    .send(payload).expect(201);
  const first = await sell('staff', 'first');
  const retry = await sell('staff', 'first');
  assert.deepEqual(retry.body, first.body);
  assert.equal(retry.headers.location, first.headers.location);
  assertNoFinancialDetails(first.body);
  assert.equal(first.body.sale.createdBy, accounts.staff.id);
  const other = await sell('manager', 'first');
  const second = await sell('staff', 'second');
  const last = await sell('admin', 'last');
  assertNoFinancialDetails(second.body);
  const { body: { sales } } = await request('staff', 'get', '/sales?limit=1&offset=1').expect(200);
  assert.deepEqual(sales.map(({ id }) => id), [first.body.sale.id]);
  assertNoFinancialDetails(sales);
  const detail = await request('staff', 'get', first.headers.location.slice(4)).expect(200);
  assert.deepEqual(detail.body, first.body);
  for (const id of [1, other.body.sale.id, last.body.sale.id]) {
    await request('staff', 'get', `/sales/${id}`).expect(404);
  }
  for (const role of ['manager', 'admin']) {
    const { body: history } = await request(role, 'get', '/sales').expect(200);
    assert.ok(history.sales.some(({ id }) => id === first.body.sale.id));
    assert.ok(history.sales.some(({ createdBy }) => createdBy === null));
    const { body: { sale } } = await request(role, 'get', `/sales/${first.body.sale.id}`).expect(200);
    assert.equal(sale.totalCost, sale.items[0].unitCost);
    assert.ok(sale.grossProfit);
    const { body: { summary } } = await request(role, 'get', '/dashboard').expect(200);
    assert.ok(summary.cost);
    assert.ok(summary.grossProfit);
  }
  const { body: dashboard } = await request('staff', 'get', '/dashboard').expect(200);
  assertNoFinancialDetails(dashboard);
  assert.equal(dashboard.summary.saleCount, 2);
  assert.equal(dashboard.summary.unitsSold, '2');
  assert.equal(dashboard.summary.activeProductCount, 5);
  assert.equal(dashboard.dailySales.reduce((sum, day) => sum + day.saleCount, 0), 2);
  assert.equal(dashboard.topProducts[0].unitsSold, '2');
  const historical = await request('staff', 'get', '/dashboard?startDate=2026-11-01&endDate=2026-11-04').expect(200);
  assert.equal(historical.body.summary.saleCount, 0);
  assertNoFinancialDetails(historical.body);
});

test('existing tokens follow the latest role and disabled accounts cannot log in or access APIs', async () => {
  const { id, email } = accounts.manager;
  await fixture.pool.query("UPDATE users SET role = 'staff' WHERE id = $1", [id]);
  const profile = await request('manager', 'get', '/auth/me').expect(200);
  assert.equal(profile.body.user.role, 'staff');
  await request('manager', 'post', '/inventory/1/stock-out').send({ quantity: 1 }).expect(403);
  const detail = await request('manager', 'get', '/products/1').expect(200);
  assertNoFinancialDetails(detail.body);
  const retry = await request('manager', 'post', '/sales').set('Idempotency-Key', 'first')
    .send({ items: [{ productId: 1, quantity: 1 }] }).expect(201);
  assertNoFinancialDetails(retry.body);
  assert.equal(retry.body.sale.createdBy, id);
  await fixture.pool.query('UPDATE users SET is_active = false WHERE id = $1', [id]);
  const login = await fixture.api.post('/api/auth/login').send({ email, password: fixture.password }).expect(401);
  assert.deepEqual(login.body, { error: 'Invalid email or password' });
  for (const path of ['/auth/me', '/sales', '/dashboard', '/products', '/inventory', '/forecasts/1']) {
    await request('manager', 'get', path).expect(401);
  }
});
