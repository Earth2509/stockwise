import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatChartDate, formatDashboardDate } from '../dashboard/dates'
import { formatForecastQuantity } from './format'
import type { DemandHistory, Forecast } from './types'

const compactNumber = new Intl.NumberFormat('en-TH', { notation: 'compact', maximumFractionDigits: 2 })
const axisStyle = { fill: '#64748b', fontSize: 11 }
type DemandDay = { date: string; actual: string | null; forecast: string | null }

export default function DemandChart({ history, forecast }: { history: DemandHistory; forecast: Forecast | null }) {
  const days = new Map<string, DemandDay>()
  for (const point of history.actuals) days.set(point.date, { date: point.date, actual: point.quantity, forecast: null })
  for (const point of forecast?.predictions ?? []) {
    const day = days.get(point.forecastDate) ?? { date: point.forecastDate, actual: null, forecast: null }
    days.set(point.forecastDate, { ...day, forecast: point.predictedQuantity })
  }
  const rows = [...days.values()].sort((left, right) => left.date.localeCompare(right.date))
  const chartData = rows.map((day) => ({
    date: day.date,
    actual: day.actual === null ? null : Number(day.actual),
    forecast: day.forecast === null ? null : Number(day.forecast),
  }))

  return (
    <section aria-labelledby="demand-chart-title" className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id="demand-chart-title" className="text-lg font-semibold text-slate-900">Actual and forecast demand</h2>
      <p className="mt-1 text-sm text-slate-600">Up to 14 completed sales dates and seven saved forecast dates. Today's incomplete sales are excluded.</p>
      {rows.length === 0 ? (
        <div className="mt-5 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-600">No completed demand observations yet.</div>
      ) : (
        <>
          <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-xs font-medium text-slate-700">
            <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm bg-slate-500" aria-hidden="true" />Actual units sold</span>
            {forecast && <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm bg-stockwise-700" aria-hidden="true" />Forecast units</span>}
          </div>
          <div className="mt-4 h-64 min-w-0 sm:h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 5, left: 0 }} accessibilityLayer>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" tick={axisStyle} tickFormatter={formatChartDate} minTickGap={22} tickLine={false} axisLine={false} />
                <YAxis tick={axisStyle} tickFormatter={(value: number) => compactNumber.format(value)} width={48} tickLine={false} axisLine={false} />
                <Tooltip content={({ active, label }) => {
                  const day = rows.find((entry) => entry.date === label)
                  if (!active || !day) return null
                  return (
                    <div className="max-w-64 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-800 shadow-lg">
                      <p className="mb-2 font-semibold">{formatDashboardDate(day.date)}</p>
                      {day.actual !== null && <p>Actual: {formatForecastQuantity(day.actual)} units</p>}
                      {day.forecast !== null && <p>Forecast: {formatForecastQuantity(day.forecast)} units</p>}
                    </div>
                  )
                }} />
                <Bar dataKey="actual" name="Actual units sold" fill="#64748b" radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                {forecast && <Bar dataKey="forecast" name="Forecast units" fill="#267365" radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false} />}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <details className="mt-4 border-t border-slate-200 pt-4">
            <summary className="cursor-pointer text-sm font-semibold text-stockwise-700">View daily demand data</summary>
            <div className="mt-3 max-h-80 overflow-auto rounded-lg border border-slate-200">
              <table aria-label="Daily demand data" className="w-full border-collapse text-left text-xs text-slate-700">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="p-3">Date</th>
                    <th scope="col" className="p-3 text-right">Actual units</th>
                    <th scope="col" className="p-3 text-right">Forecast units</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((day) => (
                    <tr key={day.date}>
                      <th scope="row" className="whitespace-nowrap p-3 font-medium">{formatDashboardDate(day.date)}</th>
                      <td className="p-3 text-right tabular-nums">{formatForecastQuantity(day.actual)}</td>
                      <td className="p-3 text-right tabular-nums">{formatForecastQuantity(day.forecast)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  )
}
