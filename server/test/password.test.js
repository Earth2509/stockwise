import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import bcrypt from 'bcrypt';
import { createTestApi } from '../test-support/database.js';

let fixture;
const path = '/api/auth/password';

before(async () => {
  fixture = await createTestApi();
});

after(async () => {
  await fixture?.close();
});

function change(token, body) {
  return fixture.api.patch(path).set('Authorization', `Bearer ${token}`).send(body);
}

test('password changes require authentication, the current password and a valid replacement', async () => {
  const body = { currentPassword: fixture.password, newPassword: randomBytes(24).toString('hex') };
  await fixture.api.patch(path).send(body).expect(401);
  for (const fields of [
    { currentPassword: null }, { newPassword: 'x'.repeat(14) }, { newPassword: 'ก'.repeat(25) },
    { newPassword: ' '.repeat(15) }, { newPassword: fixture.password }, { userId: 2 },
  ]) {
    await change(fixture.token, { ...body, ...fields }).expect(400);
  }
  await change(fixture.token, { ...body, currentPassword: 'incorrect' }).expect(403);
  const { rows: [user] } = await fixture.pool.query('SELECT password_hash FROM users WHERE email = $1', [fixture.email]);
  assert.ok(await bcrypt.compare(fixture.password, user.password_hash));
});

test('each role can change its own password and only the new password works for login', async () => {
  for (const role of ['admin', 'manager', 'staff']) {
    const email = `${role}@example.test`;
    await fixture.pool.query(
      `INSERT INTO users (email, password_hash, role)
       SELECT $1, password_hash, $2 FROM users WHERE email = $3`, [email, role, fixture.email],
    );
    const { body: { token } } = await fixture.api.post('/api/auth/login')
      .send({ email, password: fixture.password }).expect(200);
    const newPassword = randomBytes(24).toString('hex');
    const response = await change(token, { currentPassword: fixture.password, newPassword }).expect(204);
    assert.equal(response.text, '');
    assert.equal(response.headers['cache-control'], 'no-store');
    await fixture.api.post('/api/auth/login').send({ email, password: fixture.password }).expect(401);
    await fixture.api.post('/api/auth/login').send({ email, password: newPassword }).expect(200);
  }
});

test('concurrent password changes cannot both use the same previous password', async () => {
  const attempts = [randomBytes(24).toString('hex'), randomBytes(24).toString('hex')];
  const results = await Promise.all(attempts.map((newPassword) =>
    change(fixture.token, { currentPassword: fixture.password, newPassword })));
  assert.equal(results.filter(({ status }) => status === 204).length, 1);
  assert.ok(results.some(({ status }) => status === 403 || status === 409));
  const password = attempts[results.findIndex(({ status }) => status === 204)];
  const { rows: [user] } = await fixture.pool.query('SELECT password_hash FROM users WHERE email = $1', [fixture.email]);
  assert.ok(await bcrypt.compare(password, user.password_hash));
});
