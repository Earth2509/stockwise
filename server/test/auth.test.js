import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { createTestApi } from '../test-support/database.js';

let fixture;
let secret;
let subject;
let config;

before(async () => {
  process.env.CORS_ORIGINS = 'http://127.0.0.1:5173,http://localhost:5173';
  fixture = await createTestApi();
  secret = process.env.JWT_SECRET;
  subject = jwt.decode(fixture.token).sub;
  ({ config } = await import('../src/config.js'));
});

after(async () => {
  await fixture?.close();
});

function sign(payload = {}, options = {}, signingKey = secret) {
  const jwtOptions = {
    algorithm: 'HS256', issuer: 'stockwise', audience: 'stockwise-admin',
    subject, expiresIn: 3600, ...options,
  };
  if (jwtOptions.expiresIn === undefined) delete jwtOptions.expiresIn;
  return jwt.sign(payload, signingKey, jwtOptions);
}

function profile(token) {
  const request = fixture.api.get('/api/auth/me');
  return token === undefined ? request : request.set('Authorization', `Bearer ${token}`);
}

test('login normalizes email, issues a bounded signed JWT, and returns only safe profile fields', async () => {
  const { body, headers } = await fixture.api.post('/api/auth/login').send({
    email: `  ${fixture.email.toUpperCase()}  `, password: fixture.password,
  }).expect(200);
  assert.deepEqual(Object.keys(body).sort(), ['expiresIn', 'token', 'tokenType']);
  assert.equal(body.tokenType, 'Bearer');
  assert.equal(body.expiresIn, 3600);
  assert.equal(headers['cache-control'], 'no-store');
  const decoded = jwt.verify(body.token, secret, {
    algorithms: ['HS256'], issuer: 'stockwise', audience: 'stockwise-admin',
  });
  assert.equal(decoded.sub, subject);
  assert.equal(decoded.exp - decoded.iat, 3600);
  const result = await profile(body.token).expect(200);
  assert.deepEqual(result.body, { user: { id: Number(subject), email: fixture.email, role: 'admin' } });
});

test('unknown accounts and wrong passwords return the same generic error, including SQL-like email input', async () => {
  const incorrect = await fixture.api.post('/api/auth/login')
    .send({ email: fixture.email, password: 'incorrect-password' }).expect(401);
  const unknown = await fixture.api.post('/api/auth/login')
    .send({ email: "someone'OR'1'='1@example.com", password: fixture.password }).expect(401);
  assert.deepEqual(incorrect.body, { error: 'Invalid email or password' });
  assert.deepEqual(unknown.body, incorrect.body);
  assert.equal(unknown.headers['cache-control'], 'no-store');
});

test('login rejects extra fields, control characters, oversized UTF-8 passwords and non-object inputs', async () => {
  for (const body of [
    { email: 'bad\0@example.com', password: fixture.password },
    { email: fixture.email, password: 'ก'.repeat(25) },
    { email: fixture.email, password: fixture.password, role: 'admin' },
    { email: fixture.email },
    [fixture.email, fixture.password],
  ]) {
    const response = await fixture.api.post('/api/auth/login').send(body).expect(400);
    assert.deepEqual(response.body, { error: 'A valid email and password are required' });
    assert.equal(response.headers['cache-control'], 'no-store');
  }
});

test('missing, malformed, tampered, unsigned, expired, future and incompatible JWTs are rejected', async () => {
  const now = Math.floor(Date.now() / 1000);
  const [header, payload, signature] = fixture.token.split('.');
  const tampered = `${header}.${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
  const unsigned = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${payload}.`;
  const invalid = [
    undefined,
    'not-a-token',
    tampered,
    unsigned,
    sign({}, {}, randomBytes(32).toString('hex')),
    sign({}, { algorithm: 'HS384' }),
    sign({}, { issuer: 'another-service' }),
    sign({}, { audience: 'another-audience' }),
    sign({}, { expiresIn: -1 }),
    sign({}, { notBefore: 60 }),
    sign({}, { expiresIn: undefined }),
    sign({}, { noTimestamp: true }),
    sign({ iat: now + 60 }),
    sign({}, { expiresIn: 3601 }),
    sign({}, { subject: '01' }),
    sign({}, { subject: '0x1' }),
    sign({}, { subject: '1e0' }),
    sign({}, { subject: '2147483648' }),
    sign({}, { subject: '999999' }),
  ];
  for (const token of invalid) {
    const response = await profile(token).expect(401);
    assert.deepEqual(response.body, { error: 'Unauthorized' });
    assert.equal(response.headers['www-authenticate'], 'Bearer');
    assert.equal(response.headers['cache-control'], 'no-store');
  }
  await fixture.api.get('/api/auth/me').set('Authorization', `Basic ${fixture.token}`).expect(401);
});

