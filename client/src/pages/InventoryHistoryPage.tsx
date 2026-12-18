import { ArrowLeft, RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router'
import { CatalogHeading, ErrorNotice, ListError, ListLoading, secondaryButton } from '../catalog/CatalogControls'
import { formatMovementDate, formatQuantity, positiveInteger } from '../inventory/format'
import { InventoryPagination, inventoryPageSize } from '../inventory/InventoryPagination'
import { StockBadge } from '../inventory/StockBadge'
import { clearPendingMovement, hasPendingMovement } from '../inventory/pendingMovement'
import type { InventoryItem, StockMovement } from '../inventory/types'
import { ApiError, useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiQuery } from '../lib/useApiQuery'

const movementDetails = {
  IN: { label: 'Stock in', style: 'bg-emerald-50 text-emerald-800', sign: '+' },
  OUT: { label: 'Stock out', style: 'bg-amber-50 text-amber-800', sign: '−' },
  SALE: { label: 'Sale', style: 'bg-sky-50 text-sky-800', sign: '−' },
}

function BackToInventory() {
  return (
    <Link to="/inventory" className={secondaryButton}>
      <ArrowLeft size={16} aria-hidden="true" /> Back to inventory
    </Link>
  )
}

function MovementHistory({ productId }: { productId: number }) {
  const request = useAuthenticatedApi()
  const [offset, setOffset] = useState(0)
  const [pendingMovement, setPendingMovement] = useState(() => hasPendingMovement(productId))
  const detailPath = `/inventory/${productId}`

  const loadDetail = useCallback(async (signal: AbortSignal) => {
    try {
      return (await request<{ inventory: InventoryItem }>(detailPath, { signal })).inventory
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 404) return null
      throw error
    }
  }, [request, detailPath])
  const loadMovements = useCallback(async (signal: AbortSignal) => {
    const params = new URLSearchParams({ limit: String(inventoryPageSize + 1), offset: String(offset) })
    return (await request<{ movements: StockMovement[] }>(`${detailPath}/movements?${params}`, { signal })).movements
  }, [request, detailPath, offset])

  const detail = useApiQuery(loadDetail)
  const history = useApiQuery(loadMovements)
  const current = detail.result.status === 'success' ? detail.result.data : null
  const movements = history.result.status === 'success' ? history.result.data : []
  const visible = movements.slice(0, inventoryPageSize)

  return (
    <>
      <CatalogHeading title="Movement history" description={`Stock in, stock out and sales for product #${productId}. Times use Asia/Bangkok.`}>
        <BackToInventory />
      </CatalogHeading>

      {detail.result.status === 'loading' && <div className="mb-5"><ListLoading label="product balance" /></div>}
      {detail.result.status === 'error' && <div className="mb-5"><ListError message={detail.result.message} onRetry={detail.reload} /></div>}
      {detail.result.status === 'success' && (
        <section aria-label="Product inventory" className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          {current ? (
            <>
              <div className="min-w-0">
                <h2 className="text-lg font-semibold wrap-anywhere text-slate-900">{current.name}</h2>
                <p className="mt-1 text-sm wrap-anywhere text-slate-600">{current.sku} · ID {current.productId}</p>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-500">Current balance</p>
                  <p className="text-xl font-semibold text-slate-900 tabular-nums">{formatQuantity(current.quantityOnHand)} units</p>
                </div>
                <StockBadge item={current} />
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-600">Current inventory is unavailable for product #{productId}. Archived product movements can still be viewed.</p>
          )}
        </section>
      )}

      {pendingMovement && (
        <section aria-label="Unconfirmed movement" className="mb-5 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:p-5">
          <p role="status" className="font-medium">A previous stock movement could not be confirmed. Check the latest movements before enabling another stock write.</p>
          <button type="button" disabled={history.result.status !== 'success' || offset !== 0} onClick={() => {
            clearPendingMovement(productId)
            setPendingMovement(false)
          }} className={secondaryButton}>Confirm history reviewed</button>
        </section>
      )}

      <section aria-label="Stock movements" className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 sm:px-5">
          <h2 className="font-semibold text-slate-900">Stock movements</h2>
          <button type="button" onClick={() => { detail.reload(); history.reload() }} className={secondaryButton}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
        </div>

        {history.result.status === 'loading' && <div className="m-4"><ListLoading label="movement history" /></div>}
        {history.result.status === 'error' && <div className="m-4"><ListError message={history.result.message} onRetry={history.reload} /></div>}
        {history.result.status === 'success' && (
          <>
            {visible.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-600">No stock movements found.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {visible.map((movement) => {
                  const { label, style, sign } = movementDetails[movement.movementType]
                  return (
                    <li key={movement.id} className="grid min-w-0 gap-3 px-4 py-4 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)_minmax(0,0.9fr)] sm:px-5">
                      <div className="min-w-0">
                        <time dateTime={movement.occurredAt} className="font-semibold text-slate-900">{formatMovementDate(movement.occurredAt)}</time>
                        <p className="mt-1 text-xs text-slate-500">
                          {movement.createdBy === null ? 'Admin ID unavailable' : `Admin #${movement.createdBy}`}
                          {movement.saleId !== null && ` · Sale #${movement.saleId}`}
                        </p>
                        {movement.note && <p className="mt-2 wrap-anywhere whitespace-pre-wrap text-slate-700">{movement.note}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 sm:content-start">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${style}`}>{label}</span>
                        <span className="font-semibold text-slate-900 tabular-nums">{sign}{formatQuantity(movement.quantity)}</span>
                      </div>
                      <dl className="grid grid-cols-2 gap-3">
                        <div className="min-w-0">
                          <dt className="text-xs font-medium text-slate-500">Before</dt>
                          <dd className="mt-1 wrap-anywhere font-semibold text-slate-800 tabular-nums">{formatQuantity(movement.balanceBefore)}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-xs font-medium text-slate-500">After</dt>
                          <dd className="mt-1 wrap-anywhere font-semibold text-slate-900 tabular-nums">{formatQuantity(movement.balanceAfter)}</dd>
                        </div>
                      </dl>
                    </li>
                  )
                })}
              </ul>
            )}
            <InventoryPagination offset={offset} count={visible.length} hasNext={movements.length > inventoryPageSize} onChange={setOffset} />
          </>
        )}
      </section>
    </>
  )
}

export function InventoryHistoryPage() {
  const { productId: param } = useParams()
  const productId = positiveInteger(param ?? '')

  if (productId === null) {
    return (
      <>
        <CatalogHeading title="Movement history" description="View the stock movements recorded for a product.">
          <BackToInventory />
        </CatalogHeading>
        <ErrorNotice message="Invalid product ID. Enter an integer between 1 and 2,147,483,647." />
      </>
    )
  }

  return <MovementHistory key={productId} productId={productId} />
}
