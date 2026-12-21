import { RefreshCw, TrendingUp } from 'lucide-react'
import { lazy, Suspense, useCallback, useState } from 'react'
import { ErrorNotice, ListError, ListLoading, primaryButton, secondaryButton } from '../catalog/CatalogControls'
import type { Product } from '../catalog/types'
import { formatDashboardDate } from '../dashboard/dates'
import { formatMovementDate } from '../inventory/format'
import { ApiError, useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiMutation } from '../lib/useApiMutation'
import { useApiQuery } from '../lib/useApiQuery'
import { formatForecastQuantity, modelLabels } from './format'
import { RecommendationPanel } from './RecommendationPanel'
import type { DemandHistory, Forecast, ForecastView, Recommendation } from './types'

const DemandChart = lazy(() => import('./DemandChart'))

export function ForecastProduct({ product }: { product: Product }) {
  const request = useAuthenticatedApi()
  const mutation = useApiMutation()
  const [notice, setNotice] = useState('')
  const load = useCallback(async (signal: AbortSignal): Promise<ForecastView> => {
    const [forecast, history, reorder] = await Promise.all([
      request<{ forecast: Forecast | null }>(`/forecasts/${product.id}`, { signal }),
      request<{ history: DemandHistory }>(`/forecasts/${product.id}/history`, { signal }),
      request<{ recommendation: Recommendation }>(`/reorder-recommendations/${product.id}`, { signal }),
    ])
    return { forecast: forecast.forecast, history: history.history, recommendation: reorder.recommendation }
  }, [request, product.id])
  const query = useApiQuery(load)
  const data = query.result.status === 'success' ? query.result.data : null
  const canGenerate = data !== null && data.history.actuals.length >= 7
  const synchronized = data !== null &&
    (data.forecast?.runAt ?? null) === data.recommendation.forecastRunAt &&
    data.history.asOfDate === data.recommendation.asOfDate

  function refresh() {
    setNotice('')
    mutation.clearError()
    query.reload()
  }

  function generate() {
    if (!canGenerate || mutation.busy) return
    setNotice('')
    void mutation.run(async (signal) => {
      try {
        return await request<{ forecast: Forecast }>(`/forecasts/${product.id}`, {
          method: 'POST', signal, timeoutMs: 125_000,
        })
      } catch (error) {
        if (error instanceof ApiError && error.status === 503) {
          throw new ApiError(503, 'The forecast service is unavailable. Check the ML service and try again.')
        }
        throw error
      }
    }, () => {
      setNotice('Forecast generated successfully.')
      query.reload()
    })
  }

  return (
    <div className="space-y-5">
      <section aria-label="Forecast controls" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold wrap-anywhere text-slate-900">{product.name}</h2>
          <p className="mt-1 text-sm wrap-anywhere text-slate-600">{product.sku}</p>
          {data && !canGenerate && (
            <p className="mt-2 text-sm text-amber-800">Only {data.history.actuals.length} completed days are available. At least 7 days are required to generate a forecast.</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={mutation.busy || query.result.status === 'loading'} onClick={refresh} className={secondaryButton}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh data
          </button>
          <button type="button" disabled={!canGenerate || mutation.busy} onClick={generate} className={primaryButton}>
            <TrendingUp size={17} aria-hidden="true" /> {mutation.busy ? 'Generating…' : 'Generate forecast'}
          </button>
        </div>
      </section>
      {mutation.busy && <p role="status" className="rounded-lg border border-stockwise-100 bg-stockwise-100 p-3 text-sm text-stockwise-800">Evaluating demand and saving the forecast. This may take a moment.</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {mutation.error && <ErrorNotice message={mutation.error} />}
      {query.result.status === 'loading' && <ListLoading label="forecast and recommendation" />}
      {query.result.status === 'error' && <ListError message={query.result.message} onRetry={refresh} />}
      {data && (
        <>
          <p className="text-sm font-medium text-slate-600">Business date {formatDashboardDate(data.history.asOfDate)} · Asia/Bangkok</p>
          {synchronized ? (
            <RecommendationPanel recommendation={data.recommendation} />
          ) : (
            <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              The forecast or business date changed while this view loaded. Refresh data for a matching recommendation.
            </div>
          )}
          <section aria-labelledby="model-evaluation-title" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 id="model-evaluation-title" className="text-lg font-semibold text-slate-900">Forecast model</h2>
            {data.forecast ? (
              <>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg bg-stockwise-100 p-3">
                    <p className="text-xs font-medium text-stockwise-800">Selected model</p>
                    <p className="mt-1 font-semibold text-stockwise-950">{modelLabels[data.forecast.modelName]}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs font-medium text-slate-600">MAE (units)</p>
                    <p className="mt-1 font-semibold text-slate-900 tabular-nums">{data.forecast.mae === null ? 'Not evaluated' : formatForecastQuantity(data.forecast.mae)}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs font-medium text-slate-600">RMSE (units)</p>
                    <p className="mt-1 font-semibold text-slate-900 tabular-nums">{data.forecast.rmse === null ? 'Not evaluated' : formatForecastQuantity(data.forecast.rmse)}</p>
                  </div>
                </div>
                <p className="mt-3 text-sm text-slate-600">Saved {formatMovementDate(data.forecast.runAt)} (Bangkok). {data.forecast.mae === null ? 'The available history supports the Moving Average baseline; model comparison needs more observations.' : 'Error metrics are from the chronological test period.'}</p>
              </>
            ) : (
              <p className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">No saved forecast. Generate a forecast when sufficient history is available.</p>
            )}
          </section>
          <Suspense fallback={<ListLoading label="demand chart" />}>
            <DemandChart history={data.history} forecast={data.forecast} />
          </Suspense>
        </>
      )}
    </div>
  )
}
