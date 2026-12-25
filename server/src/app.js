import { STATUS_CODES } from 'node:http';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { authRouter } from './auth/router.js';
import { usersRouter } from './users/router.js';
import { categoriesRouter } from './catalog/categories.js';
import { productsRouter } from './catalog/products.js';
import { inventoryRouter } from './inventory/router.js';
import { salesRouter } from './sales/router.js';
import { dashboardRouter } from './dashboard/router.js';
import { forecastsRouter } from './forecasts/router.js';
import { reorderRouter } from './reorder/router.js';

export const app = express();

app.use(helmet());
app.use('/api', (_request, response, next) => {
  // Protect authenticated responses and errors, including failures before route handlers.
  response.set('Cache-Control', 'no-store');
  next();
});
app.use(cors({ origin: config.corsOrigins }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_request, response) => {
  response.status(200).json({ status: 'ok' });
});

app.get('/api/ready', async (_request, response) => {
  response.set('Cache-Control', 'no-store');

  try {
    await pool.query({ text: 'SELECT 1', query_timeout: 2000 });
  } catch (error) {
    console.warn('PostgreSQL readiness check failed:', error.code ?? error.name);
    return response.status(503).json({ status: 'unavailable', database: 'unavailable' });
  }

  return response.status(200).json({ status: 'ready', database: 'connected' });
});

app.use('/api/auth', authRouter);
app.use('/api/users', usersRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/products', productsRouter);
app.use('/api/inventory', inventoryRouter);
app.use('/api/sales', salesRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/forecasts', forecastsRouter);
app.use('/api/reorder-recommendations', reorderRouter);

app.use((_request, response) => {
  response.status(404).json({ error: 'Not Found' });
});

app.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);

  const clientError = Number.isInteger(error.status) && error.status >= 400 && error.status < 500;
  const status = clientError ? error.status : 500;

  if (!clientError) console.error('Unhandled API error:', error.code ?? error.name);

  return response.status(status).json({ error: STATUS_CODES[status] ?? 'Request failed' });
});
