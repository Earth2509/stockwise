import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import { ErrorNotice, ListError, ListLoading, fieldClass, labelClass, primaryButton, secondaryButton } from '../catalog/CatalogControls'
import type { Product } from '../catalog/types'
import { formatQuantity, positiveInteger } from '../inventory/format'
import type { InventoryItem } from '../inventory/types'
import { ApiError, useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiMutation } from '../lib/useApiMutation'
import { useApiQuery } from '../lib/useApiQuery'
import { formatCents, formatMoney, toCents } from './money'
import { clearPendingSale, markPendingSale } from './pendingSale'
import type { Sale, SaleLine } from './types'

const maxLines = 100
const catalogPageSize = 100

async function loadAll<T>(fetchPage: (offset: number) => Promise<T[]>) {
  const records: T[] = []
  for (let offset = 0; ; offset += catalogPageSize) {
    const page = await fetchPage(offset)
    records.push(...page)
    if (page.length < catalogPageSize) return records
  }
}

type DraftLine = { product: Product; quantity: string }

export function SaleForm({ onCancel, onRecorded, onUnconfirmed }: {
  onCancel: () => void
  onRecorded: (sale: Sale) => void
  onUnconfirmed: () => void
}) {
  const request = useAuthenticatedApi()
  const mutation = useApiMutation()
  const [lines, setLines] = useState<DraftLine[]>([])
  const [selected, setSelected] = useState('')
  const [validationError, setValidationError] = useState('')

  const loadCatalog = useCallback(async (signal: AbortSignal) => {
    const [products, inventory] = await Promise.all([
      loadAll(async (offset) => (await request<{ products: Product[] }>(`/products?limit=${catalogPageSize}&offset=${offset}`, { signal })).products),
      loadAll(async (offset) => (await request<{ inventory: InventoryItem[] }>(`/inventory?limit=${catalogPageSize}&offset=${offset}`, { signal })).inventory),
    ])
    return { products, balances: new Map(inventory.map((item) => [item.productId, item.quantityOnHand])) }
  }, [request])
  const catalog = useApiQuery(loadCatalog)
  const data = catalog.result.status === 'success' ? catalog.result.data : null
  const products = new Map(data?.products.map((product) => [product.id, product]))
  const available = data?.products.filter((product) => !lines.some((line) => line.product.id === product.id)) ?? []
  const selectedProduct = available.find((product) => product.id === Number(selected))
  const canAdd = selectedProduct && (data?.balances.get(selectedProduct.id) ?? 0) > 0 && lines.length < maxLines

  function lineError(line: DraftLine) {
    if (!data) return ''
    if (!products.has(line.product.id)) return 'This product is no longer available.'
    const quantity = positiveInteger(line.quantity)
    if (quantity === null) return 'Enter a positive whole-number quantity.'
    const balance = data.balances.get(line.product.id)
    if (balance === undefined || quantity > balance) return 'Quantity exceeds available stock.'
    return ''
  }

  const invalid = lines.some((line) => lineError(line))
  const estimatedTotal = lines.reduce((total, line) => {
    const product = products.get(line.product.id) ?? line.product
    return total + toCents(product.unitPrice) * BigInt(positiveInteger(line.quantity) ?? 0)
  }, 0n)

  function editLines(next: DraftLine[]) {
    setLines(next)
    setValidationError('')
    mutation.clearError()
  }

  function addProduct() {
    if (!canAdd || !selectedProduct) return
    editLines([...lines, { product: selectedProduct, quantity: '1' }])
    setSelected('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mutation.busy || !data) return
    if (!lines.length || invalid) {
      setValidationError('Add at least one product and correct the quantities before recording the sale.')
      return
    }
    const items: SaleLine[] = lines.map((line) => ({ productId: line.product.id, quantity: Number(line.quantity) }))
    setValidationError('')
    void mutation.run(async (signal) => {
      markPendingSale()
      try {
        const { sale } = await request<{ sale: Sale }>('/sales', { method: 'POST', body: { items }, signal })
        if (!sale || !positiveInteger(String(sale.id)) || !sale.saleNumber || !Array.isArray(sale.items) ||
          sale.items.length !== items.length || !items.every((item) => sale.items.some((saved) =>
            saved.productId === item.productId && saved.quantity === item.quantity))) {
          throw new Error('Unexpected sale response.')
        }
        if (!signal.aborted) clearPendingSale()
        return sale
      } catch (error: unknown) {
        if (error instanceof ApiError && [400, 401, 409, 422].includes(error.status)) {
          clearPendingSale()
          if (!signal.aborted && (error.status === 409 || error.status === 422)) catalog.reload()
          throw error
        }
        if (!signal.aborted) onUnconfirmed()
        throw error
      }
    }, onRecorded)
  }

  return (
    <section aria-labelledby="new-sale-title" className="mb-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="new-sale-title" className="text-xl font-semibold text-slate-900">New sale</h2>
          <p className="mt-1 text-sm text-slate-600">Add products and quantities. Stock is deducted when the sale is recorded.</p>
        </div>
        <button type="button" className={secondaryButton} disabled={mutation.busy} onClick={catalog.reload}>
          <RefreshCw size={16} aria-hidden="true" /> Refresh stock
        </button>
      </div>
      <div className="mt-4 space-y-3">
        {catalog.result.status === 'loading' && <ListLoading label="products and stock" />}
        {catalog.result.status === 'error' && <ListError message={catalog.result.message} onRetry={catalog.reload} />}
        {data && !data.products.length && <p className="text-sm text-slate-600">No active products available.</p>}
      </div>
      <form onSubmit={submit} className="mt-4 space-y-4">
        {(validationError || mutation.error) && <ErrorNotice message={validationError || mutation.error} />}
        <fieldset disabled={mutation.busy || !data} className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className={`min-w-0 flex-1 ${labelClass}`}>
              Product
              <select value={selected} onChange={(event) => setSelected(event.target.value)} className={fieldClass}>
                <option value="">Select a product</option>
                {available.map((product) => {
                  const stock = data?.balances.get(product.id) ?? 0
                  return <option key={product.id} value={product.id} disabled={stock === 0}>{product.name} · {product.sku} · {formatQuantity(stock)} in stock</option>
                })}
              </select>
            </label>
            <button type="button" disabled={!canAdd} onClick={addProduct} className={secondaryButton}><Plus size={16} aria-hidden="true" /> Add item</button>
          </div>
          {lines.length === 0 ? <p className="rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-600">Your sale has no items yet.</p> : (
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
              {lines.map((line) => {
                const product = products.get(line.product.id) ?? line.product
                const stock = data?.balances.get(product.id)
                const error = lineError(line)
                const quantity = positiveInteger(line.quantity) ?? 0
                return (
                  <li key={product.id} className="grid items-start gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_7rem_minmax(0,9rem)_auto] sm:p-4">
                    <div className="min-w-0">
                      <p className="font-semibold wrap-anywhere text-slate-900">{product.name}</p>
                      <p className="text-xs text-slate-500">{product.sku} · THB {formatMoney(product.unitPrice)} / unit</p>
                      <p className="mt-1 text-xs text-slate-600">{stock === undefined ? 'Stock unavailable' : `${formatQuantity(stock)} available`}</p>
                    </div>
                    <label className={labelClass}>
                      Quantity
                      <input aria-label={`Quantity for ${product.name}`} inputMode="numeric" value={line.quantity} onChange={(event) => editLines(lines.map((entry) => entry.product.id === product.id ? { ...entry, quantity: event.target.value } : entry))} className={fieldClass} aria-invalid={Boolean(error)} />
                    </label>
                    <div className="sm:text-right">
                      <p className="text-xs font-medium text-slate-500">Line total (THB)</p>
                      <p className="mt-1 font-semibold wrap-anywhere text-slate-900 tabular-nums">{formatCents(toCents(product.unitPrice) * BigInt(quantity))}</p>
                    </div>
                    <button type="button" aria-label={`Remove ${product.name}`} onClick={() => editLines(lines.filter((entry) => entry.product.id !== product.id))} className={secondaryButton}><Trash2 size={16} aria-hidden="true" /><span className="sm:hidden">Remove</span></button>
                    {error && <p className="text-sm text-red-700 sm:col-span-full">{product.name}: {error}</p>}
                  </li>
                )
              })}
            </ul>
          )}
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-stockwise-100 p-4">
          <div>
            <p className="text-xs text-stockwise-950">Estimated total (THB)</p>
            <p className="text-2xl font-bold wrap-anywhere text-stockwise-950 tabular-nums">{formatCents(estimatedTotal)}</p>
            <p className="mt-1 text-xs text-slate-600">Final prices and stock are verified by the API.</p>
          </div>
          <p className="text-sm text-stockwise-950">{lines.length} / {maxLines} products</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={mutation.busy} onClick={onCancel} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={mutation.busy || !data || !lines.length || invalid} className={primaryButton}>{mutation.busy ? 'Recording…' : 'Record sale'}</button>
        </div>
      </form>
    </section>
  )
}
