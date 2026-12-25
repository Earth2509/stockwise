import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatQuantity } from '../inventory/format'
import { formatMoney } from '../sales/money'
import { formatChartDate, formatDashboardDate } from './dates'
import type { DailySales, Dashboard, TopProduct } from './types'

const compactNumber = new Intl.NumberFormat('en-TH', { notation: 'compact', maximumFractionDigits: 1 })
const fractionalNumber = new Intl.NumberFormat('en-TH', { maximumFractionDigits: 4 })
const salesSeries = [
  { key: 'revenue', label: 'Revenue', color: '#267365', dash: undefined },
  { key: 'cost', label: 'Cost', color: '#64748b', dash: '5 4' },
  { key: 'grossProfit', label: 'Gross profit', color: '#b45309', dash: '2 3' },
] as const
const axisStyle = { fill: '#64748b', fontSize: 11 }
const emptyClass = 'flex min-h-48 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-600'
const tooltipClass = 'max-w-64 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-800 shadow-lg'

function formatAmount(value?: string) {
  return value === undefined ? '—' : formatMoney(value)
}

function formatMoneyTick(value: number) {
  return Math.abs(value) < 1 ? fractionalNumber.format(value) : compactNumber.format(value)
}

function SalesTrend({ dailySales, saleCount, unitsSold, showFinancials }: {
  showFinancials: boolean
  dailySales: DailySales[]
  saleCount: number
  unitsSold: string
}) {
  const series = showFinancials ? salesSeries : salesSeries.slice(0, 1)
  const chartData = dailySales.map((day) => ({
    date: day.date,
    revenue: Number(day.revenue),
    ...(showFinancials && { cost: Number(day.cost), grossProfit: Number(day.grossProfit) }),
  }))

  return (
    <section aria-labelledby="sales-trend-title" className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id="sales-trend-title" className="text-lg font-semibold text-slate-900">Daily sales</h2>
      <p className="mt-1 text-sm text-slate-600">{showFinancials ? 'Revenue, cost and gross profit by business date.' : 'Your sales revenue by business date.'}</p>
      <dl className="mt-5 grid grid-cols-2 gap-3">
        <div className="min-w-0 rounded-lg bg-slate-50 p-3 sm:p-4">
          <dt className="text-xs font-medium text-slate-600">Transactions</dt>
          <dd className="mt-1 text-2xl font-semibold wrap-anywhere text-slate-900 tabular-nums">{formatQuantity(saleCount)}</dd>
        </div>
        <div className="min-w-0 rounded-lg bg-slate-50 p-3 sm:p-4">
          <dt className="text-xs font-medium text-slate-600">Units sold</dt>
          <dd className="mt-1 text-2xl font-semibold wrap-anywhere text-slate-900 tabular-nums">{formatQuantity(BigInt(unitsSold))}</dd>
        </div>
      </dl>
      {saleCount === 0 ? (
        <div className={`mt-5 ${emptyClass}`}>No sales were recorded in this date range.</div>
      ) : (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-700">
            <span className="font-semibold text-slate-600">THB</span>
            {series.map(({ key, label, color, dash }) => (
              <span key={key} className="inline-flex items-center gap-1.5">
                <span style={{ borderColor: color, borderTopStyle: dash ? 'dashed' : 'solid' }} className="w-4 border-t-2" aria-hidden="true" />{label}
              </span>
            ))}
          </div>
          <div className="mt-3 h-64 min-w-0 sm:h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 10, right: 12, bottom: 2, left: 0 }} accessibilityLayer>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="date" tick={axisStyle} tickFormatter={formatChartDate} minTickGap={24} tickLine={false} axisLine={false} />
                <YAxis tick={axisStyle} tickFormatter={formatMoneyTick} width={54} tickLine={false} axisLine={false} />
                <Tooltip content={({ active, label }) => {
                  const day = dailySales.find((entry) => entry.date === label)
                  if (!active || !day) return null
                  return (
                    <div className={tooltipClass}>
                      <p className="mb-2 font-semibold">{formatDashboardDate(day.date)}</p>
                      {series.map(({ key, label: name, color }) => (
                        <p key={key} className="mt-1 flex justify-between gap-4" style={{ color }}><span>{name}</span><span className="font-semibold tabular-nums">{formatAmount(day[key])}</span></p>
                      ))}
                      <p className="mt-2 border-t border-slate-200 pt-2 text-slate-600">Transactions: {formatQuantity(day.saleCount)} · Units: {formatQuantity(BigInt(day.unitsSold))}</p>
                    </div>
                  )
                }} />
                {series.map(({ key, label, color, dash }) => (
                  <Line key={key} name={label} dataKey={key} type="linear" stroke={color} strokeWidth={2.5} strokeDasharray={dash} dot={dailySales.length <= 14 ? { r: 2.5 } : false} activeDot={{ r: 4 }} isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
      <details className="mt-4 border-t border-slate-200 pt-4">
        <summary className="cursor-pointer text-sm font-semibold text-stockwise-700">View daily data</summary>
        <div className="mt-3 max-h-80 overflow-auto rounded-lg border border-slate-200">
          <table aria-label="Daily sales data" className="w-full border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 bg-slate-50 text-slate-600">
              <tr>
                <th scope="col" className="whitespace-nowrap p-3">Date</th>
                <th scope="col" className="p-3 text-right">Sales</th>
                <th scope="col" className="p-3 text-right">Units</th>
                <th scope="col" className="whitespace-nowrap p-3 text-right">Revenue (THB)</th>
                {showFinancials && (
                  <>
                    <th scope="col" className="whitespace-nowrap p-3 text-right">Cost (THB)</th>
                    <th scope="col" className="whitespace-nowrap p-3 text-right">Profit (THB)</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dailySales.map((day) => (
                <tr key={day.date}>
                  <th scope="row" className="whitespace-nowrap p-3 font-medium">{formatDashboardDate(day.date)}</th>
                  <td className="p-3 text-right tabular-nums">{formatQuantity(day.saleCount)}</td>
                  <td className="p-3 text-right tabular-nums">{formatQuantity(BigInt(day.unitsSold))}</td>
                  <td className="p-3 text-right tabular-nums">{formatMoney(day.revenue)}</td>
                  {showFinancials && (
                    <>
                      <td className="p-3 text-right tabular-nums">{formatAmount(day.cost)}</td>
                      <td className="p-3 text-right tabular-nums">{formatAmount(day.grossProfit)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

function TopProducts({ products }: { products: TopProduct[] }) {
  const chartData = products.map((product, index) => ({
    ...product,
    rank: `#${index + 1}`,
    units: Number(product.unitsSold),
  }))

  return (
    <section aria-labelledby="top-products-title" className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id="top-products-title" className="text-lg font-semibold text-slate-900">Top products</h2>
      <p className="mt-1 text-sm text-slate-600">Up to five products ranked by units sold.</p>
      {products.length === 0 ? (
        <div className={`mt-5 ${emptyClass}`}>No products were sold in this date range.</div>
      ) : (
        <>
          <div className="mt-4 h-48 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 8, bottom: 2, left: 0 }} accessibilityLayer>
                <CartesianGrid stroke="#e2e8f0" horizontal={false} strokeDasharray="3 3" />
                <XAxis type="number" allowDecimals={false} tick={axisStyle} tickFormatter={(value: number) => compactNumber.format(value)} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="rank" width={27} tick={axisStyle} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: '#f1f5f9' }} content={({ active, label }) => {
                  const product = chartData.find((entry) => entry.rank === label)
                  if (!active || !product) return null
                  return (
                    <div className={tooltipClass}>
                      <p className="font-semibold wrap-anywhere">{product.name}</p>
                      <p className="mt-1 text-slate-500">{product.sku}</p>
                      <p className="mt-2">Units sold: {formatQuantity(BigInt(product.unitsSold))}</p>
                      <p>Revenue: THB {formatMoney(product.revenue)}</p>
                    </div>
                  )
                }} />
                <Bar name="Units sold" dataKey="units" fill="#267365" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ol aria-label="Top product ranking" className="mt-2 divide-y divide-slate-100 border-t border-slate-200">
            {products.map((product, index) => (
              <li key={product.productId} className="flex items-start gap-3 py-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-stockwise-100 text-xs font-semibold text-stockwise-950">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold wrap-anywhere text-slate-900">{product.name}</p>
                  <p className="mt-0.5 text-xs wrap-anywhere text-slate-500">{product.sku}</p>
                </div>
                <div className="max-w-[44%] text-right text-xs wrap-anywhere text-slate-600 tabular-nums">
                  <p className="font-semibold text-slate-900">Units: {formatQuantity(BigInt(product.unitsSold))}</p>
                  <p className="mt-0.5">THB {formatMoney(product.revenue)}</p>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}

export default function DashboardCharts({ dashboard, showFinancials }: { dashboard: Dashboard; showFinancials: boolean }) {
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      <SalesTrend showFinancials={showFinancials && dashboard.summary.cost !== undefined && dashboard.summary.grossProfit !== undefined} dailySales={dashboard.dailySales} saleCount={dashboard.summary.saleCount} unitsSold={dashboard.summary.unitsSold} />
      <TopProducts products={dashboard.topProducts} />
    </div>
  )
}
