import { pool } from '../db/pool.js';

const forecastDays = 7;
const safetyStockDays = 2;
const quantityScale = 1000n;
const forecastDayCount = BigInt(forecastDays);
const demandDenominator = quantityScale * forecastDayCount;

function sum(values) {
  return values.reduce((total, value) => total + value, 0n);
}

function ceilUnits(demandNumerator) {
  return (demandNumerator + demandDenominator - 1n) / demandDenominator;
}

function formatDemand(demandNumerator) {
  // Round the exact rational demand to three decimal places for display.
  const milliUnits = (demandNumerator + forecastDayCount / 2n) / forecastDayCount;
  return `${milliUnits / quantityScale}.${String(milliUnits % quantityScale).padStart(3, '0')}`;
}

function calculateRecommendation(predictions, leadTimeDays, quantityOnHand) {
  // PostgreSQL numeric(12,3) values arrive as decimal strings. Use integer
  // thousandths and a common denominator of seven to retain exact arithmetic.
  const quantities = predictions.map((quantity) => BigInt(quantity.replace('.', '')));
  const forecastTotal = sum(quantities);

  function demandForDays(days) {
    const withinForecast = sum(quantities.slice(0, Math.min(days, forecastDays)));
    const extraDays = BigInt(Math.max(0, days - forecastDays));
    // Extend the seven-day mean only when the requested horizon exceeds the forecast.
    return withinForecast * forecastDayCount + extraDays * forecastTotal;
  }

  const leadTimeDemand = demandForDays(leadTimeDays);
  const safetyStock = ceilUnits(BigInt(safetyStockDays) * forecastTotal);
  const reorderPoint = ceilUnits(leadTimeDemand) + safetyStock;
  const targetStock = ceilUnits(demandForDays(leadTimeDays + forecastDays)) + safetyStock;
  const stock = BigInt(quantityOnHand);
  const shouldReorder = stock <= reorderPoint && stock < targetStock;

  return {
    forecastDemand7Days: formatDemand(forecastTotal * forecastDayCount),
    averageDailyDemand: formatDemand(forecastTotal),
    leadTimeDemand: formatDemand(leadTimeDemand),
    safetyStock: safetyStock.toString(),
    reorderPoint: reorderPoint.toString(),
    targetStock: targetStock.toString(),
    shouldReorder,
    recommendedOrderQuantity: (shouldReorder ? targetStock - stock : 0n).toString(),
  };
}

export async function getReorderRecommendation(productId) {
  // Read current inventory, product settings and the latest forecast in one
  // database statement so all values belong to the same snapshot.
  const { rows } = await pool.query(
    `SELECT p.id AS "productId", p.lead_time_days AS "leadTimeDays",
       i.quantity_on_hand AS "quantityOnHand",
       to_char(statement_timestamp() AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS "asOfDate",
       latest.run_at AS "forecastRunAt",
       to_char(latest.run_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS "forecastRunDate",
       latest.model_name AS "modelName", latest.predicted_quantity AS "predictedQuantity"
     FROM products AS p
     LEFT JOIN inventory AS i ON i.product_id = p.id
     LEFT JOIN LATERAL (
       SELECT run_at, forecast_date, model_name, predicted_quantity
       FROM forecasts
       WHERE product_id = p.id AND run_at = (SELECT max(run_at) FROM forecasts WHERE product_id = p.id)
     ) AS latest ON true
     WHERE p.id = $1 AND p.deleted_at IS NULL
     ORDER BY latest.forecast_date`,
    [productId],
  );
  if (!rows.length) return null;

  const { leadTimeDays, quantityOnHand, asOfDate, forecastRunAt, forecastRunDate, modelName } = rows[0];
  const recommendation = {
    productId, quantityOnHand, leadTimeDays, asOfDate, forecastRunAt, modelName,
    safetyStockDays, reviewPeriodDays: forecastDays,
    status: 'available',
    forecastDemand7Days: null,
    averageDailyDemand: null,
    leadTimeDemand: null,
    safetyStock: null,
    reorderPoint: null,
    targetStock: null,
    shouldReorder: null,
    recommendedOrderQuantity: null,
  };

  if (quantityOnHand === null) return { ...recommendation, status: 'inventory_unavailable' };
  if (forecastRunAt === null) return { ...recommendation, status: 'forecast_required' };
  if (forecastRunDate !== asOfDate) return { ...recommendation, status: 'forecast_stale' };
  if (rows.length !== forecastDays) return { ...recommendation, status: 'forecast_incomplete' };

  return {
    ...recommendation,
    ...calculateRecommendation(rows.map((row) => row.predictedQuantity), leadTimeDays, quantityOnHand),
  };
}
