import { Router } from 'express';
import { authenticate } from '../auth/router.js';
import { requireManagement } from '../auth/authorization.js';
import { pool } from '../db/pool.js';
import { integerMax, isNonnegativeInteger, isText, parseId, parseListQuery, parsePagination } from '../validation.js';

const inventoryColumns = `
  i.product_id AS "productId", p.sku, p.name, i.quantity_on_hand AS "quantityOnHand",
  p.low_stock_threshold AS "lowStockThreshold", i.updated_at AS "updatedAt",
  (i.quantity_on_hand <= p.low_stock_threshold) AS "isLowStock"`;

const movementColumns = `
  id, product_id AS "productId", sale_id AS "saleId", movement_type AS "movementType", quantity,
  balance_before AS "balanceBefore", balance_after AS "balanceAfter",
  occurred_at AS "occurredAt", created_by AS "createdBy", note`;

const inventorySortColumns = {
  id: 'i.product_id',
  name: 'lower(p.name)',
  sku: 'lower(p.sku)',
  quantityOnHand: 'i.quantity_on_hand',
};

export const inventoryRouter = Router();

inventoryRouter.use(authenticate);

inventoryRouter.param('productId', (request, response, next, value) => {
  const id = parseId(value);
  if (id === null) return response.status(400).json({ error: 'Invalid product ID' });
  request.productId = id;
  return next();
});

inventoryRouter.get('/', async (request, response) => {
  const listing = parseListQuery(request.query, inventorySortColumns);
  const { lowStock } = request.query;
  if (!listing || (lowStock !== undefined && lowStock !== 'true' && lowStock !== 'false')) {
    return response.status(400).json({ error: 'Invalid lowStock, search, sortBy, sortDir, limit, or offset' });
  }

  const { rows: inventory } = await pool.query(
    `SELECT ${inventoryColumns}
     FROM inventory AS i JOIN products AS p ON p.id = i.product_id
     WHERE p.deleted_at IS NULL AND ($1::boolean IS NULL OR (i.quantity_on_hand <= p.low_stock_threshold) = $1)
       AND ($4::text IS NULL OR strpos(lower(p.name), lower($4)) > 0 OR strpos(lower(p.sku), lower($4)) > 0)
     ORDER BY ${listing.sortColumn} ${listing.sortDirection}, i.product_id ASC
     LIMIT $2 OFFSET $3`,
    [lowStock ?? null, listing.limit, listing.offset, listing.search],
  );
  return response.json({ inventory });
});

inventoryRouter.get('/:productId', async (request, response) => {
  const { rows: [inventory] } = await pool.query(
    `SELECT ${inventoryColumns}
     FROM inventory AS i JOIN products AS p ON p.id = i.product_id
     WHERE i.product_id = $1 AND p.deleted_at IS NULL`,
    [request.productId],
  );
  if (!inventory) return response.status(404).json({ error: 'Inventory not found' });
  return response.json({ inventory });
});

inventoryRouter.get('/:productId/movements', async (request, response) => {
  const page = parsePagination(request.query);
  if (!page) return response.status(400).json({ error: 'Invalid limit or offset' });

  const productId = request.productId;
  const { rowCount } = await pool.query('SELECT id FROM products WHERE id = $1', [productId]);
  if (rowCount === 0) return response.status(404).json({ error: 'Product not found' });

  const { rows: movements } = await pool.query(
    `SELECT ${movementColumns}
     FROM stock_movements WHERE product_id = $1
     ORDER BY occurred_at DESC, id DESC
     LIMIT $2 OFFSET $3`,
    [productId, page.limit, page.offset],
  );
  return response.json({ movements });
});

function moveStock(movementType) {
  return async (request, response) => {
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some((field) => field !== 'quantity' && field !== 'note')) {
      return response.status(400).json({ error: 'Supply a JSON object with quantity and an optional note' });
    }

    const { quantity, note: inputNote = null } = body;
    const note = typeof inputNote === 'string' ? inputNote.trim() || null : inputNote;
    if (!isNonnegativeInteger(quantity) || quantity === 0 || (note !== null && !isText(note, 500))) {
      return response.status(400).json({ error: 'Supply a positive integer quantity and an optional note of up to 500 characters' });
    }

    const isStockIn = movementType === 'IN';
    const delta = isStockIn ? quantity : -quantity;

    // Lock the product before changing its balance so deactivation and stock writes are serialized.
    const { rows: [movement] } = await pool.query(
      `WITH active_inventory AS (
         SELECT p.id FROM products AS p JOIN inventory AS i ON i.product_id = p.id
         WHERE p.id = $1 AND p.deleted_at IS NULL
         FOR UPDATE OF p
       ), updated_inventory AS (
         UPDATE inventory AS i
         SET quantity_on_hand = i.quantity_on_hand + $2::integer,
             updated_at = clock_timestamp()
         FROM active_inventory AS active
         WHERE i.product_id = active.id
           AND i.quantity_on_hand::bigint + $2::bigint BETWEEN 0 AND $7::bigint
         RETURNING i.product_id, i.quantity_on_hand - $2::integer AS balance_before,
                   i.quantity_on_hand AS balance_after, i.updated_at
       ), inserted_movement AS (
         INSERT INTO stock_movements (
           product_id, movement_type, quantity, balance_before, balance_after, occurred_at, created_by, note
         )
         SELECT product_id, $3, $4, balance_before, balance_after, updated_at, $5, $6
         FROM updated_inventory
         RETURNING ${movementColumns}
       )
       SELECT inserted_movement.*
       FROM active_inventory LEFT JOIN inserted_movement ON true`,
      [request.productId, delta, movementType, quantity, request.user.id, note, integerMax],
    );
    if (!movement) return response.status(404).json({ error: 'Inventory not found' });
    if (movement.id === null) {
      return response.status(409).json({ error: isStockIn ? 'Stock limit exceeded' : 'Insufficient stock' });
    }
    return response.status(201).json({ movement });
  };
}

inventoryRouter.post('/:productId/stock-in', moveStock('IN'));
inventoryRouter.post('/:productId/stock-out', requireManagement, moveStock('OUT'));
