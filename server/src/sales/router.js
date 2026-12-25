import { Router } from 'express';
import { authenticate } from '../auth/router.js';
import { pool } from '../db/pool.js';
import { integerMax, isNonnegativeInteger, parseId, parsePagination } from '../validation.js';
import { createSale, getSale, listSales, SaleError } from './service.js';

function normalizeItems(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1
    || !Array.isArray(body.items) || body.items.length === 0 || body.items.length > 100) {
    return null;
  }

  const quantities = new Map();
  for (const item of body.items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)
      || Object.keys(item).some((field) => field !== 'productId' && field !== 'quantity')) {
      return null;
    }

    const { productId, quantity } = item;
    if (!isNonnegativeInteger(productId) || productId === 0
      || !isNonnegativeInteger(quantity) || quantity === 0) {
      return null;
    }

    const total = (quantities.get(productId) ?? 0) + quantity;
    if (total > integerMax) return null;
    quantities.set(productId, total);
  }

  return Array.from(quantities, ([productId, quantity]) => ({ productId, quantity }))
    .sort((first, second) => first.productId - second.productId);
}

export const salesRouter = Router();

salesRouter.use(authenticate);

salesRouter.get('/', async (request, response) => {
  const page = parsePagination(request.query);
  if (!page) return response.status(400).json({ error: 'Invalid limit or offset' });

  const sales = await listSales(page, request.user);
  return response.json({ sales });
});

salesRouter.get('/:id', async (request, response) => {
  const saleId = parseId(request.params.id);
  if (saleId === null) return response.status(400).json({ error: 'Invalid sale ID' });

  const sale = await getSale(pool, saleId, request.user);
  if (!sale) return response.status(404).json({ error: 'Sale not found' });
  return response.json({ sale });
});

salesRouter.post('/', async (request, response) => {
  const idempotencyKey = request.get('Idempotency-Key');
  if (idempotencyKey !== undefined && !/^[A-Za-z0-9_-]{1,128}$/.test(idempotencyKey)) {
    return response.status(400).json({ error: 'Invalid Idempotency-Key' });
  }

  const items = normalizeItems(request.body);
  if (!items) {
    return response.status(400).json({
      error: 'Supply 1 to 100 items with positive integer product IDs and quantities within the supported range',
    });
  }

  try {
    const sale = await createSale(items, request.user, idempotencyKey);
    return response.location(`/api/sales/${sale.id}`).status(201).json({ sale });
  } catch (error) {
    if (error instanceof SaleError) {
      return response.status(error.status).json({ error: error.message, productId: error.productId });
    }
    throw error;
  }
});
