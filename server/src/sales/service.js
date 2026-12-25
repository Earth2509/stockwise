import { randomUUID } from 'node:crypto';
import { pool } from '../db/pool.js';
import { salesOwnerId } from '../auth/authorization.js';

const saleSummaryColumns = `
  s.id, s.sale_number AS "saleNumber", s.sold_at AS "soldAt", s.created_by AS "createdBy",
  totals."itemCount", totals."totalAmount"`;

// All sale responses, including keyed retries, use the same role-specific projection.
function summaryColumns(user) {
  return user.role === 'staff' ? saleSummaryColumns : `${saleSummaryColumns}, totals."totalCost", totals."grossProfit"`;
}

const saleTotalsJoin = `
  CROSS JOIN LATERAL (
    SELECT count(*)::integer AS "itemCount",
           coalesce(sum(quantity * unit_price), 0.00)::text AS "totalAmount",
           coalesce(sum(quantity * unit_cost), 0.00)::text AS "totalCost",
           coalesce(sum(quantity * (unit_price - unit_cost)), 0.00)::text AS "grossProfit"
    FROM sale_items WHERE sale_id = s.id
  ) AS totals`;

export class SaleError extends Error {
  constructor(status, message, productId) {
    super(message);
    this.status = status;
    this.productId = productId;
  }
}

export async function listSales({ limit, offset }, user) {
  const { rows } = await pool.query(
    `SELECT ${summaryColumns(user)}
     FROM (
       SELECT id, sale_number, sold_at, created_by FROM sales
       WHERE ($3::integer IS NULL OR created_by = $3)
       ORDER BY sold_at DESC, id DESC LIMIT $1 OFFSET $2
     ) AS s
     ${saleTotalsJoin}
     ORDER BY s.sold_at DESC, s.id DESC`,
    [limit, offset, salesOwnerId(user)],
  );
  return rows;
}

export async function getSale(db, saleId, user) {
  const { rows: [sale] } = await db.query(
    `SELECT ${summaryColumns(user)}
     FROM sales AS s ${saleTotalsJoin}
     WHERE s.id = $1 AND ($2::integer IS NULL OR s.created_by = $2)`,
    [saleId, salesOwnerId(user)],
  );
  if (!sale) return null;

  const costColumn = user.role === 'staff' ? '' : ', i.unit_cost AS "unitCost"';
  const { rows: items } = await db.query(
    `SELECT i.product_id AS "productId", i.product_sku AS sku, i.product_name AS name, i.quantity,
            i.unit_price AS "unitPrice"${costColumn},
            (i.quantity * i.unit_price)::text AS "lineTotal"
     FROM sale_items AS i
     WHERE i.sale_id = $1
     ORDER BY i.product_id`,
    [saleId],
  );
  return { ...sale, items };
}

async function getPreviousSale(client, user, idempotencyKey, items) {
  // Serialize requests for this user and key before checking committed sales.
  // A hash collision only makes unrelated keys wait. The lookup uses the full key.
  await client.query('SELECT pg_advisory_xact_lock($1::integer, hashtext($2))', [user.id, idempotencyKey]);
  const { rows: [existing] } = await client.query(
    'SELECT id FROM sales WHERE created_by = $1 AND idempotency_key = $2', [user.id, idempotencyKey],
  );
  if (!existing) return null;

  const sale = await getSale(client, existing.id, user);
  // The route combines duplicate lines and orders by product ID, like getSale.
  if (sale.items.length !== items.length || items.some(({ productId, quantity }, index) => (
    sale.items[index].productId !== productId || sale.items[index].quantity !== quantity
  ))) {
    throw new SaleError(409, 'Idempotency-Key already used for a different sale');
  }
  return sale;
}

export async function createSale(items, user, idempotencyKey = null) {
  const client = await pool.connect();
  let releaseError;
  try {
    // Read Committed gives the sale lookup a fresh snapshot after waiting for the key.
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');

    if (idempotencyKey !== null) {
      const previousSale = await getPreviousSale(client, user, idempotencyKey, items);
      if (previousSale) {
        await client.query('COMMIT');
        return previousSale;
      }
    }

    // Lock all product rows in a consistent order before changing inventory.
    const productIds = items.map(({ productId }) => productId);
    const { rows: products } = await client.query(
      `SELECT id, name, sku, unit_price, unit_cost FROM products
       WHERE id = ANY($1::integer[]) AND deleted_at IS NULL
       ORDER BY id FOR UPDATE`,
      [productIds],
    );
    const productsById = new Map(products.map((product) => [product.id, product]));
    for (const productId of productIds) {
      if (!productsById.has(productId)) {
        throw new SaleError(422, 'Product does not exist or is inactive', productId);
      }
    }

    const { rows: [header] } = await client.query(
      `INSERT INTO sales (sale_number, sold_at, created_by, idempotency_key)
       VALUES ($1, clock_timestamp(), $2, $3) RETURNING id`,
      [`SALE-${randomUUID()}`, user.id, idempotencyKey],
    );
    const saleId = header.id;

    for (const { productId, quantity } of items) {
      const { name, sku, unit_price: unitPrice, unit_cost: unitCost } = productsById.get(productId);

      const { rows: [balance] } = await client.query(
        `UPDATE inventory
         SET quantity_on_hand = quantity_on_hand - $2, updated_at = clock_timestamp()
         WHERE product_id = $1 AND $2::integer > 0 AND quantity_on_hand >= $2
         RETURNING quantity_on_hand + $2 AS balance_before,
                   quantity_on_hand AS balance_after`,
        [productId, quantity],
      );
      if (!balance) {
        throw new SaleError(409, 'Insufficient stock or unavailable inventory', productId);
      }

      await client.query(
        `INSERT INTO sale_items (sale_id, product_id, product_name, product_sku, quantity, unit_price, unit_cost)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [saleId, productId, name, sku, quantity, unitPrice, unitCost],
      );

      await client.query(
        `INSERT INTO stock_movements (
           product_id, sale_id, movement_type, quantity, balance_before, balance_after, occurred_at, created_by
         )
         SELECT product_id, $2, 'SALE', $3, $4, $5, updated_at, $6
         FROM inventory WHERE product_id = $1`,
        [productId, saleId, quantity, balance.balance_before, balance.balance_after, user.id],
      );
    }

    const sale = await getSale(client, saleId, user);
    await client.query('COMMIT');
    return sale;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      releaseError = rollbackError;
      console.error('Sale transaction rollback failed:', rollbackError.code ?? rollbackError.name);
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}
