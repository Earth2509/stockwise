import { Pool } from 'pg';
import { config } from '../config.js';

export const pool = new Pool({
  ...config.postgres,
  connectionTimeoutMillis: 2000,
});

pool.on('error', (error) => {
  console.error('Idle PostgreSQL connection failed:', error.code ?? error.name);
});
