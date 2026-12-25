import { Router } from 'express';
import { authenticate } from '../auth/router.js';
import { requireManagement } from '../auth/authorization.js';
import { pool } from '../db/pool.js';
import { isNonnegativeInteger, isText, parseId, parseListQuery } from '../validation.js';

const publicProductColumns = `
  id, category_id AS "categoryId", sku, name, description,
  unit_price AS "unitPrice",
  low_stock_threshold AS "lowStockThreshold", lead_time_days AS "leadTimeDays",
  created_at AS "createdAt", updated_at AS "updatedAt"`;

const productColumns = `${publicProductColumns}, unit_cost AS "unitCost"`;

function readColumns(user) {
  return user.role === 'staff' ? publicProductColumns : productColumns;
}

const productSortColumns = {
  id: 'id',
  name: 'lower(name)',
  sku: 'lower(sku)',
  unitPrice: 'unit_price',
  createdAt: 'created_at',
};

function isMoney(value) {
  return (typeof value === 'number' || typeof value === 'string')
    && /^\d{1,10}(?:\.\d{1,2})?$/.test(String(value));
}

const fields = {
  categoryId: ['category_id', (value) => isNonnegativeInteger(value) && value > 0],
  sku: ['sku', (value) => isText(value, 64)],
  name: ['name', (value) => isText(value, 160)],
  description: ['description', (value) => value === null || isText(value, 2000, 0)],
  unitPrice: ['unit_price', isMoney],
  unitCost: ['unit_cost', isMoney],
  lowStockThreshold: ['low_stock_threshold', isNonnegativeInteger],
  leadTimeDays: ['lead_time_days', isNonnegativeInteger],
};

const requiredFields = ['categoryId', 'sku', 'name', 'unitPrice', 'unitCost', 'leadTimeDays'];

function validateProduct(request, response, next) {
  const body = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length === 0) {
    return response.status(400).json({ error: 'Supply a JSON object with product fields' });
  }

  const values = {};
  for (const [field, input] of Object.entries(body)) {
    if (!Object.hasOwn(fields, field)) {
      return response.status(400).json({ error: `Unknown product field: ${field}` });
    }
    const value = typeof input === 'string' ? input.trim() : input;
    if (!fields[field][1](value)) {
      return response.status(400).json({ error: `Invalid product field: ${field}` });
    }
    values[field] = value;
  }

  if (request.method === 'POST') {
    const missing = requiredFields.filter((field) => !Object.hasOwn(values, field));
    if (missing.length > 0) {
      return response.status(400).json({ error: `Missing product fields: ${missing.join(', ')}` });
    }
  }

  request.productFields = values;
  return next();
}

export const productsRouter = Router();

productsRouter.use(authenticate);

productsRouter.param('id', (request, response, next, value) => {
  const id = parseId(value);
  if (id === null) return response.status(400).json({ error: 'Invalid product ID' });
  request.productId = id;
  return next();
});

productsRouter.get('/', async (request, response) => {
  const query = request.query;
  const categoryId = query.categoryId === undefined ? null : parseId(query.categoryId);
  const listing = parseListQuery(query, productSortColumns);
  if ((query.categoryId !== undefined && categoryId === null) || !listing) {
    return response.status(400).json({ error: 'Invalid categoryId, search, sortBy, sortDir, limit, or offset' });
  }

  // Sort columns come from the allowlist, and the search term stays a parameter.
  const { rows: products } = await pool.query(
    `SELECT ${readColumns(request.user)}
     FROM products
     WHERE deleted_at IS NULL AND ($1::integer IS NULL OR category_id = $1)
       AND ($4::text IS NULL OR strpos(lower(name), lower($4)) > 0 OR strpos(lower(sku), lower($4)) > 0)
     ORDER BY ${listing.sortColumn} ${listing.sortDirection}, id ASC
     LIMIT $2 OFFSET $3`,
    [categoryId, listing.limit, listing.offset, listing.search],
  );
  return response.json({ products });
});

productsRouter.get('/:id', async (request, response) => {
  const { rows: [product] } = await pool.query(
    `SELECT ${readColumns(request.user)} FROM products WHERE id = $1 AND deleted_at IS NULL`,
    [request.productId],
  );
  if (!product) return response.status(404).json({ error: 'Product not found' });
  return response.json({ product });
});

productsRouter.post('/', requireManagement, validateProduct, async (request, response) => {
  const {
    categoryId, sku, name, description = null, unitPrice, unitCost, lowStockThreshold = 0, leadTimeDays,
  } = request.productFields;

  // Both inserts are part of one atomic PostgreSQL statement.
  const { rows: [product] } = await pool.query(
    `WITH new_product AS (
       INSERT INTO products (category_id, sku, name, description, unit_price, unit_cost, low_stock_threshold, lead_time_days)
       VALUES ($1, upper($2), $3, $4, $5, $6, $7, $8)
       RETURNING *
     ), new_inventory AS (
       INSERT INTO inventory (product_id)
       SELECT id FROM new_product
       RETURNING product_id
     )
     SELECT ${productColumns}
     FROM new_product JOIN new_inventory ON product_id = id`,
    [categoryId, sku, name, description, unitPrice, unitCost, lowStockThreshold, leadTimeDays],
  );
  return response.location(`/api/products/${product.id}`).status(201).json({ product });
});

productsRouter.patch('/:id', requireManagement, validateProduct, async (request, response) => {
  const entries = Object.entries(request.productFields);
  const updates = entries.map(([field], index) => {
    const [column] = fields[field];
    const parameter = `$${index + 1}`;
    return `${column} = ${field === 'sku' ? `upper(${parameter})` : parameter}`;
  });
  const values = entries.map(([, value]) => value);
  values.push(request.productId);

  const { rows: [product] } = await pool.query(
    `UPDATE products
     SET ${updates.join(', ')}, updated_at = clock_timestamp()
     WHERE id = $${values.length} AND deleted_at IS NULL
     RETURNING ${productColumns}`,
    values,
  );
  if (!product) return response.status(404).json({ error: 'Product not found' });
  return response.json({ product });
});

productsRouter.delete('/:id', requireManagement, async (request, response) => {
  const result = await pool.query(
    `UPDATE products SET deleted_at = statement_timestamp(), updated_at = statement_timestamp()
     WHERE id = $1 AND deleted_at IS NULL`,
    [request.productId],
  );
  if (result.rowCount === 0) return response.status(404).json({ error: 'Product not found' });
  return response.status(204).end();
});

productsRouter.use((error, _request, response, next) => {
  if (error.code === '23505' && error.constraint === 'products_sku_key') {
    return response.status(409).json({ error: 'SKU already exists' });
  }
  if (error.code === '23503' && error.constraint === 'products_category_id_fkey') {
    return response.status(422).json({ error: 'Category does not exist' });
  }
  return next(error);
});
