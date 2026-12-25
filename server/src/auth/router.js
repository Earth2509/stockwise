import { Router } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { parseId } from '../validation.js';
import { bcryptCost, isBcryptPassword, isNewPassword, normalizeEmail } from './credentials.js';

const algorithm = 'HS256';
const issuer = 'stockwise';
const audience = 'stockwise-admin';
const expiresIn = 3600;
const dummyHash = '$2b$12$.JKDCfTTqLuURlBhr8r6AedsxxpmAFajr5yLgsG6/8y13iANBSlua';

function unauthorized(response) {
  response.set('WWW-Authenticate', 'Bearer');
  return response.status(401).json({ error: 'Unauthorized' });
}

export async function authenticate(request, response, next) {
  response.set('Cache-Control', 'no-store');

  if (!config.jwtSecret) {
    return response.status(503).json({ error: 'Authentication is unavailable' });
  }

  const token = /^Bearer ([^\s]+)$/i.exec(request.get('Authorization') ?? '')?.[1];
  if (!token) return unauthorized(response);

  let claims;
  try {
    claims = jwt.verify(token, config.jwtSecret, { algorithms: [algorithm], issuer, audience, maxAge: expiresIn });
  } catch {
    return unauthorized(response);
  }

  const userId = parseId(claims?.sub);
  const now = Math.floor(Date.now() / 1000);
  if (userId === null || !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) ||
      claims.iat < 1 || claims.iat > now || claims.exp <= claims.iat || claims.exp - claims.iat > expiresIn) {
    return unauthorized(response);
  }

  const { rows: [user] } = await pool.query(
    'SELECT id, email, role FROM users WHERE id = $1 AND is_active', [userId],
  );
  if (!user) return unauthorized(response);

  request.user = user;
  return next();
}

const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again later.' },
});

const passwordLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (request) => String(request.user.id),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many password change attempts. Try again later.' },
});

export const authRouter = Router();

authRouter.post('/login', loginLimit, async (request, response) => {
  response.set('Cache-Control', 'no-store');
  if (!config.jwtSecret) {
    return response.status(503).json({ error: 'Authentication is unavailable' });
  }

  const body = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((field) => field !== 'email' && field !== 'password')) {
    return response.status(400).json({ error: 'A valid email and password are required' });
  }

  const email = normalizeEmail(body.email);
  const password = body.password;
  if (!email || !isBcryptPassword(password)) {
    return response.status(400).json({ error: 'A valid email and password are required' });
  }

  const { rows: [user] } = await pool.query(
    'SELECT id, password_hash FROM users WHERE email = $1 AND is_active',
    [email],
  );
  const matches = await bcrypt.compare(password, user?.password_hash ?? dummyHash);
  if (!user || !matches) {
    return response.status(401).json({ error: 'Invalid email or password' });
  }

  const token = jwt.sign({}, config.jwtSecret, {
    algorithm,
    issuer,
    audience,
    expiresIn,
    subject: String(user.id),
  });

  return response.json({ token, tokenType: 'Bearer', expiresIn });
});

authRouter.get('/me', authenticate, (request, response) => {
  response.json({ user: request.user });
});

authRouter.patch('/password', authenticate, passwordLimit, async (request, response) => {
  const body = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2 ||
      !isBcryptPassword(body.currentPassword) || !isNewPassword(body.newPassword)) {
    return response.status(400).json({ error: 'Supply the current password and a valid new password' });
  }

  const { rows: [user] } = await pool.query(
    'SELECT password_hash FROM users WHERE id = $1 AND is_active', [request.user.id],
  );
  if (!user) return unauthorized(response);
  if (!await bcrypt.compare(body.currentPassword, user.password_hash)) {
    return response.status(403).json({ error: 'Incorrect current password' });
  }
  if (body.currentPassword === body.newPassword) {
    return response.status(400).json({ error: 'The new password must differ from the current password' });
  }

  // A concurrent change must not overwrite a password verified against an older hash.
  const hash = await bcrypt.hash(body.newPassword, bcryptCost);
  const result = await pool.query(
    'UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = $3 AND is_active',
    [hash, request.user.id, user.password_hash],
  );
  if (!result.rowCount) return response.status(409).json({ error: 'Account changed. Try again.' });
  return response.status(204).end();
});
