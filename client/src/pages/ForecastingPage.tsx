import { RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { CatalogHeading, ListError, ListLoading, fieldClass, labelClass, secondaryButton } from '../catalog/CatalogControls'
import type { Product } from '../catalog/types'
import { ForecastProduct } from '../forecasting/ForecastProduct'
import { loadAllPages } from '../lib/loadAllPages'
import { useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiQuery } from '../lib/useApiQuery'

export function ForecastingPage() {
  const request = useAuthenticatedApi()
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const loadProducts = useCallback((signal: AbortSignal) => loadAllPages(async (limit, offset) =>
    (await request<{ products: Product[] }>(`/products?limit=${limit}&offset=${offset}`, { signal })).products
  ), [request])
  const catalog = useApiQuery(loadProducts)
  const products = catalog.result.status === 'success' ? catalog.result.data : []
  const selected = products.find((product) => product.id === selectedId) ?? products[0]

  return (
    <>
      <CatalogHeading title="Forecasting" description="Plan replenishment with recent sales, seven-day demand forecasts, and current inventory.">
        <Link to="/inventory" className={secondaryButton}>View inventory</Link>
      </CatalogHeading>
      {catalog.result.status === 'loading' && <ListLoading label="products" />}
      {catalog.result.status === 'error' && <ListError message={catalog.result.message} onRetry={catalog.reload} />}
      {catalog.result.status === 'success' && products.length === 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">No active products</h2>
          <p className="mt-2 text-sm text-slate-600">Add a product to start tracking demand.</p>
          <Link to="/products" className={`${secondaryButton} mt-4`}>Manage products</Link>
        </section>
      )}
      {selected && (
        <>
          <section aria-label="Product selection" className="mb-5 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <label className={`w-full min-w-0 sm:flex-1 ${labelClass}`}>
              Product
              <select value={String(selected.id)} onChange={(event) => setSelectedId(Number(event.target.value))} className={fieldClass}>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>{product.name} ({product.sku})</option>
                ))}
              </select>
            </label>
            <button type="button" className={secondaryButton} onClick={catalog.reload}>
              <RefreshCw size={16} aria-hidden="true" /> Refresh products
            </button>
          </section>
          <ForecastProduct key={selected.id} product={selected} />
        </>
      )}
    </>
  )
}
