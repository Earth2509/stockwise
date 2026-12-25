import { ArrowDownToLine, ArrowUpFromLine, History, RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useCurrentUser } from '../auth/context'
import { CatalogHeading, ErrorNotice, ListError, ListLoading, fieldClass, labelClass, secondaryButton } from '../catalog/CatalogControls'
import { ListSearch, ListSortSelect } from '../catalog/ListFilters'
import type { ListSort, ListSortOption } from '../catalog/ListFilters'
import { formatMovementDate, formatQuantity, positiveInteger } from '../inventory/format'
import { InventoryPagination, inventoryPageSize } from '../inventory/InventoryPagination'
import { StockBadge } from '../inventory/StockBadge'
import { StockMovementPanel } from '../inventory/StockMovementPanel'
import type { InventoryItem, MovementDirection, StockMovement } from '../inventory/types'
import { useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiQuery } from '../lib/useApiQuery'

const inventorySortOptions: ListSortOption[] = [
  { field: 'id', direction: 'asc', label: 'Product ID' },
  { field: 'quantityOnHand', direction: 'asc', label: 'Stock: low to high' },
  { field: 'quantityOnHand', direction: 'desc', label: 'Stock: high to low' },
  { field: 'name', direction: 'asc', label: 'Name A–Z' },
  { field: 'name', direction: 'desc', label: 'Name Z–A' },
  { field: 'sku', direction: 'asc', label: 'SKU A–Z' },
  { field: 'sku', direction: 'desc', label: 'SKU Z–A' },
]

type StockFilter = 'all' | 'low' | 'available'
type SelectedMovement = { item: InventoryItem; direction: MovementDirection }

