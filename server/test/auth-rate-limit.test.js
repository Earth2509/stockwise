import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestApi } from '../test-support/database.js';

let fixture;

before(async () => {
  fixture = await createTestApi();
});

after(async () => {
  await fixture?.close();
});

test('the per-IP login limit blocks the eleventh attempt and sends no-store and retry information', async () => {
  // The fixture's initial successful login consumes one of the ten attempts.
  for (let attempt = 0; attempt < 9; attempt += 1) {
    await fixture.api.post('/api/auth/login').send({
      email: fixture.email, password: 'wrong-password',
    }).expect(401);
  }
  const limited = await fixture.api.post('/api/auth/login').send({
    email: fixture.email, password: fixture.password,
  }).expect(429);
  assert.deepEqual(limited.body, { error: 'Too many login attempts. Try again later.' });
  assert.equal(limited.headers['cache-control'], 'no-store');
  assert.ok(Number(limited.headers['retry-after']) > 0);
  await fixture.api.get('/api/auth/me').set('Authorization', `Bearer ${fixture.token}`).expect(200);
});
