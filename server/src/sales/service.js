import { randomUUID } from 'node:crypto';
import { pool } from '../db/pool.js';

const saleSummaryColumns = `
  s.id, s.sale_number AS "saleNumber", s.sold_at AS "soldAt", s.created_by AS "createdBy",
  totals."itemCount", totals."totalAmount", totals."totalCost", totals."grossProfit"`;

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

export async function listSales({ limit, offset }) {
  const { rows } = await pool.query(
    `SELECT ${saleSummaryColumns}
     FROM (
       SELECT id, sale_number, sold_at, created_by FROM sales
       ORDER BY sold_at DESC, id DESC LIMIT $1 OFFSET $2
     ) AS s
     ${saleTotalsJoin}
     ORDER BY s.sold_at DESC, s.id DESC`,
    [limit, offset],
  );
  return rows;
}

export async function getSale(db, saleId) {
  const { rows: [sale] } = await db.query(
    `SELECT ${saleSummaryColumns}
     FROM sales AS s ${saleTotalsJoin}
     WHERE s.id = $1`,
    [saleId],
  );
  if (!sale) return null;

  const { rows: items } = await db.query(
    `SELECT i.product_id AS "productId", i.product_sku AS sku, i.product_name AS name, i.quantity,
            i.unit_price AS "unitPrice", i.unit_cost AS "unitCost",
            (i.quantity * i.unit_price)::text AS "lineTotal"
     FROM sale_items AS i
     WHERE i.sale_id = $1
     ORDER BY i.product_id`,
    [saleId],
  );
  return { ...sale, items };
}

export async function createSale(items, adminId) {
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query('BEGIN');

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
      'INSERT INTO sales (sale_number, sold_at, created_by) VALUES ($1, clock_timestamp(), $2) RETURNING id',
      [`SALE-${randomUUID()}`, adminId],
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
        [productId, saleId, quantity, balance.balance_before, balance.balance_after, adminId],
      );
    }

    const sale = await getSale(client, saleId);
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
