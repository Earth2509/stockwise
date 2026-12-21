import { Router } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { parseId } from '../validation.js';
import { isBcryptPassword, normalizeEmail } from './credentials.js';

const algorithm = 'HS256';
const issuer = 'stockwise';
const audience = 'stockwise-admin';
const expiresIn = 3600;
const dummyHash = '$2b$12$.JKDCfTTqLuURlBhr8r6AedsxxpmAFajr5yLgsG6/8y13iANBSlua';

function unauthorized(response) {
  response.set('WWW-Authenticate', 'Bearer');
  return response.status(401).json({ error: 'Unauthorized' });
}

export async function requireAdmin(request, response, next) {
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

  const { rows: [admin] } = await pool.query('SELECT id, email FROM users WHERE id = $1', [userId]);
  if (!admin) return unauthorized(response);

  request.admin = admin;
  return next();
}

const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again later.' },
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

  const { rows: [admin] } = await pool.query(
    'SELECT id, email, password_hash FROM users WHERE email = $1',
    [email],
  );
  const matches = await bcrypt.compare(password, admin?.password_hash ?? dummyHash);
  if (!admin || !matches) {
    return response.status(401).json({ error: 'Invalid email or password' });
  }

  const token = jwt.sign({}, config.jwtSecret, {
    algorithm,
    issuer,
    audience,
    expiresIn,
    subject: String(admin.id),
  });

  return response.json({ token, tokenType: 'Bearer', expiresIn });
});

authRouter.get('/me', requireAdmin, (request, response) => {
  response.json({ user: request.admin });
});
