import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import bcrypt from 'bcrypt';
import { createTestApi } from '../test-support/database.js';

let fixture;
let adminId;

before(async () => {
  fixture = await createTestApi();
  const { body } = await request('get', '/api/auth/me').expect(200);
  adminId = body.user.id;
});

after(async () => {
  await fixture?.close();
});

function request(method, path, token = fixture.token) {
  return fixture.api[method](path).set('Authorization', `Bearer ${token}`);
}

async function login(email, password) {
  const { body } = await fixture.api.post('/api/auth/login').send({ email, password }).expect(200);
  return body.token;
}

function assertSafeUser(user) {
  assert.deepEqual(Object.keys(user).sort(), ['createdAt', 'email', 'id', 'isActive', 'name', 'role']);
}

test('Admin creates, lists and edits accounts without exposing credentials', async () => {
  const password = randomBytes(24).toString('hex');
  const email = 'new-manager@example.test';
  const { body: { user }, headers } = await request('post', '/api/users')
    .send({ name: '  Store Manager  ', email: email.toUpperCase(), password, role: 'manager' }).expect(201);
  assertSafeUser(user);
  assert.equal(user.name, 'Store Manager');
  assert.equal(user.email, email);
  assert.equal(user.role, 'manager');
  assert.equal(user.isActive, true);
  assert.equal(headers.location, `/api/users/${user.id}`);
  const { rows: [stored] } = await fixture.pool.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  assert.ok(await bcrypt.compare(password, stored.password_hash));
  assert.equal(bcrypt.getRounds(stored.password_hash), 12);

  const { body: { users } } = await request('get', '/api/users?limit=1&offset=1').expect(200);
  assert.deepEqual(users, [user]);
  const detail = await request('get', headers.location).expect(200);
  assert.deepEqual(detail.body.user, user);
  const updated = await request('patch', headers.location)
    .send({ email: 'updated@example.test', name: null }).expect(200);
  assert.deepEqual(updated.body.user, { ...user, email: 'updated@example.test', name: null });
  await request('patch', headers.location).send({ email: fixture.email.toUpperCase() }).expect(409);
  await request('post', '/api/users').send({ email: 'UPDATED@example.test', password }).expect(409);
  const token = await login('updated@example.test', password);
  await request('patch', `${headers.location}/role`).send({ role: 'staff' }).expect(200);
  const profile = await request('get', '/api/auth/me', token).expect(200);
  assert.equal(profile.body.user.role, 'staff');
  await request('patch', `${headers.location}/status`).send({ isActive: false }).expect(200);
  await request('get', '/api/auth/me', token).expect(401);
  await request('patch', `${headers.location}/status`).send({ isActive: true }).expect(200);
  await login('updated@example.test', password);
});

test('Admin-only routes reject anonymous users, Managers and Staff', async () => {
  const routes = [
    ['get', '/api/users'], ['get', `/api/users/${adminId}`], ['post', '/api/users'],
    ['patch', `/api/users/${adminId}`], ['patch', `/api/users/${adminId}/role`],
    ['patch', `/api/users/${adminId}/status`],
  ];
  for (const [method, path] of routes) await fixture.api[method](path).expect(401);
  for (const role of ['manager', 'staff']) {
    const email = `${role}@example.test`;
    const { body: { user } } = await request('post', '/api/users')
      .send({ email, password: fixture.password, ...(role === 'manager' ? { role } : {}) }).expect(201);
    assert.equal(user.role, role);
    const token = await login(email, fixture.password);
    for (const [method, path] of routes) await request(method, path, token).expect(403);
  }
  await fixture.api.post('/api/auth/register').expect(404);
});

test('account inputs reject invalid fields, IDs, passwords and privilege changes through profile edits', async () => {
  const path = `/api/users/${adminId}`;
  const input = { email: 'invalid@example.test', password: fixture.password };
  for (const fields of [
    { email: 'bad-email' }, { role: 'owner' }, { isActive: false }, { name: ' ' }, { name: 'x'.repeat(121) },
    { password: 'x'.repeat(14) }, { password: 'ก'.repeat(25) }, { password: ' '.repeat(15) },
  ]) {
    await request('post', '/api/users').send({ ...input, ...fields }).expect(400);
  }
  for (const changes of [{}, { role: 'staff' }, { isActive: false }, { password: fixture.password }, { name: 123 }]) {
    await request('patch', path).send(changes).expect(400);
  }
  await request('patch', `${path}/role`).send({ role: 'manager', isActive: false }).expect(400);
  await request('patch', `${path}/status`).send({ isActive: 'false' }).expect(400);
  await request('get', '/api/users/zero').expect(400);
  await request('get', '/api/users?limit=101').expect(400);
  await request('get', '/api/users/999999').expect(404);
  await request('patch', '/api/users/999999/role').send({ role: 'staff' }).expect(404);
  await request('delete', path).expect(404);
});

test('the last active Admin cannot be disabled or demoted, even with an inactive Admin present', async () => {
  const { body: { user } } = await request('post', '/api/users')
    .send({ email: 'backup@example.test', password: fixture.password, role: 'admin' }).expect(201);
  await request('patch', `/api/users/${user.id}/status`).send({ isActive: false }).expect(200);
  const path = `/api/users/${adminId}`;
  for (const [suffix, body] of [
    ['status', { isActive: false }], ['role', { role: 'manager' }], ['role', { role: 'staff' }],
  ]) {
    const response = await request('patch', `${path}/${suffix}`).send(body).expect(409);
    assert.equal(response.body.error, 'At least one active administrator is required');
  }
  const { body } = await request('get', path).expect(200);
  assert.equal(body.user.role, 'admin');
  assert.equal(body.user.isActive, true);
  await request('patch', `${path}/role`).send({ role: 'admin' }).expect(200);
  await request('patch', `${path}/status`).send({ isActive: true }).expect(200);
  await request('patch', `/api/users/${user.id}/status`).send({ isActive: true }).expect(200);
  await request('patch', `/api/users/${user.id}/role`).send({ role: 'manager' }).expect(200);
});

test('concurrent deactivation and demotion of different Admins leave exactly one active Admin', async () => {
  const { body: { user } } = await request('post', '/api/users')
    .send({ email: 'second-admin@example.test', password: fixture.password, role: 'admin' }).expect(201);
  const secondToken = await login(user.email, fixture.password);
  const responses = await Promise.all([
    request('patch', `/api/users/${adminId}/status`).send({ isActive: false }),
    request('patch', `/api/users/${user.id}/role`, secondToken).send({ role: 'staff' }),
  ]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(responses.find(({ status }) => status === 409).body.error, 'At least one active administrator is required');
  const { rows } = await fixture.pool.query("SELECT id FROM users WHERE role = 'admin' AND is_active");
  assert.equal(rows.length, 1);
  assert.ok([adminId, user.id].includes(rows[0].id));
});
