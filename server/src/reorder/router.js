import { Router } from 'express';
import { authenticate } from '../auth/router.js';
import { requireManagement } from '../auth/authorization.js';
import { parseId } from '../validation.js';
import { getReorderRecommendation } from './service.js';

export const reorderRouter = Router();
reorderRouter.use(authenticate, requireManagement);

reorderRouter.get('/:productId', async (request, response) => {
  const productId = parseId(request.params.productId);
  if (productId === null) return response.status(400).json({ error: 'Invalid product ID' });

  const recommendation = await getReorderRecommendation(productId);
  if (!recommendation) return response.status(404).json({ error: 'Active product not found' });

  response.set('Cache-Control', 'no-store');
  return response.json({ recommendation });
});
