import { Router } from 'express';
import { authenticate } from '../auth/router.js';
import { requireManagement } from '../auth/authorization.js';
import { pool } from '../db/pool.js';
import { isText, parseId } from '../validation.js';

const categoryColumns = 'id, name, created_at AS "createdAt"';
export const categoriesRouter = Router();

categoriesRouter.use(authenticate);

categoriesRouter.param('id', (request, response, next, value) => {
  const id = parseId(value);
  if (id === null) return response.status(400).json({ error: 'Invalid category ID' });
  request.categoryId = id;
  return next();
});

function validateName(request, response, next) {
  const body = request.body;
  const name = typeof body?.name === 'string' ? body.name.trim() : null;
  if (!isText(name, 120) || Object.keys(body).length !== 1) {
    return response.status(400).json({ error: 'Supply only a name of 1 to 120 characters' });
  }
  request.categoryName = name;
  return next();
}

categoriesRouter.get('/', async (_request, response) => {
  const { rows: categories } = await pool.query(
    `SELECT ${categoryColumns} FROM categories ORDER BY name, id`,
  );
  return response.json({ categories });
});

categoriesRouter.get('/:id', async (request, response) => {
  const { rows: [category] } = await pool.query(
    `SELECT ${categoryColumns} FROM categories WHERE id = $1`,
    [request.categoryId],
  );
  if (!category) return response.status(404).json({ error: 'Category not found' });
  return response.json({ category });
});

categoriesRouter.post('/', requireManagement, validateName, async (request, response) => {
  const { rows: [category] } = await pool.query(
    `INSERT INTO categories (name) VALUES ($1) RETURNING ${categoryColumns}`,
    [request.categoryName],
  );
  return response.location(`/api/categories/${category.id}`).status(201).json({ category });
});

categoriesRouter.patch('/:id', requireManagement, validateName, async (request, response) => {
  const { rows: [category] } = await pool.query(
    `UPDATE categories SET name = $1 WHERE id = $2 RETURNING ${categoryColumns}`,
    [request.categoryName, request.categoryId],
  );
  if (!category) return response.status(404).json({ error: 'Category not found' });
  return response.json({ category });
});

categoriesRouter.delete('/:id', requireManagement, async (request, response) => {
  const result = await pool.query('DELETE FROM categories WHERE id = $1', [request.categoryId]);
  if (result.rowCount === 0) return response.status(404).json({ error: 'Category not found' });
  return response.status(204).end();
});

categoriesRouter.use((error, _request, response, next) => {
  if (error.code === '23505' && error.constraint === 'categories_name_key') {
    return response.status(409).json({ error: 'Category name already exists' });
  }
  if (error.code === '23503' && error.constraint === 'products_category_id_fkey') {
    return response.status(409).json({ error: 'Category is referenced by a product' });
  }
  return next(error);
});
