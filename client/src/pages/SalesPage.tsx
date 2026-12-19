import { Plus, RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { CatalogHeading, ErrorNotice, ListError, ListLoading, primaryButton, secondaryButton } from '../catalog/CatalogControls'
import { formatMovementDate, formatQuantity } from '../inventory/format'
import { InventoryPagination, inventoryPageSize } from '../inventory/InventoryPagination'
import { useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiQuery } from '../lib/useApiQuery'
import { formatMoney } from '../sales/money'
import { clearPendingSale, hasPendingSale } from '../sales/pendingSale'
import { SaleForm } from '../sales/SaleForm'
import type { Sale, SaleSummary } from '../sales/types'

export function SalesPage() {
  const request = useAuthenticatedApi()
  const [offset, setOffset] = useState(0)
  const [creating, setCreating] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(hasPendingSale)
  const [recorded, setRecorded] = useState<Sale | null>(null)

  const loadSales = useCallback(async (signal: AbortSignal) => (
    await request<{ sales: SaleSummary[] }>(`/sales?limit=${inventoryPageSize + 1}&offset=${offset}`, { signal })
  ).sales, [request, offset])
  const history = useApiQuery(loadSales)
  const sales = history.result.status === 'success' ? history.result.data : []
  const visible = sales.slice(0, inventoryPageSize)

  function refreshHistory() {
    setOffset(0)
    history.reload()
  }

  function saleRecorded(sale: Sale) {
    setCreating(false)
    setRecorded(sale)
    refreshHistory()
  }

  function saleUnconfirmed() {
    setCreating(false)
    setUnconfirmed(true)
    refreshHistory()
  }

  return (
    <>
      <CatalogHeading title="Sales" description="Record sales and review transaction history.">
        <button type="button" className={primaryButton} disabled={creating || unconfirmed} onClick={() => { setRecorded(null); setCreating(true) }}>
          <Plus size={18} aria-hidden="true" /> New sale
        </button>
      </CatalogHeading>
      {recorded && (
        <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          Sale recorded successfully. Total: THB {formatMoney(recorded.totalAmount)}.{' '}
          <Link to={`/sales/${recorded.id}`} className="font-semibold underline">View recorded sale</Link>
        </div>
      )}
      {unconfirmed && (
        <div className="mb-5 space-y-3 rounded-xl border border-amber-200 bg-white p-4">
          <ErrorNotice message="The previous sale outcome could not be confirmed. Review the sales history to check whether it was recorded before creating another sale." />
          <button type="button" disabled={history.result.status !== 'success' || offset !== 0} className={secondaryButton} onClick={() => { clearPendingSale(); setUnconfirmed(false) }}>
            I have reviewed the latest sales
          </button>
        </div>
      )}
      {creating && <SaleForm onCancel={() => setCreating(false)} onRecorded={saleRecorded} onUnconfirmed={saleUnconfirmed} />}

      <section aria-label="Sales history" className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 sm:p-5">
          <h2 className="text-lg font-semibold text-slate-900">Sales history</h2>
          <button type="button" disabled={creating} onClick={refreshHistory} className={secondaryButton}><RefreshCw size={16} aria-hidden="true" /> Refresh</button>
        </div>
        {history.result.status === 'loading' && <div className="m-4"><ListLoading label="sales" /></div>}
        {history.result.status === 'error' && <div className="m-4"><ListError message={history.result.message} onRetry={history.reload} /></div>}
        {history.result.status === 'success' && (
          <>
            {visible.length === 0 ? <p className="p-10 text-center text-sm text-slate-600">No sales found.</p> : (
              <div className="overflow-x-auto">
                <table aria-label="Sales" className="w-full border-collapse text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th scope="col" className="px-3 py-3 sm:px-5">Sale / date (Bangkok)</th>
                      <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">Products</th>
                      <th scope="col" className="hidden px-4 py-3 text-right md:table-cell">Total (THB)</th>
                      <th scope="col" className="hidden px-4 py-3 text-right xl:table-cell">Gross profit (THB)</th>
                      <th scope="col" className="px-3 py-3 text-right sm:px-5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visible.map((sale) => (
                      <tr key={sale.id} className="hover:bg-slate-50/70">
                        <td className="min-w-0 px-3 py-4 sm:px-5">
                          <p className="font-semibold wrap-anywhere text-slate-900">{sale.saleNumber}</p>
                          <p className="mt-1 text-xs text-slate-500">{formatMovementDate(sale.soldAt)}</p>
                          <p className="mt-1 text-xs text-slate-600 sm:hidden">{formatQuantity(sale.itemCount)} products</p>
                          <p className="mt-1 text-sm font-semibold text-slate-800 md:hidden">THB {formatMoney(sale.totalAmount)}</p>
                        </td>
                        <td className="hidden px-4 py-4 text-right text-slate-700 sm:table-cell">{formatQuantity(sale.itemCount)}</td>
                        <td className="hidden px-4 py-4 text-right font-semibold text-slate-900 tabular-nums md:table-cell">{formatMoney(sale.totalAmount)}</td>
                        <td className="hidden px-4 py-4 text-right text-slate-700 tabular-nums xl:table-cell">{formatMoney(sale.grossProfit)}</td>
                        <td className="px-3 py-4 text-right sm:px-5"><Link to={`/sales/${sale.id}`} aria-label={`View sale ${sale.saleNumber}`} className={secondaryButton}>View</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <InventoryPagination offset={offset} count={visible.length} hasNext={sales.length > inventoryPageSize} disabled={creating} onChange={setOffset} />
          </>
        )}
      </section>
    </>
  )
}
