import { ArrowUpRight, CalendarDays, RefreshCw } from 'lucide-react'
import { lazy, Suspense, useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router'
import { CatalogHeading, ErrorNotice, ListError, ListLoading, fieldClass, labelClass, primaryButton, secondaryButton } from '../catalog/CatalogControls'
import { InventoryOverview, SalesSummary } from '../dashboard/DashboardOverview'
import { formatDashboardDate, validateDateRange } from '../dashboard/dates'
import type { Dashboard, DateRange } from '../dashboard/types'
import { useCurrentUser } from '../auth/context'
import { sectionsFor } from '../layouts/sections'
import { useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiQuery } from '../lib/useApiQuery'

const emptyRange: DateRange = { startDate: '', endDate: '' }
const DashboardCharts = lazy(() => import('../dashboard/DashboardCharts'))

export function DashboardPage() {
  const { role } = useCurrentUser()
  const request = useAuthenticatedApi()
  const [appliedRange, setAppliedRange] = useState<DateRange | null>(null)
  const [draft, setDraft] = useState<DateRange | null>(null)
  const [validationError, setValidationError] = useState('')

  const loadDashboard = useCallback((signal: AbortSignal) => {
    const query = appliedRange ? `?${new URLSearchParams(appliedRange)}` : ''
    return request<Dashboard>(`/dashboard${query}`, { signal })
  }, [request, appliedRange])
  const query = useApiQuery(loadDashboard)
  const dashboard = query.result.status === 'success' ? query.result.data : null
  const displayedRange = draft ?? dashboard?.period ?? appliedRange ?? emptyRange

  function updateDate(field: keyof DateRange, value: string) {
    setDraft({ ...displayedRange, [field]: value })
    setValidationError('')
  }

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const error = validateDateRange(displayedRange)
    setValidationError(error)
    if (error) return
    setAppliedRange({ startDate: displayedRange.startDate, endDate: displayedRange.endDate })
    setDraft(null)
  }

  function resetRange() {
    setDraft(null)
    setValidationError('')
    if (appliedRange === null) query.reload()
    else setAppliedRange(null)
  }

  return (
    <>
      <CatalogHeading title="Dashboard" description={role === 'staff' ? 'Review your sales and current warehouse stock.' : 'Track sales performance and current stock across your warehouse.'}>
        <button type="button" onClick={query.reload} className={secondaryButton} disabled={query.result.status === 'loading'}>
          <RefreshCw size={16} aria-hidden="true" /> Refresh data
        </button>
      </CatalogHeading>

      <section aria-labelledby="date-range-title" className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-center gap-2 text-slate-900">
          <CalendarDays size={19} className="text-stockwise-700" aria-hidden="true" />
          <h2 id="date-range-title" className="font-semibold">Sales date range</h2>
        </div>
        <form noValidate onSubmit={applyRange} className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <label className={`min-w-0 sm:flex-1 ${labelClass}`}>
            Start date
            <input type="date" required min="0001-01-01" max="9999-12-31" value={displayedRange.startDate} onChange={(event) => updateDate('startDate', event.target.value)} className={fieldClass} />
          </label>
          <label className={`min-w-0 sm:flex-1 ${labelClass}`}>
            End date
            <input type="date" required min="0001-01-01" max="9999-12-31" value={displayedRange.endDate} onChange={(event) => updateDate('endDate', event.target.value)} className={fieldClass} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryButton}>Apply range</button>
            <button type="button" onClick={resetRange} className={secondaryButton}>Last 7 days</button>
          </div>
        </form>
        {validationError && <div className="mt-3"><ErrorNotice message={validationError} /></div>}
        <p className="mt-3 text-xs text-slate-500">Date ranges include both selected dates and support up to 366 days. Business dates use Asia/Bangkok.</p>
      </section>

      {query.result.status === 'loading' && <ListLoading label="dashboard" />}
      {query.result.status === 'error' && <ListError message={query.result.message} onRetry={query.reload} />}
      {dashboard && (
        <div className="space-y-5">
          <p role="status" className="text-sm font-medium text-slate-600">Sales period: {formatDashboardDate(dashboard.period.startDate)} – {formatDashboardDate(dashboard.period.endDate)}</p>
          <SalesSummary summary={dashboard.summary} showFinancials={role !== 'staff'} />
          <Suspense fallback={<ListLoading label="sales charts" />}>
            <DashboardCharts dashboard={dashboard} showFinancials={role !== 'staff'} />
          </Suspense>
          <InventoryOverview summary={dashboard.summary} products={dashboard.lowStockProducts} />
        </div>
      )}

      <section aria-labelledby="workspace-title" className="mt-9">
        <h2 id="workspace-title" className="text-lg font-semibold tracking-tight text-slate-900">Workspace</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-3">
          {sectionsFor(role).map(({ path, label, description, icon: Icon }) => (
            <Link
              key={path}
              to={path}
              className="group flex min-h-44 flex-col rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-stockwise-700 hover:bg-emerald-50/40"
            >
              <div className="mb-4 flex items-center justify-between">
                <span className="flex size-10 items-center justify-center rounded-lg bg-stockwise-100 text-stockwise-700">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <ArrowUpRight size={16} className="text-slate-400 group-hover:text-stockwise-700" aria-hidden="true" />
              </div>
              <h3 className="font-semibold text-slate-900">{label}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{description}</p>
            </Link>
          ))}
        </div>
      </section>
    </>
  )
}
