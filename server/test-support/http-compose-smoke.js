import assert from 'node:assert/strict';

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
  return (await response(frontend, path, status, {
    ...options,
    headers: { Authorization: 'Bearer ' + token, ...options.headers },
  })).json();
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

const product = products.find(({ sku }) => sku === fixture.sku);
assert.ok(product, 'Expected the seeded product');
const inventoryPath = '/api/inventory/' + product.id;
const { inventory: before } = await admin(inventoryPath);
assert.ok(before.quantityOnHand > 0);
const { sale } = await admin('/api/sales', 201, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ items: [{ productId: product.id, quantity: 1 }] }),
});
assert.equal(sale.items[0].quantity, 1);
const { inventory: after } = await admin(inventoryPath);
assert.equal(after.quantityOnHand, before.quantityOnHand - 1);
const { movements } = await admin(inventoryPath + '/movements?limit=1');
assert.equal(movements[0].saleId, sale.id);
assert.equal(movements[0].balanceAfter, after.quantityOnHand);
console.log('Proxied sale, inventory update and stock movement passed.');

if (mode === 'demo') {
  const { forecast } = await admin('/api/forecasts/' + product.id, 201, { method: 'POST' });
  assert.equal(forecast.predictions.length, 7);
  assert.notEqual(forecast.mae, null);
  assert.notEqual(forecast.rmse, null);
  const { recommendation } = await admin('/api/reorder-recommendations/' + product.id);
  assert.equal(recommendation.status, 'available');
  assert.equal(recommendation.quantityOnHand, after.quantityOnHand);
  console.log('Demo forecast generation and reorder recommendation through the frontend proxy passed.');
}
