import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const mode = process.env.STOCKWISE_HTTP_SMOKE_MODE;
const fixture = mode === 'demo'
  ? { database: 'stockwise_demo', products: 25, categories: 5, sku: 'DEMO-KB-MECH' }
  : { database: 'stockwise_ci', products: 5, categories: 3, sku: 'KB-MECH-01' };

if (!['regular', 'demo'].includes(mode) || process.env.POSTGRES_DB !== fixture.database) {
  throw new Error('Run the HTTP smoke test only against the disposable Compose test database.');
}

const frontend = new URL(process.env.STOCKWISE_HTTP_FRONTEND_URL);
const backend = new URL(process.env.STOCKWISE_HTTP_API_URL);
const password = process.env.STOCKWISE_HTTP_ADMIN_PASSWORD;
const email = 'compose-http-admin@example.test';

if (!password || frontend.hostname !== '127.0.0.1' || backend.hostname !== '127.0.0.1') {
  throw new Error('Provide disposable admin credentials and loopback HTTP endpoints.');
}

async function response(base, path, status, options = {}) {
  const result = await fetch(new URL(path, base), {
    ...options, redirect: 'error', signal: AbortSignal.timeout(45000),
  });
  assert.equal(result.status, status, path);
  return result;
}

const root = await response(frontend, '/', 200);
assert.match(root.headers.get('content-type') ?? '', /text\/html/);
const html = await root.text();
assert.match(html, /<title>StockWise<\/title>/);
const javascript = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
const stylesheet = html.match(/href="(\/assets\/[^"]+\.css)"/)?.[1];
assert.ok(javascript && stylesheet, 'Expected the built frontend assets');

for (const [path, contentType] of [[javascript, /javascript/], [stylesheet, /text\/css/]]) {
  const asset = await response(frontend, path, 200);
  assert.match(asset.headers.get('content-type') ?? '', contentType);
  await asset.arrayBuffer();
}
await response(frontend, '/assets/missing-smoke-test.js', 404);

const deepLink = await response(frontend, '/inventory/1/movements', 200);
assert.equal(await deepLink.text(), html, 'Client-side routes must receive the SPA entry page');
console.log('Production frontend HTML, assets and SPA deep-link fallback passed.');

const directReady = await response(backend, '/api/ready', 200);
const proxiedReady = await response(frontend, '/api/ready', 200);
assert.deepEqual(await proxiedReady.json(), await directReady.json());
const health = await response(frontend, '/api/health', 200);
assert.deepEqual(await health.json(), { status: 'ok' });
const missingApi = await response(frontend, '/api/missing-smoke-test', 404);
assert.deepEqual(await missingApi.json(), { error: 'Not Found' });
await response(frontend, '/api/products', 401);

const login = await response(frontend, '/api/auth/login', 200, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: frontend.origin },
  body: JSON.stringify({ email, password }),
});
assert.equal(login.headers.get('cache-control'), 'no-store');
assert.equal(login.headers.get('access-control-allow-origin'), frontend.origin);
const { token } = await login.json();
assert.ok(typeof token === 'string' && token.split('.').length === 3);

async function admin(path, status = 200, options = {}) {
  const result = await response(frontend, path, status, {
    ...options,
    headers: { Authorization: 'Bearer ' + token, ...options.headers },
  });
  if (status !== 204) return result.json();
}

const { user } = await admin('/api/auth/me');
assert.equal(user.email, email);
const { products } = await admin('/api/products?limit=50');
const { categories } = await admin('/api/categories');
assert.equal(products.length, fixture.products);
assert.equal(categories.length, fixture.categories);
const page = await admin('/api/products?limit=1&offset=1');
assert.deepEqual(page.products.map((product) => product.id), [products[1].id]);
const { summary } = await admin('/api/dashboard');
assert.equal(summary.activeProductCount, fixture.products);
console.log('Browser-facing API proxy, login, protected endpoints and query forwarding passed.');

function json(method, body, headers = {}) {
  return { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) };
}

const runId = randomUUID();
const { category } = await admin('/api/categories', 201, json('POST', { name: 'Integration ' + runId }));
const categoryPath = '/api/categories/' + category.id;
const categoryName = 'Updated integration ' + runId;
await admin(categoryPath, 200, json('PATCH', { name: categoryName }));
assert.equal((await admin(categoryPath)).category.name, categoryName);

