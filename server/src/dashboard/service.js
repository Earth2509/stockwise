import { pool } from '../db/pool.js';
import { salesOwnerId } from '../auth/authorization.js';

const businessTimeZone = 'Asia/Bangkok';

function staffTotals({ saleCount, unitsSold, revenue }) {
  return { saleCount, unitsSold, revenue };
}

export async function getDashboard(startDate, endDate, user) {
  // A single statement gives all dashboard sections the same database snapshot.
  const { rows: [row] } = await pool.query(
    `WITH period AS (
       SELECT coalesce($1::date, (statement_timestamp() AT TIME ZONE $3::text)::date - 6) AS start_date,
              coalesce($2::date, (statement_timestamp() AT TIME ZONE $3::text)::date) AS end_date
     ), sales_in_period AS (
       SELECT s.id, (s.sold_at AT TIME ZONE $3::text)::date AS sale_date
       FROM sales AS s CROSS JOIN period AS p
       WHERE s.sold_at >= (p.start_date::timestamp AT TIME ZONE $3::text)
         AND s.sold_at < ((p.end_date + 1)::timestamp AT TIME ZONE $3::text)
         AND ($4::integer IS NULL OR s.created_by = $4)
     ), daily_totals AS (
       SELECT s.sale_date, count(DISTINCT s.id)::integer AS sale_count,
              coalesce(sum(i.quantity::numeric), 0) AS units_sold,
              coalesce(sum(i.quantity * i.unit_price), 0.00) AS revenue,
              coalesce(sum(i.quantity * i.unit_cost), 0.00) AS cost
       FROM sales_in_period AS s LEFT JOIN sale_items AS i ON i.sale_id = s.id
       GROUP BY s.sale_date
     ), daily_rows AS (
       SELECT p.start_date + offsets.day_offset AS sale_date,
              coalesce(d.sale_count, 0) AS sale_count,
              coalesce(d.units_sold, 0) AS units_sold,
              coalesce(d.revenue, 0.00) AS revenue,
              coalesce(d.cost, 0.00) AS cost
       FROM period AS p
       CROSS JOIN LATERAL generate_series(0, p.end_date - p.start_date) AS offsets(day_offset)
       LEFT JOIN daily_totals AS d ON d.sale_date = p.start_date + offsets.day_offset
     ), product_totals AS (
       SELECT i.product_id, sum(i.quantity::numeric) AS units_sold,
              sum(i.quantity * i.unit_price) AS revenue
       FROM sales_in_period AS s JOIN sale_items AS i ON i.sale_id = s.id
       GROUP BY i.product_id
     ), top_products AS (
       SELECT t.product_id, p.sku, p.name, t.units_sold, t.revenue
       FROM product_totals AS t JOIN products AS p ON p.id = t.product_id
       ORDER BY t.units_sold DESC, t.revenue DESC, t.product_id
       LIMIT 5
     ), active_inventory AS (
       SELECT p.id AS product_id, p.sku, p.name, p.low_stock_threshold, i.quantity_on_hand
       FROM products AS p LEFT JOIN inventory AS i ON i.product_id = p.id
       WHERE p.deleted_at IS NULL
     ), low_stock AS (
       SELECT product_id, sku, name, low_stock_threshold, quantity_on_hand
       FROM active_inventory
       WHERE quantity_on_hand <= low_stock_threshold
       ORDER BY quantity_on_hand, product_id
       LIMIT 10
     )
     SELECT to_char(p.start_date, 'YYYY-MM-DD') AS "startDate",
            to_char(p.end_date, 'YYYY-MM-DD') AS "endDate",
            (SELECT jsonb_build_object(
               'saleCount', coalesce(sum(sale_count), 0)::integer,
               'unitsSold', coalesce(sum(units_sold), 0)::text,
               'revenue', coalesce(sum(revenue), 0.00)::text,
               'cost', coalesce(sum(cost), 0.00)::text,
               'grossProfit', (coalesce(sum(revenue), 0.00) - coalesce(sum(cost), 0.00))::text
             ) FROM daily_totals) AS "salesSummary",
            (SELECT jsonb_build_object(
               'activeProductCount', count(*)::integer,
               'lowStockCount', count(*) FILTER (WHERE quantity_on_hand <= low_stock_threshold)::integer,
               'outOfStockCount', count(*) FILTER (WHERE quantity_on_hand = 0)::integer
             ) FROM active_inventory) AS "inventorySummary",
            (SELECT jsonb_agg(jsonb_build_object(
               'date', to_char(sale_date, 'YYYY-MM-DD'),
               'saleCount', sale_count,
               'unitsSold', units_sold::text,
               'revenue', revenue::text,
               'cost', cost::text,
               'grossProfit', (revenue - cost)::text
             ) ORDER BY sale_date) FROM daily_rows) AS "dailySales",
            (SELECT coalesce(jsonb_agg(jsonb_build_object(
               'productId', product_id,
               'sku', sku,
               'name', name,
               'unitsSold', units_sold::text,
               'revenue', revenue::text
             ) ORDER BY units_sold DESC, revenue DESC, product_id), '[]'::jsonb)
             FROM top_products) AS "topProducts",
            (SELECT coalesce(jsonb_agg(jsonb_build_object(
               'productId', product_id,
               'sku', sku,
               'name', name,
               'quantityOnHand', quantity_on_hand,
               'lowStockThreshold', low_stock_threshold
             ) ORDER BY quantity_on_hand, product_id), '[]'::jsonb)
             FROM low_stock) AS "lowStockProducts"
     FROM period AS p`,
    [startDate, endDate, businessTimeZone, salesOwnerId(user)],
  );

  const staff = user.role === 'staff';
  const salesSummary = staff ? staffTotals(row.salesSummary) : row.salesSummary;
  const dailySales = staff
    ? row.dailySales.map((day) => ({ date: day.date, ...staffTotals(day) }))
    : row.dailySales;

  return {
    period: { startDate: row.startDate, endDate: row.endDate, timeZone: businessTimeZone },
    summary: { ...salesSummary, ...row.inventorySummary },
    dailySales,
    topProducts: row.topProducts,
    lowStockProducts: row.lowStockProducts,
  };
}
