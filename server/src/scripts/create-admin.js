import passwordPrompt from '@inquirer/password';
import bcrypt from 'bcrypt';
import { bcryptCost, isBcryptPassword, normalizeEmail } from '../auth/credentials.js';
import { pool } from '../db/pool.js';

try {
  const email = normalizeEmail(process.argv[2]);
  if (!email) throw new Error('Usage: npm run create-admin -- admin@example.com');

  let password = process.env.STOCKWISE_ADMIN_PASSWORD;
  if (password === undefined) {
    if (!process.stdin.isTTY) throw new Error('Run the command in a terminal or set STOCKWISE_ADMIN_PASSWORD for this process.');

    password = await passwordPrompt({ message: 'Admin password', mask: '*' });
    const confirmation = await passwordPrompt({ message: 'Confirm password', mask: '*' });
    if (password !== confirmation) throw new Error('Passwords do not match.');
  }

  if (!isBcryptPassword(password) || [...password].length < 15 || !password.trim()) {
    throw new Error('Choose a password with at least 15 characters and at most 72 UTF-8 bytes.');
  }

  const hash = await bcrypt.hash(password, bcryptCost);
  const result = await pool.query(
    `INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'admin')
     ON CONFLICT (email) DO NOTHING RETURNING id`,
    [email, hash],
  );

  if (result.rowCount === 0) throw new Error('An admin with that email already exists.');
  console.log('Admin account created.');
} catch (error) {
  console.error(error.code ? `Could not create the admin (database error ${error.code}).` : error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