const { product } = await admin('/api/products', 201, json('POST', {
  categoryId: category.id, name: 'Integration keyboard', sku: 'TEST-' + runId.toUpperCase(),
  unitPrice: '24.50', unitCost: '10.00', lowStockThreshold: 10, leadTimeDays: 2,
}));
const productPath = '/api/products/' + product.id;
const searchParams = new URLSearchParams({
  search: product.sku.toLowerCase(), categoryId: String(category.id),
  sortBy: 'unitPrice', sortDir: 'desc', limit: '1',
});
const { products: matches } = await admin('/api/products?' + searchParams);
assert.deepEqual(matches.map(({ id }) => id), [product.id]);
console.log('Category management, product creation, and filtered product search passed.');

const inventoryPath = '/api/inventory/' + product.id;
assert.equal((await admin(inventoryPath)).inventory.quantityOnHand, 0);
await admin(inventoryPath + '/stock-in', 201, json('POST', { quantity: 12 }));
await admin(inventoryPath + '/stock-out', 201, json('POST', { quantity: 2 }));
await admin(inventoryPath + '/stock-out', 409, json('POST', { quantity: 11 }));
const stockParams = new URLSearchParams({
  search: product.sku, lowStock: 'true', sortBy: 'quantityOnHand', sortDir: 'asc',
});
const { inventory: balances } = await admin('/api/inventory?' + stockParams);
assert.deepEqual(balances.map(({ productId, quantityOnHand }) => [productId, quantityOnHand]), [[product.id, 10]]);

const saleHeaders = { 'Idempotency-Key': runId };
const saleOptions = json('POST', { items: [{ productId: product.id, quantity: 2 }] }, saleHeaders);
const attempts = await Promise.all(Array.from({ length: 4 }, () => admin('/api/sales', 201, saleOptions)));
const { sale } = attempts[0];
for (const attempt of attempts) assert.deepEqual(attempt.sale, sale);
assert.equal(sale.items[0].quantity, 2);
await admin('/api/sales', 409, json('POST', { items: [{ productId: product.id, quantity: 3 }] }, saleHeaders));

const { inventory: after } = await admin(inventoryPath);
assert.equal(after.quantityOnHand, 8);
const { movements } = await admin(inventoryPath + '/movements?limit=10');
assert.deepEqual(movements.map(({ movementType, balanceAfter }) => [movementType, balanceAfter]), [
  ['SALE', 8], ['OUT', 10], ['IN', 12],
]);
assert.equal(movements[0].saleId, sale.id);
const { sales } = await admin('/api/sales?limit=20');
assert.equal(sales.filter(({ id }) => id === sale.id).length, 1);

await admin(productPath, 200, json('PATCH', { name: 'Renamed keyboard', sku: 'RENAMED-' + runId.toUpperCase() }));
await admin(productPath, 204, { method: 'DELETE' });
await admin(productPath, 404);
assert.deepEqual((await admin('/api/sales/' + sale.id)).sale, sale);
assert.deepEqual((await admin('/api/sales', 201, saleOptions)).sale, sale);
assert.equal(sale.items[0].name, product.name);
assert.equal(sale.items[0].sku, product.sku);
console.log('Manual stock movements, concurrent sale retries, and historical product snapshots passed.');

const saleDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date(sale.soldAt));
const dashboard = await admin('/api/dashboard?startDate=' + saleDate + '&endDate=' + saleDate);
const soldProduct = dashboard.topProducts.find(({ productId }) => productId === product.id);
assert.equal(soldProduct?.unitsSold, '2');
assert.equal(soldProduct?.revenue, '49.00');
assert.equal(dashboard.summary.activeProductCount, fixture.products);
console.log('Dashboard counted the sale once and excluded the archived product from active inventory.');

if (mode === 'demo') {
  const demandProduct = products.find(({ sku }) => sku === fixture.sku);
  assert.ok(demandProduct, 'Expected the seeded forecast product');
  const forecastPath = '/api/forecasts/' + demandProduct.id;
  const { history } = await admin(forecastPath + '/history');
  assert.equal(history.productId, demandProduct.id);
  assert.equal(history.actuals.length, 14);
  const { forecast } = await admin(forecastPath, 201, { method: 'POST' });
  assert.equal(forecast.predictions.length, 7);
  assert.notEqual(forecast.mae, null);
  assert.notEqual(forecast.rmse, null);
  assert.deepEqual((await admin(forecastPath)).forecast, forecast);
  const { recommendation } = await admin('/api/reorder-recommendations/' + demandProduct.id);
  const { inventory } = await admin('/api/inventory/' + demandProduct.id);
  assert.equal(recommendation.status, 'available');
  assert.equal(recommendation.quantityOnHand, inventory.quantityOnHand);
  console.log('Demo demand history, saved forecast, and reorder recommendation passed.');
}
