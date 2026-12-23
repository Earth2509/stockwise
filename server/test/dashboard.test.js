import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestApi } from '../test-support/database.js';

const dashboardPath = '/api/dashboard';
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

async function dashboard(startDate, endDate) {
  const path = startDate === undefined ? dashboardPath : `${dashboardPath}?startDate=${startDate}&endDate=${endDate}`;
  const { body } = await admin('get', path).expect(200);
  return body;
}

function day(date, saleCount = 0, unitsSold = '0', revenue = '0.00', cost = '0.00', grossProfit = '0.00') {
  return { date, saleCount, unitsSold, revenue, cost, grossProfit };
}

async function createProduct(sku, stock = 0) {
  const categories = await admin('get', '/api/categories').expect(200);
  const { body } = await admin('post', '/api/products').send({
    categoryId: categories.body.categories[0].id,
    sku, name: sku, unitPrice: '19.90', unitCost: '10.25', leadTimeDays: 1, lowStockThreshold: 2,
  }).expect(201);
  const { id } = body.product;
  if (stock > 0) {
    await admin('post', `/api/inventory/${id}/stock-in`).send({ quantity: stock }).expect(201);
  }
  return id;
}

async function insertHistoricalSale(saleNumber, soldAt, productIds, quantity, unitPrice, unitCost) {
  const { pool } = fixture;
  const { rows: [sale] } = await pool.query(
    'INSERT INTO sales (sale_number, sold_at) VALUES ($1, $2) RETURNING id',
    [saleNumber, soldAt],
  );
  await pool.query(
    `INSERT INTO sale_items (sale_id, product_id, product_name, product_sku, quantity, unit_price, unit_cost)
     SELECT $1, p.id, p.name, p.sku, $3, $4, $5 FROM products p
     JOIN unnest($2::integer[]) AS ids(product_id) ON ids.product_id = p.id`,
    [sale.id, productIds, quantity, unitPrice, unitCost],
  );
}

test('dashboard requires a valid Admin token', async () => {
  await fixture.api.get(dashboardPath).expect(401);
  await fixture.api.get(dashboardPath).set('Authorization', 'Bearer invalid').expect(401);
});

test('dashboard returns accurate seeded sales totals, daily trends, top products, and current inventory', async () => {
  const result = await dashboard('2026-11-01', '2026-11-06');
  assert.deepEqual(result.period, { startDate: '2026-11-01', endDate: '2026-11-06', timeZone: 'Asia/Bangkok' });
  assert.deepEqual(result.summary, {
    saleCount: 4, unitsSold: '15', revenue: '23270.00', cost: '16880.00', grossProfit: '6390.00',
    activeProductCount: 5, lowStockCount: 2, outOfStockCount: 0,
  });
  assert.deepEqual(result.dailySales, [
    day('2026-11-01', 1, '3', '2690.00', '1800.00', '890.00'),
    day('2026-11-02', 1, '3', '6470.00', '4830.00', '1640.00'),
    day('2026-11-03', 1, '4', '4260.00', '2870.00', '1390.00'),
    day('2026-11-04', 1, '5', '9850.00', '7380.00', '2470.00'),
    day('2026-11-05'),
    day('2026-11-06'),
  ]);
  assert.deepEqual(result.topProducts.map(({ sku, unitsSold, revenue }) => [sku, unitsSold, revenue]), [
    ['SSD-NVME-1TB', '5', '11650.00'],
    ['KB-MECH-01', '3', '4370.00'],
    ['SSD-SATA-500GB', '3', '3570.00'],
    ['MS-WLS-01', '3', '1990.00'],
    ['RAM-DDR5-16GB', '1', '1690.00'],
  ]);
  assert.deepEqual(result.lowStockProducts.map(({ sku }) => sku).sort(), ['SSD-NVME-1TB', 'SSD-SATA-500GB']);
  assert.ok(result.lowStockProducts.every((item) => item.quantityOnHand === 3 && item.lowStockThreshold === 4));
});

