import { config } from '../config.js';
import { pool } from '../db/pool.js';

const horizon = 7;
const modelNames = ['moving_average', 'seasonal_naive', 'random_forest'];
const isQuantity = (value) => typeof value === 'string' && /^\d{1,9}\.\d{3}$/.test(value);

export class ForecastError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function validResponse(result, productId, runDate) {
  if (!result || result.productId !== productId || result.runDate !== runDate ||
      !modelNames.includes(result.modelName) || !Array.isArray(result.predictions) ||
      result.predictions.length !== horizon) return false;

  const hasMetrics = isQuantity(result.mae) && isQuantity(result.rmse);
  const fallback = result.modelName === 'moving_average' && result.mae === null && result.rmse === null;
  if (!hasMetrics && !fallback) return false;

  const expected = new Date(`${runDate}T00:00:00Z`);
  return result.predictions.every((point) => {
    expected.setUTCDate(expected.getUTCDate() + 1);
    return point && point.forecastDate === expected.toISOString().slice(0, 10) &&
      isQuantity(point.predictedQuantity);
  });
}

async function requestForecast(productId, runDate) {
  let response;
  try {
    response = await fetch(new URL('/forecast', config.mlServiceUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId, runDate }),
      signal: AbortSignal.timeout(config.mlServiceTimeoutMs),
      redirect: 'error',
    });
  } catch {
    throw new ForecastError(503, 'Forecast service unavailable');
  }

  if (response.status === 404) throw new ForecastError(404, 'Active product not found');
  if (response.status === 422) throw new ForecastError(422, 'Unable to forecast with the available demand history');
  if (response.status >= 500) throw new ForecastError(503, 'Forecast service unavailable');
  if (!response.ok) throw new ForecastError(502, 'Unexpected forecast service response');

  let result;
  try {
    result = await response.json();
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      throw new ForecastError(503, 'Forecast service unavailable');
    }
    throw new ForecastError(502, 'Invalid forecast service response');
  }
  if (!validResponse(result, productId, runDate)) {
    throw new ForecastError(502, 'Invalid forecast service response');
  }
  return result;
}

function formatForecast(rows) {
  if (!rows.length) return null;
  const { productId, runAt, modelName, mae, rmse } = rows[0];
  return {
    productId, runAt, modelName, mae, rmse,
    predictions: rows.map(({ forecastDate, predictedQuantity }) => ({ forecastDate, predictedQuantity })),
  };
}

const forecastColumns = `
  product_id AS "productId", run_at AS "runAt", model_name AS "modelName", mae, rmse,
  to_char(forecast_date, 'YYYY-MM-DD') AS "forecastDate", predicted_quantity AS "predictedQuantity"
`;

export async function generateForecast(productId) {
  const { rows: [product] } = await pool.query(
    `SELECT id, statement_timestamp()::text AS "runAt",
       to_char(statement_timestamp() AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS "runDate"
     FROM products WHERE id = $1 AND deleted_at IS NULL`,
    [productId],
  );
  if (!product) throw new ForecastError(404, 'Active product not found');

  // Keep database locks out of the potentially slow model evaluation.
  const result = await requestForecast(productId, product.runDate);
  const { rows } = await pool.query(
    `WITH active_product AS (
       SELECT id FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE
     )
     INSERT INTO forecasts (product_id, run_at, forecast_date, predicted_quantity, model_name, mae, rmse)
     SELECT active_product.id, $2::timestamptz, point.forecast_date, point.predicted_quantity, $3, $4, $5
     FROM active_product
     CROSS JOIN unnest($6::date[], $7::numeric[]) AS point(forecast_date, predicted_quantity)
     RETURNING ${forecastColumns}`,
    [productId, product.runAt, result.modelName, result.mae, result.rmse,
      result.predictions.map((point) => point.forecastDate),
      result.predictions.map((point) => point.predictedQuantity)],
  );
  if (!rows.length) throw new ForecastError(404, 'Active product not found');

  rows.sort((left, right) => left.forecastDate.localeCompare(right.forecastDate));
  return formatForecast(rows);
}

export async function getLatestForecast(productId) {
  const { rows } = await pool.query(
    `SELECT latest.*
     FROM products AS p
     LEFT JOIN LATERAL (
       SELECT ${forecastColumns} FROM forecasts
       WHERE product_id = p.id AND run_at = (SELECT max(run_at) FROM forecasts WHERE product_id = p.id)
     ) AS latest ON true
     WHERE p.id = $1 AND p.deleted_at IS NULL
     ORDER BY latest."forecastDate"`,
    [productId],
  );
  if (!rows.length) throw new ForecastError(404, 'Active product not found');
  return rows[0].productId === null ? null : formatForecast(rows);
}

export async function getDemandHistory(productId) {
  const { rows: [history] } = await pool.query(
    `WITH period AS (
       SELECT p.id AS product_id,
              (statement_timestamp() AT TIME ZONE 'Asia/Bangkok')::date AS as_of_date,
              greatest((p.created_at AT TIME ZONE 'Asia/Bangkok')::date,
                       (statement_timestamp() AT TIME ZONE 'Asia/Bangkok')::date - 14) AS start_date
       FROM products AS p
       WHERE p.id = $1 AND p.deleted_at IS NULL
     ), daily_sales AS (
       SELECT (s.sold_at AT TIME ZONE 'Asia/Bangkok')::date AS sale_date,
              sum(i.quantity::numeric) AS quantity
       FROM period AS p
       JOIN sale_items AS i ON i.product_id = p.product_id
       JOIN sales AS s ON s.id = i.sale_id
       WHERE s.sold_at >= (p.start_date::timestamp AT TIME ZONE 'Asia/Bangkok')
         AND s.sold_at < (p.as_of_date::timestamp AT TIME ZONE 'Asia/Bangkok')
       GROUP BY sale_date
     )
     SELECT p.product_id AS "productId", to_char(p.as_of_date, 'YYYY-MM-DD') AS "asOfDate",
            coalesce((
              SELECT jsonb_agg(jsonb_build_object(
                'date', to_char(p.start_date + offsets.day_offset, 'YYYY-MM-DD'),
                'quantity', coalesce(d.quantity, 0)::text
              ) ORDER BY offsets.day_offset)
              FROM generate_series(0, p.as_of_date - p.start_date - 1) AS offsets(day_offset)
              LEFT JOIN daily_sales AS d ON d.sale_date = p.start_date + offsets.day_offset
            ), '[]'::jsonb) AS actuals
     FROM period AS p`,
    [productId],
  );
  if (!history) throw new ForecastError(404, 'Active product not found');
  return history;
}
