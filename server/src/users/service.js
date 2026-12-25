import bcrypt from 'bcrypt';
import { bcryptCost } from '../auth/credentials.js';
import { pool } from '../db/pool.js';

const userColumns = 'id, name, email, role, is_active AS "isActive", created_at AS "createdAt"';

export class UserError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function listUsers({ limit, offset }) {
  const { rows } = await pool.query(
    `SELECT ${userColumns} FROM users ORDER BY id LIMIT $1 OFFSET $2`, [limit, offset],
  );
  return rows;
}

export async function getUser(id) {
  const { rows: [user] } = await pool.query(`SELECT ${userColumns} FROM users WHERE id = $1`, [id]);
  return user;
}

async function withAdminWrite(actorId, write) {
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    // Lock the same rows in the same order for every account write. After waiting,
    // PostgreSQL rechecks the predicate against the latest committed row versions.
    const { rows } = await client.query(
      "SELECT id FROM users WHERE role = 'admin' AND is_active ORDER BY id FOR UPDATE",
    );
    const activeAdmins = rows.map(({ id }) => id);
    if (!activeAdmins.includes(actorId)) throw new UserError(403, 'Forbidden');

    const result = await write(client, activeAdmins);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      releaseError = rollbackError;
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

export async function createUser(actorId, { name, email, password, role }) {
  const hash = await bcrypt.hash(password, bcryptCost);
  return withAdminWrite(actorId, async (client) => {
    const { rows: [user] } = await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4) RETURNING ${userColumns}`,
      [name, email, hash, role],
    );
    return user;
  });
}

export async function updateUser(actorId, id, changes) {
  return withAdminWrite(actorId, async (client, activeAdmins) => {
    const removesAdmin = changes.isActive === false || (changes.role !== undefined && changes.role !== 'admin');
    if (removesAdmin && activeAdmins.length === 1 && activeAdmins[0] === id) {
      throw new UserError(409, 'At least one active administrator is required');
    }

    const { rows: [user] } = await client.query(
      `UPDATE users SET
         name = CASE WHEN $2::boolean THEN $3 ELSE name END,
         email = COALESCE($4, email),
         role = COALESCE($5, role),
         is_active = COALESCE($6, is_active)
       WHERE id = $1 RETURNING ${userColumns}`,
      [id, Object.hasOwn(changes, 'name'), changes.name, changes.email, changes.role, changes.isActive],
    );
    if (!user) throw new UserError(404, 'User not found');
    return user;
  });
}
