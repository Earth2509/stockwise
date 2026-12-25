import { Banknote, TrendingUp, Wallet } from 'lucide-react'
import { Link } from 'react-router'
import { secondaryButton } from '../catalog/CatalogControls'
import { formatQuantity } from '../inventory/format'
import { formatMoney, toCents } from '../sales/money'
import type { DashboardSummary, LowStockProduct } from './types'

export function SalesSummary({ summary, showFinancials }: { summary: DashboardSummary; showFinancials: boolean }) {
  const metrics = [
    { label: 'Revenue', amount: summary.revenue, icon: Wallet, highlighted: true },
  ]
  if (showFinancials && summary.cost !== undefined && summary.grossProfit !== undefined) {
    metrics.push(
      { label: 'Cost', amount: summary.cost, icon: Banknote, highlighted: false },
      { label: 'Gross profit', amount: summary.grossProfit, icon: TrendingUp, highlighted: false },
    )
  }

  return (
    <section aria-label="Sales summary" className={metrics.length === 1 ? 'grid' : 'grid gap-4 sm:grid-cols-3'}>
      {metrics.map(({ label, amount, icon: Icon, highlighted }) => (
        <div key={label} className={`min-w-0 rounded-xl border p-4 shadow-sm sm:p-5 ${highlighted ? 'border-stockwise-800 bg-stockwise-950 text-white' : 'border-slate-200 bg-white text-slate-900'}`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className={`text-sm font-medium ${highlighted ? 'text-emerald-100' : 'text-slate-600'}`}>{label}</h2>
            <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${highlighted ? 'bg-white/10 text-emerald-200' : 'bg-stockwise-100 text-stockwise-700'}`}>
              <Icon size={18} aria-hidden="true" />
            </span>
          </div>
          <p className={`mt-4 text-xs font-medium ${highlighted ? 'text-emerald-100/80' : 'text-slate-500'}`}>THB</p>
          <p className={`mt-1 text-2xl font-bold wrap-anywhere tabular-nums sm:text-xl xl:text-3xl ${toCents(amount) < 0n ? 'text-red-700' : ''}`}>{formatMoney(amount)}</p>
        </div>
      ))}
    </section>
  )
}

export function InventoryOverview({ summary, products }: { summary: DashboardSummary; products: LowStockProduct[] }) {
  const metrics = [
    { label: 'Active products', value: summary.activeProductCount, color: 'text-slate-900' },
    { label: 'Low stock', value: summary.lowStockCount, color: 'text-amber-700' },
    { label: 'Out of stock', value: summary.outOfStockCount, color: 'text-red-700' },
  ]

  return (
    <section aria-labelledby="inventory-overview-title" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="inventory-overview-title" className="text-lg font-semibold text-slate-900">Current inventory</h2>
          <p className="mt-1 text-sm text-slate-600">Current balances across active products, independent of the sales period.</p>
        </div>
        <Link to="/inventory" className={secondaryButton}>View inventory</Link>
      </div>
      <dl className="mt-5 grid gap-3 sm:grid-cols-3">
        {metrics.map(({ label, value, color }) => (
          <div key={label} className="min-w-0 rounded-lg bg-slate-50 p-4">
            <dt className="text-sm font-medium text-slate-600">{label}</dt>
            <dd className={`mt-1 text-2xl font-semibold wrap-anywhere tabular-nums ${color}`}>{formatQuantity(value)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-slate-900">Low-stock products</h3>
        <p className="text-xs text-slate-500">Showing {formatQuantity(products.length)} of {formatQuantity(summary.lowStockCount)}</p>
      </div>
      {products.length === 0 ? (
        <p className="mt-3 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">No products are at or below their stock threshold.</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
          <table aria-label="Low-stock products" className="w-full border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-3 sm:px-4">Product / SKU</th>
                <th scope="col" className="px-3 py-3 text-right">On hand</th>
                <th scope="col" className="px-3 py-3 text-right">Threshold</th>
                <th scope="col" className="hidden px-3 py-3 sm:table-cell">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((product) => {
                const outOfStock = product.quantityOnHand === 0
                const status = outOfStock ? 'Out of stock' : 'Low stock'
                return (
                  <tr key={product.productId}>
                    <td className="min-w-0 px-3 py-3 sm:px-4">
                      <p className="font-semibold wrap-anywhere text-slate-900">{product.name}</p>
                      <p className="mt-0.5 text-xs wrap-anywhere text-slate-500">{product.sku}</p>
                      <p className={`mt-1 text-xs font-medium sm:hidden ${outOfStock ? 'text-red-700' : 'text-amber-700'}`}>{status}</p>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold text-slate-800 tabular-nums">{formatQuantity(product.quantityOnHand)}</td>
                    <td className="px-3 py-3 text-right text-slate-600 tabular-nums">{formatQuantity(product.lowStockThreshold)}</td>
                    <td className="hidden px-3 py-3 sm:table-cell">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${outOfStock ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>{status}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">Low-stock totals include products with zero stock. The list shows up to ten products.</p>
    </section>
  )
}
