import { formatQuantity } from '../inventory/format'
import type { ForecastModel } from './types'

export const modelLabels: Record<ForecastModel, string> = {
  moving_average: 'Moving Average',
  seasonal_naive: 'Seasonal Naive',
  random_forest: 'Random Forest',
}

export function formatForecastQuantity(value: string | number | null) {
  if (value === null) return '—'
  if (typeof value === 'number') return formatQuantity(value)

  const [whole, fraction] = value.split('.')
  const formatted = formatQuantity(BigInt(whole))
  return fraction === undefined ? formatted : `${formatted}.${fraction}`
}
