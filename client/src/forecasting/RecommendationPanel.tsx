import { PackageCheck, ShoppingCart } from 'lucide-react'
import { formatForecastQuantity } from './format'
import type { Recommendation, RecommendationStatus } from './types'

const statusMessages: Record<Exclude<RecommendationStatus, 'available'>, string> = {
  forecast_required: 'A saved forecast is required before a reorder recommendation can be calculated.',
  forecast_stale: 'The saved forecast is from another business date. Generate a fresh forecast for current reorder guidance.',
  forecast_incomplete: 'The saved forecast is incomplete. Generate a complete seven-day forecast.',
  inventory_unavailable: 'This product has no inventory record. Reorder guidance is unavailable.',
}

function Metric({ label, value, accent = false }: { label: string; value: string | number | null; accent?: boolean }) {
  return (
    <div className={`min-w-0 rounded-lg border p-4 ${accent ? 'border-stockwise-100 bg-stockwise-100' : 'border-slate-200 bg-slate-50'}`}>
      <dt className="text-xs font-semibold text-slate-600">{label}</dt>
      <dd className="mt-2 text-2xl font-semibold wrap-anywhere text-slate-900 tabular-nums sm:text-3xl">{formatForecastQuantity(value)}</dd>
    </div>
  )
}

export function RecommendationPanel({ recommendation }: { recommendation: Recommendation }) {
  const available = recommendation.status === 'available'

  return (
    <section aria-labelledby="recommendation-title" className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="recommendation-title" className="text-lg font-semibold text-slate-900">Reorder recommendation</h2>
          <p className="mt-1 text-sm text-slate-600">Quantities in units. Calculated from current inventory and the latest forecast.</p>
        </div>
        {available && (
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${recommendation.shouldReorder ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
            {recommendation.shouldReorder ? <ShoppingCart size={16} aria-hidden="true" /> : <PackageCheck size={16} aria-hidden="true" />}
            {recommendation.shouldReorder ? 'Reorder recommended' : 'No reorder needed'}
          </span>
        )}
      </div>
      {recommendation.status !== 'available' && <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{statusMessages[recommendation.status]}</p>}
      <dl className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="On hand" value={recommendation.quantityOnHand} />
        <Metric label="Reorder point" value={recommendation.reorderPoint} />
        <Metric label="Suggested order" value={recommendation.recommendedOrderQuantity} accent={recommendation.shouldReorder === true} />
        <Metric label="Target stock" value={recommendation.targetStock} />
      </dl>
      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-slate-200 pt-4 text-sm sm:grid-cols-3">
        {[
          ['7-day demand', recommendation.forecastDemand7Days],
          ['Average daily demand', recommendation.averageDailyDemand],
          ['Lead time (days)', recommendation.leadTimeDays],
          ['Lead-time demand', recommendation.leadTimeDemand],
          ['Safety stock', recommendation.safetyStock],
          ['Review period (days)', recommendation.reviewPeriodDays],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-slate-600">{label}</dt>
            <dd className="mt-1 font-semibold wrap-anywhere text-slate-900 tabular-nums">{formatForecastQuantity(value)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs leading-relaxed text-slate-500">Safety stock covers {recommendation.safetyStockDays} days of average demand. Demand beyond the seven forecast days uses their average.</p>
    </section>
  )
}
