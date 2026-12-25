import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, test } from 'node:test';
import { createTestApi } from '../test-support/database.js';

let fixture;
let mlServer;
let behavior = 'valid';
let calls = 0;

before(async () => {
  mlServer = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { productId, runDate } = JSON.parse(body);
    calls += 1;
    const predictions = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(`${runDate}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + index + 1);
      return { forecastDate: date.toISOString().slice(0, 10), predictedQuantity: `${index + 1}.000` };
    });
    const result = { productId, runDate, modelName: 'seasonal_naive', mae: '1.250', rmse: '2.500', predictions };
    if (behavior === 'unavailable' || behavior === 'insufficient') {
      response.writeHead(behavior === 'unavailable' ? 503 : 422);
      return response.end();
    }
    if (behavior === 'timeout') await delay(2500);
    if (behavior === 'wrong-date') predictions[0].forecastDate = runDate;
    if (behavior === 'wrong-product') result.productId += 1;
    if (behavior === 'invalid-quantity') predictions[6].predictedQuantity = '-1.000';
    if (behavior === 'malformed') return response.end('{');
    if (behavior === 'archive') {
      await fixture.pool.query('UPDATE products SET deleted_at = now() WHERE id = $1', [productId]);
    }
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(result));
  });
  await new Promise((resolve) => mlServer.listen(0, '127.0.0.1', resolve));
  process.env.ML_SERVICE_URL = `http://127.0.0.1:${mlServer.address().port}`;
  process.env.ML_SERVICE_TIMEOUT_MS = '2000';
  fixture = await createTestApi();
});

after(async () => {
  await fixture?.close();
  await new Promise((resolve) => mlServer?.close(resolve));
});

function admin(method, path) {
  return fixture.api[method](path).set('Authorization', `Bearer ${fixture.token}`);
}

async function rowCount(productId) {
  const { rows: [row] } = await fixture.pool.query('SELECT count(*)::int AS count FROM forecasts WHERE product_id = $1', [productId]);
  return row.count;
}

test('forecast routes require admin and validate product IDs and request body', async () => {
  await fixture.api.get('/api/forecasts/1').expect(401);
  await fixture.api.post('/api/forecasts/1').expect(401);
  await admin('get', '/api/forecasts/0').expect(400);
  await admin('post', '/api/forecasts/2147483648').expect(400);
  await admin('post', '/api/forecasts/1').send({ runDate: '2026-12-01' }).expect(400);
  await admin('get', '/api/forecasts/999999').expect(404);
  await admin('post', '/api/forecasts/999999').expect(404);
  assert.equal(calls, 0);
  const { body } = await admin('get', '/api/forecasts/1').expect(200);
  assert.deepEqual(body, { forecast: null });
});

test('forecast generation persists seven dates atomically and GET returns the latest run', async () => {
  const first = await admin('post', '/api/forecasts/1').expect(201);
  assert.equal(first.headers.location, '/api/forecasts/1');
  const forecast = first.body.forecast;
  assert.equal(forecast.productId, 1);
  assert.equal(forecast.modelName, 'seasonal_naive');
  assert.equal(forecast.mae, '1.250');
  assert.equal(forecast.rmse, '2.500');
  assert.equal(forecast.predictions.length, 7);
  assert.equal(await rowCount(1), 7);
  const { body } = await admin('get', '/api/forecasts/1').expect(200);
  assert.deepEqual(body, first.body);
  const second = await admin('post', '/api/forecasts/1').send({}).expect(201);
  assert.equal(await rowCount(1), 14);
  const latest = await admin('get', '/api/forecasts/1').expect(200);
  assert.deepEqual(latest.body, second.body);
});

test('a Manager can generate a forecast and retrieve its saved predictions', async () => {
  const email = 'forecast-manager@example.test';
  await fixture.pool.query(
    `INSERT INTO users (email, password_hash, role)
     SELECT $1, password_hash, 'manager' FROM users WHERE email = $2`, [email, fixture.email],
  );
  const { body: { token } } = await fixture.api.post('/api/auth/login')
    .send({ email, password: fixture.password }).expect(200);
  const { body } = await fixture.api.post('/api/forecasts/4').set('Authorization', `Bearer ${token}`).expect(201);
  assert.equal(body.forecast.predictions.length, 7);
  assert.equal(await rowCount(4), 7);
  const latest = await fixture.api.get('/api/forecasts/4').set('Authorization', `Bearer ${token}`).expect(200);
  assert.deepEqual(latest.body, body);
});

test('upstream errors and invalid forecast results leave previous forecasts intact', async () => {
  for (const [mode, status] of [
    ['unavailable', 503], ['insufficient', 422], ['wrong-date', 502],
    ['wrong-product', 502], ['invalid-quantity', 502], ['malformed', 502],
  ]) {
    behavior = mode;
    await admin('post', '/api/forecasts/1').expect(status);
    assert.equal(await rowCount(1), 14);
  }
  behavior = 'valid';
});

test('forecast service timeout returns 503 and preserves prior forecasts', async () => {
  behavior = 'timeout';
  try {
    await admin('post', '/api/forecasts/1').expect(503);
    assert.equal(await rowCount(1), 14);
  } finally {
    behavior = 'valid';
  }
});

test('database constraint failure rolls back every forecast point', async () => {
  await fixture.pool.query('ALTER TABLE forecasts ADD CONSTRAINT test_forecast_failure CHECK (product_id <> 2 OR predicted_quantity <> 7)');
  try {
    await admin('post', '/api/forecasts/2').expect(500);
    assert.equal(await rowCount(2), 0);
  } finally {
    await fixture.pool.query('ALTER TABLE forecasts DROP CONSTRAINT test_forecast_failure');
  }
});

test('archiving a product during forecast calculation prevents persistence', async () => {
  behavior = 'archive';
  try {
    await admin('post', '/api/forecasts/3').expect(404);
    assert.equal(await rowCount(3), 0);
    await admin('get', '/api/forecasts/3').expect(404);
  } finally {
    behavior = 'valid';
  }
});
