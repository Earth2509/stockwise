import { ArrowLeft } from 'lucide-react'
import { useCallback } from 'react'
import { Link, useParams } from 'react-router'
import { useCurrentUser } from '../auth/context'
import { CatalogHeading, ErrorNotice, ListError, ListLoading, secondaryButton } from '../catalog/CatalogControls'
import { formatMovementDate, formatQuantity, positiveInteger } from '../inventory/format'
import { useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiQuery } from '../lib/useApiQuery'
import { formatMoney } from '../sales/money'
import type { Sale } from '../sales/types'

function SaleDetail({ saleId }: { saleId: number }) {
  const canViewCosts = useCurrentUser().role !== 'staff'
  const request = useAuthenticatedApi()
  const loadSale = useCallback(async (signal: AbortSignal) => (
    await request<{ sale: Sale }>(`/sales/${saleId}`, { signal })
  ).sale, [request, saleId])
  const detail = useApiQuery(loadSale)

  if (detail.result.status === 'loading') return <ListLoading label="sale details" />
  if (detail.result.status === 'error') return <ListError message={detail.result.message} onRetry={detail.reload} />

  const sale = detail.result.data
  const totals = [
    { label: 'Total amount (THB)', value: sale.totalAmount },
  ]
  if (canViewCosts && sale.totalCost !== undefined && sale.grossProfit !== undefined) {
    totals.push(
      { label: 'Total cost (THB)', value: sale.totalCost },
      { label: 'Gross profit (THB)', value: sale.grossProfit },
    )
  }

  return (
    <section aria-label="Sale details" className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="space-y-2 border-b border-slate-200 p-4 sm:p-6">
        <h2 className="text-lg font-semibold wrap-anywhere text-slate-900">{sale.saleNumber}</h2>
        <p className="text-sm text-slate-600">{formatMovementDate(sale.soldAt)} (Bangkok) · User ID {sale.createdBy ?? 'Unavailable'}</p>
        <dl className="grid gap-3 pt-3 sm:grid-cols-3">
          {totals.map(({ label, value }) => (
            <div key={label} className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs font-semibold text-slate-500">{label}</dt>
              <dd className="mt-1 text-xl font-bold wrap-anywhere text-slate-900 tabular-nums">{formatMoney(value)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="overflow-x-auto">
        <table aria-label="Sale items" className="w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-3 sm:px-5">Product / SKU</th>
              <th scope="col" className="px-3 py-3 text-right">Qty</th>
              <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">Unit price (THB)</th>
              {canViewCosts && (
                <th scope="col" className="hidden px-4 py-3 text-right md:table-cell">Unit cost (THB)</th>
              )}
              <th scope="col" className="px-3 py-3 text-right">Total (THB)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sale.items.map((item) => (
              <tr key={item.productId}>
                <td className="px-3 py-4 sm:px-5">
                  <p className="font-semibold wrap-anywhere text-slate-900">{item.name}</p>
                  <p className="mt-1 text-xs text-slate-500">{item.sku}</p>
                  <p className="mt-1 text-xs text-slate-600 sm:hidden">Price: THB {formatMoney(item.unitPrice)}</p>
                  {canViewCosts && item.unitCost !== undefined && (
                    <p className="mt-1 text-xs text-slate-600 md:hidden">Cost: THB {formatMoney(item.unitCost)}</p>
                  )}
                </td>
                <td className="px-3 py-4 text-right text-slate-700 tabular-nums">{formatQuantity(item.quantity)}</td>
                <td className="hidden px-4 py-4 text-right text-slate-700 tabular-nums sm:table-cell">{formatMoney(item.unitPrice)}</td>
                {canViewCosts && item.unitCost !== undefined && (
                  <td className="hidden px-4 py-4 text-right text-slate-700 tabular-nums md:table-cell">{formatMoney(item.unitCost)}</td>
                )}
                <td className="px-3 py-4 text-right font-semibold text-slate-900 tabular-nums">{formatMoney(item.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-slate-200 p-4 text-sm text-slate-600 sm:px-5">{canViewCosts ? 'Prices and costs are recorded at the time of sale.' : 'Prices are recorded at the time of sale.'}</p>
    </section>
  )
}

export function SaleDetailPage() {
  const { saleId: param } = useParams()
  const saleId = positiveInteger(param ?? '')

  return (
    <>
      <CatalogHeading title="Sale details" description="Review the recorded transaction and its product lines.">
        <Link to="/sales" className={secondaryButton}><ArrowLeft size={16} aria-hidden="true" /> Back to sales</Link>
      </CatalogHeading>
      {saleId === null ? <ErrorNotice message="Invalid sale ID." /> : <SaleDetail key={saleId} saleId={saleId} />}
    </>
  )
}
