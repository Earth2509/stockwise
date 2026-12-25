import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import supertest from 'supertest';

// This script writes fixtures only to the disposable Compose test database.
if (process.env.STOCKWISE_COMPOSE_SMOKE !== '1' || process.env.POSTGRES_DB !== 'stockwise_ci') {
  throw new Error('Run this smoke check against the disposable stockwise_ci database.');
}

const phase = process.argv[2];
if (!['generate', 'outage'].includes(phase)) throw new Error('Choose generate or outage.');

const { app } = await import('../src/app.js');
const { pool } = await import('../src/db/pool.js');
const { config } = await import('../src/config.js');
const api = supertest(app);
const sku = 'CI-FORECAST-SMOKE';

async function authenticate() {
  const email = `compose-smoke-${randomBytes(8).toString('hex')}@example.test`;
  const password = randomBytes(24).toString('hex');
  await pool.query(`INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'admin')`, [
    email, await bcrypt.hash(password, 4),
  ]);
  const { body } = await api.post('/api/auth/login').send({ email, password }).expect(200);
  return (method, path) => api[method](path).set('Authorization', `Bearer ${body.token}`);
}

async function seedProduct() {
  const { rows: [product] } = await pool.query(
    `INSERT INTO products(category_id, sku, name, unit_price, unit_cost, lead_time_days, created_at)
     VALUES (1, $1, 'CI forecast smoke product', 10, 7, 3,
       ((statement_timestamp() AT TIME ZONE 'Asia/Bangkok')::date - 10)::timestamp AT TIME ZONE 'Asia/Bangkok')
     RETURNING id`,
    [sku],
  );
  await pool.query('INSERT INTO inventory(product_id, quantity_on_hand) VALUES($1, 10)', [product.id]);
  await pool.query(
    `WITH recorded AS (
       INSERT INTO sales(sale_number, sold_at)
       SELECT 'CI-FORECAST-' || day_number,
         (((statement_timestamp() AT TIME ZONE 'Asia/Bangkok')::date - day_number)::timestamp AT TIME ZONE 'Asia/Bangkok') + interval '12 hours'
       FROM generate_series(1, 7) AS day_number RETURNING id
     )
     INSERT INTO sale_items (sale_id, product_id, product_name, product_sku, quantity, unit_price, unit_cost)
     SELECT recorded.id, p.id, p.name, p.sku, 4, 10, 7
     FROM recorded CROSS JOIN products p WHERE p.id = $1`,
    [product.id],
  );
  return product.id;
}

async function assertSavedForecast(admin, productId) {
  const { body: { forecast } } = await admin('get', `/api/forecasts/${productId}`).expect(200);
  assert.equal(forecast.productId, productId);
  assert.equal(forecast.modelName, 'moving_average');
  assert.equal(forecast.predictions.length, 7);
  assert.ok(forecast.predictions.every((point) => point.predictedQuantity === '4.000'));

  const { body: { recommendation } } = await admin('get', `/api/reorder-recommendations/${productId}`).expect(200);
  assert.equal(recommendation.status, 'available');
  assert.equal(recommendation.reorderPoint, '20');
  assert.equal(recommendation.recommendedOrderQuantity, '38');
  assert.equal(recommendation.forecastRunAt, forecast.runAt);
  const { rows: [stored] } = await pool.query(
    `SELECT count(*)::integer AS count, count(DISTINCT run_at)::integer AS runs,
       min(forecast_date - (run_at AT TIME ZONE 'Asia/Bangkok')::date) AS first_day,
       max(forecast_date - (run_at AT TIME ZONE 'Asia/Bangkok')::date) AS last_day
     FROM forecasts WHERE product_id = $1`, [productId],
  );
  assert.deepEqual(stored, { count: 7, runs: 1, first_day: 1, last_day: 7 });
}

try {
  await api.get('/api/ready').expect(200);
  const admin = await authenticate();
  if (phase === 'generate') {
    for (const [path, status] of [['/health', 'ok'], ['/ready', 'ready']]) {
      const response = await fetch(new URL(path, config.mlServiceUrl), { signal: AbortSignal.timeout(5000) });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).status, status);
    }
    const productId = await seedProduct();
    await admin('post', `/api/forecasts/${productId}`).expect(201);
    const { body: { history } } = await admin('get', `/api/forecasts/${productId}/history`).expect(200);
    assert.equal(history.actuals.length, 10);
    assert.ok(history.actuals.slice(-7).every((day) => day.quantity === '4'));
    await assertSavedForecast(admin, productId);
    console.log('Forecast generation, API integration, demand history and recommendation smoke checks passed.');
  } else {
    const { rows: [product] } = await pool.query('SELECT id FROM products WHERE sku = $1', [sku]);
    assert.ok(product, 'Run the generate phase first.');
    await admin('post', `/api/forecasts/${product.id}`).expect(503);
    await assertSavedForecast(admin, product.id);
    console.log('Forecast service outage preserves the stored forecast and reorder recommendation.');
  }
} finally {
  await pool.end();
}
