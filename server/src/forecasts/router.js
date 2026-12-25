import { Router } from 'express';
import { authenticate } from '../auth/router.js';
import { requireManagement } from '../auth/authorization.js';
import { parseId } from '../validation.js';
import { ForecastError, generateForecast, getDemandHistory, getLatestForecast } from './service.js';

export const forecastsRouter = Router();
forecastsRouter.use(authenticate, requireManagement);

forecastsRouter.post('/:productId', async (request, response) => {
  const productId = parseId(request.params.productId);
  if (productId === null) return response.status(400).json({ error: 'Invalid product ID' });
  const body = request.body;
  if (body !== undefined && (!body || Array.isArray(body) || typeof body !== 'object' || Object.keys(body).length)) {
    return response.status(400).json({ error: 'Forecast requests do not accept a body' });
  }

  const forecast = await generateForecast(productId);
  return response.status(201).location(`/api/forecasts/${productId}`).json({ forecast });
});

forecastsRouter.get('/:productId/history', async (request, response) => {
  const productId = parseId(request.params.productId);
  if (productId === null) return response.status(400).json({ error: 'Invalid product ID' });

  const history = await getDemandHistory(productId);
  response.set('Cache-Control', 'no-store');
  return response.json({ history });
});

forecastsRouter.get('/:productId', async (request, response) => {
  const productId = parseId(request.params.productId);
  if (productId === null) return response.status(400).json({ error: 'Invalid product ID' });

  const forecast = await getLatestForecast(productId);
  response.set('Cache-Control', 'no-store');
  return response.json({ forecast });
});

forecastsRouter.use((error, _request, response, next) => {
  if (!(error instanceof ForecastError)) return next(error);
  return response.status(error.status).json({ error: error.message });
});
