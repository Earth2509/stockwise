import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestApi } from '../test-support/database.js';

const basePath = '/api/reorder-recommendations';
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

async function recommendation(productId) {
  const { body, headers } = await admin('get', `${basePath}/${productId}`).expect(200);
  assert.equal(headers['cache-control'], 'no-store');
  return body.recommendation;
}

async function setProduct(productId, leadTimeDays, quantityOnHand) {
  await fixture.pool.query('UPDATE products SET lead_time_days = $2 WHERE id = $1', [productId, leadTimeDays]);
  await fixture.pool.query('UPDATE inventory SET quantity_on_hand = $2 WHERE product_id = $1', [productId, quantityOnHand]);
}

async function saveForecast(productId, quantities, { daysAgo = 0, seconds = 0, model = 'seasonal_naive' } = {}) {
  await fixture.pool.query(
    `WITH run_date AS (
       SELECT (statement_timestamp() AT TIME ZONE 'Asia/Bangkok')::date - $3::integer AS day
     )
     INSERT INTO forecasts (product_id, run_at, forecast_date, predicted_quantity, model_name)
     SELECT $1, (day::timestamp AT TIME ZONE 'Asia/Bangkok') + $4::integer * interval '1 second',
       day + point.ordinality::integer, point.quantity, $5
     FROM run_date CROSS JOIN unnest($2::numeric[]) WITH ORDINALITY AS point(quantity, ordinality)`,
    [productId, quantities, daysAgo, seconds, model],
  );
}

async function createProduct(sku) {
  const { body } = await admin('post', '/api/products').send({
    categoryId: 1, sku, name: sku, unitPrice: '10.00', unitCost: '7.00', leadTimeDays: 3,
  }).expect(201);
  return body.product.id;
}

function assertUnavailable(result, status) {
  assert.equal(result.status, status);
  for (const field of [
    'forecastDemand7Days', 'averageDailyDemand', 'leadTimeDemand', 'safetyStock', 'reorderPoint',
    'targetStock', 'shouldReorder', 'recommendedOrderQuantity',
  ]) {
    assert.equal(result[field], null, field);
  }
}

test('reorder API requires Admin and validates active product IDs', async () => {
  await fixture.api.get(`${basePath}/1`).expect(401);
  await fixture.api.get(`${basePath}/1`).set('Authorization', 'Bearer invalid').expect(401);
  for (const id of ['0', '-1', 'abc', '1.5', '2147483648']) {
    await admin('get', `${basePath}/${id}`).expect(400);
  }
  await admin('get', `${basePath}/999999`).expect(404);
  const archivedId = await createProduct('ARCHIVED-REORDER');
  await fixture.pool.query('UPDATE products SET deleted_at = now() WHERE id = $1', [archivedId]);
  await admin('get', `${basePath}/${archivedId}`).expect(404);
});

test('returns unavailable guidance for new products without forecasts and missing inventory', async () => {
  const newId = await createProduct('NEW-REORDER');
  const missing = await recommendation(newId);
  assertUnavailable(missing, 'forecast_required');
  assert.equal(missing.forecastRunAt, null);
  assert.equal(missing.quantityOnHand, 0);
  assert.equal(missing.leadTimeDays, 3);

  await fixture.pool.query('DELETE FROM inventory WHERE product_id = $1', [newId]);
  assertUnavailable(await recommendation(newId), 'inventory_unavailable');
});

test('calculates lead-time demand, safety stock and order quantity at the reorder point', async () => {
  await setProduct(1, 3, 14);
  await saveForecast(1, [1, 2, 3, 4, 5, 6, 7]);
  const result = await recommendation(1);
  assert.equal(result.status, 'available');
  assert.equal(result.productId, 1);
  assert.equal(result.quantityOnHand, 14);
  assert.equal(result.leadTimeDays, 3);
  assert.equal(result.modelName, 'seasonal_naive');
  assert.equal(result.safetyStockDays, 2);
  assert.equal(result.reviewPeriodDays, 7);
  assert.equal(result.forecastDemand7Days, '28.000');
  assert.equal(result.averageDailyDemand, '4.000');
  assert.equal(result.leadTimeDemand, '6.000');
  assert.equal(result.safetyStock, '8');
  assert.equal(result.reorderPoint, '14');
  assert.equal(result.targetStock, '48');
  assert.equal(result.shouldReorder, true);
  assert.equal(result.recommendedOrderQuantity, '34');
});

test('stock changes are reflected without regenerating forecasts, with no order above the reorder point', async () => {
  const original = await recommendation(1);
  await admin('post', '/api/inventory/1/stock-in').send({ quantity: 1 }).expect(201);
  const sufficient = await recommendation(1);
  assert.equal(sufficient.quantityOnHand, 15);
  assert.equal(sufficient.forecastRunAt, original.forecastRunAt);
  assert.equal(sufficient.shouldReorder, false);
  assert.equal(sufficient.recommendedOrderQuantity, '0');

  await admin('post', '/api/inventory/1/stock-out').send({ quantity: 15 }).expect(201);
  const depleted = await recommendation(1);
  assert.equal(depleted.quantityOnHand, 0);
  assert.equal(depleted.reorderPoint, '14');
  assert.equal(depleted.shouldReorder, true);
  assert.equal(depleted.recommendedOrderQuantity, '48');
});