test('dashboard defaults to seven Bangkok calendar days and fills days with no sales', async () => {
  const { rows: [beforeDate] } = await fixture.pool.query(
    `SELECT to_char((statement_timestamp() AT TIME ZONE 'Asia/Bangkok')::date, 'YYYY-MM-DD') AS today`,
  );
  const result = await dashboard();
  const { rows: [afterDate] } = await fixture.pool.query(
    `SELECT to_char((statement_timestamp() AT TIME ZONE 'Asia/Bangkok')::date, 'YYYY-MM-DD') AS today`,
  );
  assert.ok([beforeDate.today, afterDate.today].includes(result.period.endDate));
  assert.equal(result.period.timeZone, 'Asia/Bangkok');
  const start = new Date(`${result.period.endDate}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 6);
  assert.equal(result.period.startDate, start.toISOString().slice(0, 10));
  assert.equal(result.dailySales.length, 7);
  assert.equal(result.dailySales[0].date, result.period.startDate);
  assert.equal(result.dailySales.at(-1).date, result.period.endDate);

  const empty = await dashboard('2025-01-01', '2025-01-03');
  assert.deepEqual(empty.summary, {
    saleCount: 0, unitsSold: '0', revenue: '0.00', cost: '0.00', grossProfit: '0.00',
    activeProductCount: 5, lowStockCount: 2, outOfStockCount: 0,
  });
  assert.deepEqual(empty.dailySales, [day('2025-01-01'), day('2025-01-02'), day('2025-01-03')]);
  assert.deepEqual(empty.topProducts, []);
  assert.equal(empty.lowStockProducts.length, 2);
});

test('dashboard validates both dates and permits at most 366 calendar days', async () => {
  for (const query of [
    'startDate=2026-11-01',
    'endDate=2026-11-04',
    'startDate=2026-11-05&endDate=2026-11-01',
    'startDate=2026-02-29&endDate=2026-03-01',
    'startDate=2024-02-30&endDate=2024-03-01',
    'startDate=0000-01-01&endDate=0000-01-01',
    'startDate=2026-11-1&endDate=2026-11-04',
    'startDate=2026-11-01T00:00:00Z&endDate=2026-11-04',
    'startDate=2026-11-01&startDate=2026-11-02&endDate=2026-11-04',
    'startDate=2024-01-01&endDate=2025-01-01',
  ]) {
    await admin('get', `${dashboardPath}?${query}`).expect(400);
  }
  const leap = await dashboard('2024-01-01', '2024-12-31');
  assert.equal(leap.dailySales.length, 366);
  assert.equal(leap.dailySales[59].date, '2024-02-29');
});

test('Bangkok midnight boundaries are inclusive and exclude the next day, including negative profit', async () => {
  const { rows: [product] } = await fixture.pool.query('SELECT id FROM products WHERE sku = $1', ['MS-WLS-01']);
  const boundary = [
    ['DASH-BOUNDARY-1', '2026-12-01T16:59:59.999999Z', 1],
    ['DASH-BOUNDARY-2', '2026-12-01T17:00:00Z', 2],
    ['DASH-BOUNDARY-3', '2026-12-02T16:59:59.999999Z', 3],
    ['DASH-BOUNDARY-4', '2026-12-02T17:00:00Z', 4],
  ];
  for (const [saleNumber, soldAt, quantity] of boundary) {
    await insertHistoricalSale(saleNumber, soldAt, [product.id], quantity, '0.10', '0.20');
  }

  const result = await dashboard('2026-12-02', '2026-12-02');
  assert.equal(result.summary.saleCount, 2);
  assert.equal(result.summary.unitsSold, '5');
  assert.equal(result.summary.revenue, '0.50');
  assert.equal(result.summary.cost, '1.00');
  assert.equal(result.summary.grossProfit, '-0.50');
  assert.deepEqual(result.dailySales, [day('2026-12-02', 2, '5', '0.50', '1.00', '-0.50')]);
  assert.deepEqual(result.topProducts.map(({ productId, unitsSold, revenue }) => [productId, unitsSold, revenue]), [
    [product.id, '5', '0.50'],
  ]);

  const threeDays = await dashboard('2026-12-01', '2026-12-03');
  assert.equal(threeDays.summary.saleCount, 4);
  assert.deepEqual(threeDays.dailySales, [
    day('2026-12-01', 1, '1', '0.10', '0.20', '-0.10'),
    day('2026-12-02', 2, '5', '0.50', '1.00', '-0.50'),
    day('2026-12-03', 1, '4', '0.40', '0.80', '-0.40'),
  ]);
});

test('a completed sale updates dashboard totals and low-stock indicators', async () => {
  const productId = await createProduct('DASH-LIVE-SALE', 4);
  const { rows: [range] } = await fixture.pool.query(
    `SELECT to_char((statement_timestamp() AT TIME ZONE 'Asia/Bangkok')::date - 1, 'YYYY-MM-DD') AS start,
            to_char((statement_timestamp() AT TIME ZONE 'Asia/Bangkok')::date + 1, 'YYYY-MM-DD') AS finish`,
  );
  const before = await dashboard(range.start, range.finish);
  const { body } = await admin('post', '/api/sales').send({ items: [{ productId, quantity: 2 }] }).expect(201);
  const result = await dashboard(range.start, range.finish);
  assert.equal(result.summary.saleCount, before.summary.saleCount + 1);
  assert.equal(BigInt(result.summary.unitsSold), BigInt(before.summary.unitsSold) + 2n);

  for (const [field, amount] of [
    ['revenue', body.sale.totalAmount],
    ['cost', body.sale.totalCost],
    ['grossProfit', body.sale.grossProfit],
  ]) {
    assert.equal(BigInt(result.summary[field].replace('.', '')),
      BigInt(before.summary[field].replace('.', '')) + BigInt(amount.replace('.', '')));
  }

  assert.equal(result.summary.lowStockCount, before.summary.lowStockCount + 1);
  assert.equal(result.summary.outOfStockCount, before.summary.outOfStockCount);
  const low = result.lowStockProducts.find((item) => item.productId === productId);
  assert.equal(low.quantityOnHand, 2);
  assert.equal(low.lowStockThreshold, 2);
});

test('historical dashboard sales retain their snapshots when products are edited or archived', async () => {
  const before = await dashboard('2026-11-01', '2026-11-06');
  const archived = before.topProducts.find(({ sku }) => sku === 'SSD-NVME-1TB');
  await admin('patch', `/api/products/${archived.productId}`).send({
    unitPrice: '999.99', unitCost: '1.00',
  }).expect(200);
  await admin('delete', `/api/products/${archived.productId}`).expect(204);

  const result = await dashboard('2026-11-01', '2026-11-06');
  assert.deepEqual(result.dailySales, before.dailySales);
  assert.deepEqual(result.topProducts, before.topProducts);
  for (const field of ['saleCount', 'unitsSold', 'revenue', 'cost', 'grossProfit']) {
    assert.equal(result.summary[field], before.summary[field]);
  }
  assert.equal(result.summary.activeProductCount, before.summary.activeProductCount - 1);
  assert.equal(result.summary.lowStockCount, before.summary.lowStockCount - 1);
  assert.ok(result.lowStockProducts.every((item) => item.productId !== archived.productId));
});

test('dashboard limits previews while counting all active low and out-of-stock products', async () => {
  const before = await dashboard('2025-01-01', '2025-01-01');
  const productIds = [];
  for (let index = 0; index < 11; index++) {
    productIds.push(await createProduct(`DASH-LOW-${index}`));
  }
  const inactive = await createProduct('DASH-INACTIVE-LOW');
  await admin('delete', `/api/products/${inactive}`).expect(204);
  const missingBalance = await createProduct('DASH-MISSING-BALANCE');
  await fixture.pool.query('DELETE FROM inventory WHERE product_id = $1', [missingBalance]);

  const result = await dashboard('2025-01-01', '2025-01-01');
  assert.equal(result.summary.activeProductCount, before.summary.activeProductCount + 12);
  assert.equal(result.summary.lowStockCount, before.summary.lowStockCount + 11);
  assert.equal(result.summary.outOfStockCount, before.summary.outOfStockCount + 11);
  assert.deepEqual(result.lowStockProducts.map(({ productId }) => productId), productIds.slice(0, 10));
});

test('top products are limited to five with deterministic ties', async () => {
  const { rows: products } = await fixture.pool.query('SELECT id FROM products ORDER BY id LIMIT 6');
  const ids = products.map(({ id }) => id);
  assert.equal(ids.length, 6);
  await insertHistoricalSale('DASH-TOP-TIES', '2025-07-01T01:00:00Z', ids, 2, '1.00', '0.50');

  const result = await dashboard('2025-07-01', '2025-07-01');
  assert.equal(result.summary.saleCount, 1);
  assert.equal(result.summary.unitsSold, '12');
  assert.deepEqual(result.topProducts.map(({ productId }) => productId), ids.slice(0, 5));
  assert.ok(result.topProducts.every(({ unitsSold, revenue }) => unitsSold === '2' && revenue === '2.00'));
});
