export type ForecastModel = 'moving_average' | 'seasonal_naive' | 'random_forest'

export type Forecast = {
  productId: number
  runAt: string
  modelName: ForecastModel
  mae: string | null
  rmse: string | null
  predictions: { forecastDate: string; predictedQuantity: string }[]
}

export type DemandHistory = {
  productId: number
  asOfDate: string
  actuals: { date: string; quantity: string }[]
}

export type RecommendationStatus =
  | 'available'
  | 'forecast_required'
  | 'forecast_stale'
  | 'forecast_incomplete'
  | 'inventory_unavailable'

export type Recommendation = {
  productId: number
  quantityOnHand: number | null
  leadTimeDays: number
  asOfDate: string
  forecastRunAt: string | null
  modelName: ForecastModel | null
  safetyStockDays: number
  reviewPeriodDays: number
  status: RecommendationStatus
  forecastDemand7Days: string | null
  averageDailyDemand: string | null
  leadTimeDemand: string | null
  safetyStock: string | null
  reorderPoint: string | null
  targetStock: string | null
  shouldReorder: boolean | null
  recommendedOrderQuantity: string | null
}

export type ForecastView = {
  forecast: Forecast | null
  history: DemandHistory
  recommendation: Recommendation
}