test('uses the latest forecast run and rounds fractional demand only at the inventory decision', async () => {
  await saveForecast(1, ['0.100', '0.200', '0.300', '0.400', '0.500', '0.600', '0.700'], { seconds: 1, model: 'moving_average' });
  await setProduct(1, 3, 2);
  const result = await recommendation(1);
  assert.equal(result.modelName, 'moving_average');
  assert.equal(result.forecastDemand7Days, '2.800');
  assert.equal(result.averageDailyDemand, '0.400');
  assert.equal(result.leadTimeDemand, '0.600');
  assert.equal(result.safetyStock, '1');
  assert.equal(result.reorderPoint, '2');
  assert.equal(result.targetStock, '5');
  assert.equal(result.recommendedOrderQuantity, '3');
});

test('handles zero lead time and extends the seven-day mean beyond the forecast horizon', async () => {
  await setProduct(2, 0, 0);
  await saveForecast(2, [1, 2, 3, 4, 5, 6, 7]);
  const immediate = await recommendation(2);
  assert.equal(immediate.leadTimeDemand, '0.000');
  assert.equal(immediate.safetyStock, '8');
  assert.equal(immediate.reorderPoint, '8');
  assert.equal(immediate.targetStock, '36');
  assert.equal(immediate.recommendedOrderQuantity, '36');

  await setProduct(2, 10, 3);
  const extended = await recommendation(2);
  assert.equal(extended.leadTimeDemand, '40.000');
  assert.equal(extended.reorderPoint, '48');
  assert.equal(extended.targetStock, '76');
  assert.equal(extended.recommendedOrderQuantity, '73');

  // At the exact seven-day horizon the full forecast is used as lead-time demand.
  await setProduct(2, 7, 3);
  const sevenDays = await recommendation(2);
  assert.equal(sevenDays.leadTimeDemand, '28.000');
  assert.equal(sevenDays.reorderPoint, '36');
  assert.equal(sevenDays.targetStock, '64');

  await saveForecast(2, [1, 0, 0, 0, 0, 0, 0], { seconds: 1 });
  await setProduct(2, 8, 3);
  const repeatingMean = await recommendation(2);
  assert.equal(repeatingMean.averageDailyDemand, '0.143');
  assert.equal(repeatingMean.leadTimeDemand, '1.143');
  assert.equal(repeatingMean.reorderPoint, '3');
  assert.equal(repeatingMean.targetStock, '4');
  assert.equal(repeatingMean.recommendedOrderQuantity, '1');
});

test('zero demand and zero stock do not produce a positive order', async () => {
  await setProduct(3, 5, 0);
  await saveForecast(3, Array(7).fill(0), { model: 'moving_average' });
  const result = await recommendation(3);
  assert.equal(result.status, 'available');
  assert.equal(result.forecastDemand7Days, '0.000');
  assert.equal(result.reorderPoint, '0');
  assert.equal(result.targetStock, '0');
  assert.equal(result.shouldReorder, false);
  assert.equal(result.recommendedOrderQuantity, '0');
});

test('declines stale and incomplete forecasts instead of presenting misleading quantities', async () => {
  await saveForecast(4, [1, 2, 3, 4, 5, 6, 7], { daysAgo: 1 });
  const stale = await recommendation(4);
  assertUnavailable(stale, 'forecast_stale');
  assert.ok(stale.forecastRunAt);

  await saveForecast(4, [1, 2, 3, 4, 5, 6]);
  const incomplete = await recommendation(4);
  assertUnavailable(incomplete, 'forecast_incomplete');
  assert.ok(incomplete.forecastRunAt);
});

test('keeps large quantities exact and never changes inventory or forecast rows', async () => {
  const leadTime = 2_147_483_647;
  await setProduct(5, leadTime, 2_147_483_647);
  await saveForecast(5, Array(7).fill('999999999.999'));
  const result = await recommendation(5);
  const dailyMilliUnits = 999_999_999_999n;
  const expectedSafetyStock = 2_000_000_000n;
  const leadTimeDemandMilliUnits = dailyMilliUnits * BigInt(leadTime);
  const targetDemandMilliUnits = dailyMilliUnits * BigInt(leadTime + 7);
  const expectedReorderPoint = (leadTimeDemandMilliUnits + 999n) / 1000n + expectedSafetyStock;
  const expectedTargetStock = (targetDemandMilliUnits + 999n) / 1000n + expectedSafetyStock;
  assert.equal(result.status, 'available');
  assert.equal(result.forecastDemand7Days, '6999999999.993');
  assert.equal(result.reorderPoint, expectedReorderPoint.toString());
  assert.equal(result.targetStock, expectedTargetStock.toString());
  assert.equal(result.recommendedOrderQuantity, (expectedTargetStock - BigInt(result.quantityOnHand)).toString());
  assert.equal(result.shouldReorder, true);

  const { rows: [inventory] } = await fixture.pool.query('SELECT quantity_on_hand FROM inventory WHERE product_id = 5');
  assert.equal(inventory.quantity_on_hand, 2_147_483_647);
  const { rows: [forecasts] } = await fixture.pool.query('SELECT count(*)::int AS count FROM forecasts WHERE product_id = 5');
  assert.equal(forecasts.count, 7);
});
