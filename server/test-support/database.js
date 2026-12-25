import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import bcrypt from 'bcrypt';
import supertest from 'supertest';

export async function createTestApi() {
  const databaseUrl = process.env.STOCKWISE_TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error('Set STOCKWISE_TEST_DATABASE_URL to a PostgreSQL test database.');

  const testDatabase = new URL(databaseUrl);
  const schema = `api_test_${randomBytes(8).toString('hex')}`;
  const email = 'api-test@example.com';
  const password = randomBytes(24).toString('hex');
  Object.assign(process.env, {
    POSTGRES_HOST: testDatabase.hostname.replace(/^\[|\]$/g, ''),
    POSTGRES_HOST_PORT: testDatabase.port || '5432',
    POSTGRES_DB: decodeURIComponent(testDatabase.pathname.slice(1)),
    POSTGRES_USER: decodeURIComponent(testDatabase.username),
    POSTGRES_PASSWORD: decodeURIComponent(testDatabase.password),
    PGOPTIONS: `-c search_path=${schema}`,
    JWT_SECRET: randomBytes(32).toString('hex'),
  });

  const { pool } = await import('../src/db/pool.js');
  let schemaCreated = false;
  async function close() {
    try {
      if (schemaCreated) await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await pool.end();
    }
  }

  try {
    const { app } = await import('../src/app.js');
    const client = await pool.connect();
    try {
      await client.query(`CREATE SCHEMA ${schema}`);
      schemaCreated = true;
      for (const file of ['schema.sql', 'seed.sql']) {
        const sql = await readFile(new URL(`../../database/${file}`, import.meta.url), 'utf8');
        await client.query(sql);
      }
      await client.query(`INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'admin')`, [
        email, await bcrypt.hash(password, 4),
      ]);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    const api = supertest(app);
    const login = await api.post('/api/auth/login').send({ email, password }).expect(200);
    const token = login.body.token;
    return { pool, api, token, email, password, close };
  } catch (error) {
    await close();
    throw error;
  }
}
