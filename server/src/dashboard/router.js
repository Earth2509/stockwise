import { Router } from 'express';
import { authenticate } from '../auth/router.js';
import { getDashboard } from './service.js';

const millisecondsPerDay = 86_400_000;

function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    return null;
  }

  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
    return null;
  }
  return timestamp;
}

export const dashboardRouter = Router();

dashboardRouter.use(authenticate);

dashboardRouter.get('/', async (request, response) => {
  const { startDate, endDate } = request.query;
  const hasDateRange = startDate !== undefined || endDate !== undefined;

  if (hasDateRange) {
    const start = dateValue(startDate);
    const end = dateValue(endDate);
    if (start === null || end === null || end < start || (end - start) / millisecondsPerDay + 1 > 366) {
      return response.status(400).json({
        error: 'Supply valid startDate and endDate (YYYY-MM-DD) in ascending order, spanning at most 366 days',
      });
    }
  }

  const dashboard = await getDashboard(startDate ?? null, endDate ?? null, request.user);
  return response.json(dashboard);
});