test('a deleted Admin and unavailable JWT configuration cannot authorize requests', async () => {
  const { rows: [admin] } = await fixture.pool.query(
    `INSERT INTO users (email, password_hash, role) SELECT $1, password_hash, 'admin' FROM users WHERE id = $2 RETURNING id`,
    ['deleted-test@example.com', Number(subject)],
  );
  const token = sign({}, { subject: String(admin.id) });
  await profile(token).expect(200);
  await fixture.pool.query('DELETE FROM users WHERE id = $1', [admin.id]);
  await profile(token).expect(401);

  const previous = config.jwtSecret;
  try {
    config.jwtSecret = undefined;
    await profile(fixture.token).expect(503);
    const response = await fixture.api.post('/api/auth/login')
      .send({ email: fixture.email, password: fixture.password }).expect(503);
    assert.equal(response.headers['cache-control'], 'no-store');
  } finally {
    config.jwtSecret = previous;
  }
});

test('all workspace API groups reject unauthenticated reads and writes', async () => {
  const requests = [
    ['get', '/api/categories'], ['post', '/api/categories'],
    ['get', '/api/products'], ['post', '/api/products'], ['patch', '/api/products/1'], ['delete', '/api/products/1'],
    ['get', '/api/inventory'], ['get', '/api/inventory/1/movements'],
    ['post', '/api/inventory/1/stock-in'], ['post', '/api/inventory/1/stock-out'],
    ['get', '/api/sales'], ['get', '/api/sales/1'], ['post', '/api/sales'],
    ['get', '/api/dashboard'], ['get', '/api/forecasts/1'], ['get', '/api/forecasts/1/history'],
    ['post', '/api/forecasts/1'], ['get', '/api/reorder-recommendations/1'],
  ];
  for (const [method, path] of requests) {
    const response = await fixture.api[method](path).expect(401);
    assert.equal(response.headers['cache-control'], 'no-store', path);
  }
});

test('security headers, origin allowlist, and JSON body size and syntax handling are applied before routes', async () => {
  const allowed = await fixture.api.get('/api/health').set('Origin', 'http://127.0.0.1:5173').expect(200);
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://127.0.0.1:5173');
  assert.equal(allowed.headers['x-content-type-options'], 'nosniff');
  assert.equal(allowed.headers['x-powered-by'], undefined);
  assert.ok(allowed.headers['content-security-policy']);
  assert.equal(allowed.headers['cache-control'], 'no-store');
  const untrusted = await fixture.api.get('/api/health').set('Origin', 'https://untrusted.example').expect(200);
  assert.equal(untrusted.headers['access-control-allow-origin'], undefined);

  const malformed = await fixture.api.post('/api/auth/login')
    .set('Content-Type', 'application/json').send('{"email":').expect(400);
  assert.deepEqual(malformed.body, { error: 'Bad Request' });
  assert.equal(malformed.headers['cache-control'], 'no-store');

  const oversized = await fixture.api.post('/api/auth/login')
    .send({ email: fixture.email, password: 'x'.repeat(110_000) }).expect(413);
  assert.equal(oversized.headers['cache-control'], 'no-store');
  assert.equal(oversized.body.error, 'Payload Too Large');
});

test('SQL-like product inputs remain data and malformed IDs are rejected', async () => {
  const admin = (method, path) => fixture.api[method](path).set('Authorization', `Bearer ${fixture.token}`);
  await admin('get', '/api/products?categoryId=1%20OR%201%3D1').expect(400);
  const { body } = await admin('post', '/api/products').send({
    categoryId: 1, sku: "SECURITY' OR '1'='1", name: "Name ' OR '1'='1",
    unitPrice: '10.00', unitCost: '7.00', leadTimeDays: 3,
  }).expect(201);
  assert.equal(body.product.sku, "SECURITY' OR '1'='1");
  const fetched = await admin('get', `/api/products/${body.product.id}`).expect(200);
  assert.equal(fetched.body.product.name, "Name ' OR '1'='1");
  const { rows: [row] } = await fixture.pool.query('SELECT count(*)::integer AS count FROM products');
  assert.equal(row.count, 6);
});