export function InventoryPage() {
  const canManage = useCurrentUser().role !== 'staff'
  const request = useAuthenticatedApi()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<StockFilter>('all')
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<ListSort>({ field: 'id', direction: 'asc' })
  const [selected, setSelected] = useState<SelectedMovement | null>(null)
  const [notice, setNotice] = useState('')
  const [historyId, setHistoryId] = useState('')
  const [historyError, setHistoryError] = useState('')

  const loadInventory = useCallback(async (signal: AbortSignal) => {
    const params = new URLSearchParams({
      limit: String(inventoryPageSize + 1), offset: String(offset), sortBy: sort.field, sortDir: sort.direction,
    })
    if (filter !== 'all') params.set('lowStock', String(filter === 'low'))
    if (search) params.set('search', search)
    return (await request<{ inventory: InventoryItem[] }>(`/inventory?${params}`, { signal })).inventory
  }, [request, filter, offset, search, sort])
  const query = useApiQuery(loadInventory)
  const inventory = query.result.status === 'success' ? query.result.data : []
  const visibleInventory = inventory.slice(0, inventoryPageSize)
  const hasNext = inventory.length > inventoryPageSize

  function openMovement(item: InventoryItem, direction: MovementDirection) {
    setNotice('')
    setSelected({ item, direction })
  }

  function movementRecorded(movement: StockMovement) {
    const label = movement.movementType === 'IN' ? 'Stock in' : 'Stock out'
    setNotice(`${label} recorded. Balance: ${formatQuantity(movement.balanceBefore)} → ${formatQuantity(movement.balanceAfter)} units.`)
    if (selected && filter !== 'all' && offset > 0 && visibleInventory.length === 1 && !hasNext) {
      const isLowStock = movement.balanceAfter <= selected.item.lowStockThreshold
      if (isLowStock !== (filter === 'low')) setOffset(Math.max(0, offset - inventoryPageSize))
    }
    setSelected(null)
    query.reload()
  }

  function openHistory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const id = positiveInteger(historyId.trim())
    if (id === null) {
      setHistoryError('Enter a valid product ID between 1 and 2,147,483,647.')
      return
    }
    navigate(`/inventory/${id}/movements`)
  }

  return (
    <>
      <CatalogHeading title="Inventory" description="Monitor stock balances, identify low stock and record warehouse movements.">
        <Link to="/products" className={secondaryButton}>{canManage ? 'Manage products' : 'View products'}</Link>
      </CatalogHeading>

      {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {selected && (
        <StockMovementPanel
          key={`${selected.item.productId}-${selected.direction}`}
          item={selected.item}
          direction={selected.direction}
          onCancel={() => setSelected(null)}
          onRecorded={movementRecorded}
          onInventoryChanged={query.reload}
        />
      )}

      <section aria-label="Inventory list" className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 p-4 sm:p-5">
          <ListSearch search={search} disabled={selected !== null} onSearch={(text) => {
            setSearch(text)
            setOffset(0)
            setNotice('')
          }} />
          <label className={`min-w-44 ${labelClass}`}>
            Stock status
            <select disabled={selected !== null} value={filter} className={fieldClass} onChange={(event) => {
              setFilter(event.target.value as StockFilter)
              setOffset(0)
              setNotice('')
            }}>
              <option value="all">All stock</option>
              <option value="low">Low stock (including zero)</option>
              <option value="available">Above threshold</option>
            </select>
          </label>
          <ListSortSelect options={inventorySortOptions} sort={sort} disabled={selected !== null} onSort={(next) => {
            setSort(next)
            setOffset(0)
            setNotice('')
          }} />
          <button type="button" disabled={selected !== null} onClick={query.reload} className={secondaryButton}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
        </div>

        {query.result.status === 'loading' && <div className="m-4"><ListLoading label="inventory" /></div>}
        {query.result.status === 'error' && <div className="m-4"><ListError message={query.result.message} onRetry={query.reload} /></div>}
        {query.result.status === 'success' && (
          <>
            {visibleInventory.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-600">No inventory records found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table aria-label="Inventory" className="w-full border-collapse text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th scope="col" className="px-3 py-3 sm:px-5">Product / SKU</th>
                      <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">On hand</th>
                      <th scope="col" className="hidden px-4 py-3 text-right md:table-cell">Low-stock threshold</th>
                      <th scope="col" className="hidden px-4 py-3 md:table-cell">Status</th>
                      <th scope="col" className="hidden px-4 py-3 xl:table-cell">Last updated (Bangkok)</th>
                      <th scope="col" className="px-3 py-3 text-right sm:px-5">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleInventory.map((item) => (
                      <tr key={item.productId} className="hover:bg-slate-50/70">
                        <td className="px-3 py-4 sm:px-5">
                          <p className="font-semibold wrap-anywhere text-slate-900">{item.name}</p>
                          <p className="mt-1 text-xs wrap-anywhere text-slate-500">{item.sku} · ID {item.productId}</p>
                          <p className="mt-1 block text-sm font-semibold text-slate-800 sm:hidden">{formatQuantity(item.quantityOnHand)} units</p>
                          <p className="mt-1 block text-xs text-slate-600 md:hidden">Threshold: {formatQuantity(item.lowStockThreshold)}</p>
                          <div className="mt-2 md:hidden"><StockBadge item={item} /></div>
                        </td>
                        <td className="hidden px-4 py-4 text-right font-semibold text-slate-900 tabular-nums sm:table-cell">{formatQuantity(item.quantityOnHand)}</td>
                        <td className="hidden px-4 py-4 text-right text-slate-700 tabular-nums md:table-cell">{formatQuantity(item.lowStockThreshold)}</td>
                        <td className="hidden px-4 py-4 md:table-cell"><StockBadge item={item} /></td>
                        <td className="hidden px-4 py-4 text-xs text-slate-600 xl:table-cell">
                          <time dateTime={item.updatedAt}>{formatMovementDate(item.updatedAt)}</time>
                        </td>
                        <td className="px-3 py-4 sm:px-5">
                          <div className="flex flex-wrap justify-end gap-2">
                            <button type="button" aria-label={`Stock in ${item.name}`} disabled={selected !== null} onClick={() => openMovement(item, 'IN')} className={secondaryButton}>
                              <ArrowDownToLine size={15} className="text-stockwise-700" aria-hidden="true" /> Stock in
                            </button>
                            {canManage && (
                              <button type="button" aria-label={`Stock out ${item.name}`} disabled={selected !== null} onClick={() => openMovement(item, 'OUT')} className={secondaryButton}>
                                <ArrowUpFromLine size={15} className="text-amber-700" aria-hidden="true" /> Stock out
                              </button>
                            )}
                            <Link aria-label={`History for ${item.name}`} to={`/inventory/${item.productId}/movements`} className={secondaryButton}>
                              <History size={15} aria-hidden="true" /> History
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <InventoryPagination offset={offset} count={visibleInventory.length} hasNext={hasNext} disabled={selected !== null} onChange={setOffset} />
          </>
        )}
      </section>

      <section aria-labelledby="history-lookup-title" className="mt-5 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <h2 id="history-lookup-title" className="font-semibold text-slate-900">Movement history by product ID</h2>
        <p className="mt-1 text-sm text-slate-600">Open the history of an active or archived product using its ID.</p>
        <form method="get" onSubmit={openHistory} className="mt-3 flex flex-wrap items-end gap-3">
          <label className={`min-w-0 ${labelClass}`}>
            Product ID
            <input required inputMode="numeric" value={historyId} onChange={(event) => { setHistoryId(event.target.value); setHistoryError('') }} className={fieldClass} />
          </label>
          <button type="submit" className={secondaryButton}><History size={16} aria-hidden="true" /> View history</button>
        </form>
        {historyError && <div className="mt-3"><ErrorNotice message={historyError} /></div>}
      </section>
    </>
  )
}
