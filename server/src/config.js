import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
const { error } = dotenv.config({ path: envFile, quiet: true });

if (error && error.code !== 'ENOENT') throw error;

function readPort(name, fallback) {
  const port = Number(process.env[name] ?? fallback);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be a valid TCP port (1-65535).`);
  }

  return port;
}

const developmentOrigins = 'http://127.0.0.1:5173,http://localhost:5173';

const jwtSecret = process.env.JWT_SECRET;

export const config = {
  jwtSecret: Buffer.byteLength(jwtSecret?.trim() ?? '', 'utf8') >= 32 ? jwtSecret : undefined,
  apiHost: process.env.API_HOST ?? '127.0.0.1',
  apiPort: readPort('API_PORT', 4000),
  corsOrigins: (process.env.CORS_ORIGINS ?? developmentOrigins)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  postgres: {
    host: process.env.POSTGRES_HOST ?? '127.0.0.1',
    port: readPort('POSTGRES_HOST_PORT', 15432),
    database: process.env.POSTGRES_DB ?? 'stockwise',
    user: process.env.POSTGRES_USER ?? 'stockwise',
    password: process.env.POSTGRES_PASSWORD,
  },
};
