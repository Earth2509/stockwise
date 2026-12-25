import { Archive, Pencil, Plus, RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { useCurrentUser } from '../auth/context'
import {
  CatalogHeading, ConfirmAction, ListError, ListLoading,
  fieldClass, primaryButton, secondaryButton,
} from '../catalog/CatalogControls'
import { ListSearch, ListSortSelect } from '../catalog/ListFilters'
import type { ListSort, ListSortOption } from '../catalog/ListFilters'
import { ProductForm } from '../catalog/ProductForm'
import type { Category, Product, ProductFields } from '../catalog/types'
import { useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiMutation } from '../lib/useApiMutation'
import { useApiQuery } from '../lib/useApiQuery'

const pageSize = 20
const money = new Intl.NumberFormat('en-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const productSortOptions: ListSortOption[] = [
  { field: 'id', direction: 'asc', label: 'Product ID' },
  { field: 'name', direction: 'asc', label: 'Name A–Z' },
  { field: 'name', direction: 'desc', label: 'Name Z–A' },
  { field: 'sku', direction: 'asc', label: 'SKU A–Z' },
  { field: 'sku', direction: 'desc', label: 'SKU Z–A' },
  { field: 'unitPrice', direction: 'asc', label: 'Price: low to high' },
  { field: 'unitPrice', direction: 'desc', label: 'Price: high to low' },
  { field: 'createdAt', direction: 'desc', label: 'Newest first' },
  { field: 'createdAt', direction: 'asc', label: 'Oldest first' },
]

type ProductAction = { type: 'create' } | { type: 'edit' | 'archive'; product: Product }

export function ProductsPage() {
  const canManage = useCurrentUser().role !== 'staff'
  const request = useAuthenticatedApi()
  const [filter, setFilter] = useState({ categoryId: '', search: '', offset: 0 })
  const { categoryId, search, offset } = filter
  const [sort, setSort] = useState<ListSort>({ field: 'id', direction: 'asc' })
  const [action, setAction] = useState<ProductAction | null>(null)
  const [notice, setNotice] = useState('')
  const mutation = useApiMutation()

  const loadCategories = useCallback(async (signal: AbortSignal) => {
    const { categories } = await request<{ categories: Category[] }>('/categories', { signal })
    if (!signal.aborted) {
      setFilter((current) => current.categoryId && !categories.some((category) => String(category.id) === current.categoryId)
        ? { ...current, categoryId: '', offset: 0 }
        : current)
    }
    return categories
  }, [request])
  const loadProducts = useCallback(async (signal: AbortSignal) => {
    const params = new URLSearchParams({
      limit: String(pageSize + 1), offset: String(offset), sortBy: sort.field, sortDir: sort.direction,
    })
    if (categoryId) params.set('categoryId', categoryId)
    if (search) params.set('search', search)
    return (await request<{ products: Product[] }>(`/products?${params}`, { signal })).products
  }, [request, offset, categoryId, search, sort])

  const categoriesQuery = useApiQuery(loadCategories)
  const productsQuery = useApiQuery(loadProducts)
  const categories = categoriesQuery.result.status === 'success' ? categoriesQuery.result.data : []
  const products = productsQuery.result.status === 'success' ? productsQuery.result.data : []
  const visibleProducts = products.slice(0, pageSize)
  const hasNextPage = products.length > pageSize
  const locked = action !== null || mutation.busy
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]))

  function openAction(next: ProductAction) {
    mutation.clearError()
    setNotice('')
    setAction(next)
  }

  function cancelAction() {
    mutation.clearError()
    setAction(null)
  }

  function returnToPreviousPageIfEmpty() {
    if (offset > 0 && visibleProducts.length === 1 && !hasNextPage) {
      setFilter((current) => ({ ...current, offset: Math.max(0, current.offset - pageSize) }))
    }
  }

  function saveProduct(fields: ProductFields) {
    if (!action || action.type === 'archive') return
    const editing = action.type === 'edit'
    const path = editing ? `/products/${action.product.id}` : '/products'
    const body = editing
      ? Object.fromEntries(Object.entries(fields).filter(([key, value]) => {
        const previous = action.product[key as keyof ProductFields]
        // An empty description and null both represent an empty form field.
        return key === 'description' ? (value ?? '') !== (previous ?? '') : value !== previous
      }))
      : fields

    if (editing && Object.keys(body).length === 0) {
      setNotice('No changes to save.')
      setAction(null)
      productsQuery.reload()
      return
    }

    void mutation.run(
      (signal) => request(path, { method: editing ? 'PATCH' : 'POST', body, signal }),
      () => {
        setNotice(editing ? 'Product updated.' : 'Product created.')
        setAction(null)
        if (editing && search && (Object.hasOwn(body, 'name') || Object.hasOwn(body, 'sku'))) {
          setFilter((current) => ({ ...current, offset: 0 }))
        } else if (editing && categoryId && fields.categoryId !== Number(categoryId)) {
          returnToPreviousPageIfEmpty()
        }
        productsQuery.reload()
      },
    )
  }

  function archiveProduct() {
    if (action?.type !== 'archive') return
    void mutation.run(
      (signal) => request<void>(`/products/${action.product.id}`, { method: 'DELETE', signal }),
      () => {
        setNotice('Product archived. Stock and history have been retained.')
        setAction(null)
        returnToPreviousPageIfEmpty()
        productsQuery.reload()
      },
    )
  }

  return (
    <>
      <CatalogHeading title="Products" description={canManage ? 'Manage SKUs, prices, costs and warehouse replenishment settings.' : 'Browse products, selling prices and stock thresholds.'}>
        {canManage && (
          <button type="button" disabled={locked || categoriesQuery.result.status !== 'success' || categories.length === 0} onClick={() => openAction({ type: 'create' })} className={primaryButton}>
            <Plus size={18} aria-hidden="true" /> Add product
          </button>
        )}
      </CatalogHeading>

      {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {categoriesQuery.result.status === 'error' && <div className="mb-5"><ListError message={categoriesQuery.result.message} onRetry={categoriesQuery.reload} /></div>}
      {canManage && categoriesQuery.result.status === 'success' && categories.length === 0 && (
        <div className="mb-5 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
          Create a category before adding products. <Link to="/categories" className="font-semibold text-stockwise-700 underline">Manage categories</Link>
        </div>
      )}

      {action && action.type !== 'archive' && (
        <ProductForm
          key={action.type === 'edit' ? action.product.id : 'new'}
          product={action.type === 'edit' ? action.product : null}
          categories={categories}
          defaultCategory={categoryId}
          busy={mutation.busy}
          error={mutation.error}
          onCancel={cancelAction}
          onSave={saveProduct}
        />
      )}
      {action?.type === 'archive' && (
        <ConfirmAction
          title={`Archive ${action.product.name}?`}
          message="This product will disappear from active lists. Its SKU, inventory and transaction history will be retained."
          confirmLabel="Archive product"
          busy={mutation.busy}
          error={mutation.error}
          onCancel={cancelAction}
          onConfirm={archiveProduct}
        />
      )}

      <section aria-label="Product catalog" className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 p-4 sm:p-5">
          <ListSearch search={search} disabled={locked} onSearch={(text) => {
            setFilter((current) => ({ ...current, search: text, offset: 0 }))
            setNotice('')
          }} />
          <label className="min-w-44 text-sm font-semibold text-slate-700">
            Filter by category
            <select value={categoryId} disabled={locked || categoriesQuery.result.status !== 'success'} className={fieldClass} onChange={(event) => { setFilter((current) => ({ ...current, categoryId: event.target.value, offset: 0 })); setNotice('') }}>
              <option value="">All categories</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <ListSortSelect options={productSortOptions} sort={sort} disabled={locked} onSort={(next) => {
            setSort(next)
            setFilter((current) => ({ ...current, offset: 0 }))
            setNotice('')
          }} />
          <button type="button" disabled={locked} onClick={() => { categoriesQuery.reload(); productsQuery.reload() }} className={secondaryButton}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
        </div>

        {productsQuery.result.status === 'loading' && <div className="m-4"><ListLoading label="products" /></div>}
        {productsQuery.result.status === 'error' && <div className="m-4"><ListError message={productsQuery.result.message} onRetry={productsQuery.reload} /></div>}
        {productsQuery.result.status === 'success' && (
          <>
            {visibleProducts.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-600">No products found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table aria-label="Products" className="w-full border-collapse text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th scope="col" className="px-3 py-3 sm:px-5">Product / SKU</th>
                      <th scope="col" className="hidden px-4 py-3 md:table-cell">Category</th>
                      <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">Price (THB)</th>
                      {canManage && (
                        <th scope="col" className="hidden px-4 py-3 text-right xl:table-cell">Cost (THB)</th>
                      )}
                      <th scope="col" className="hidden px-4 py-3 text-right xl:table-cell">Low-stock threshold</th>
                      <th scope="col" className="hidden px-4 py-3 text-right xl:table-cell">Lead time (days)</th>
                      {canManage && (
                        <th scope="col" className="px-3 py-3 text-right sm:px-5">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleProducts.map((product) => (
                      <tr key={product.id} className="hover:bg-slate-50/70">
                        <td className="min-w-0 px-3 py-4 sm:px-5">
                          <p className="font-semibold wrap-anywhere text-slate-900">{product.name}</p>
                          <p className="mt-1 text-xs wrap-anywhere text-slate-500">{product.sku}</p>
                          <span className="mt-1 block text-xs wrap-anywhere text-slate-600 md:hidden">{categoryNames.get(product.categoryId) ?? `Category #${product.categoryId}`}</span>
                          <span className="mt-1 block text-xs font-medium text-slate-700 sm:hidden">THB {money.format(Number(product.unitPrice))}</span>
                        </td>
                        <td className="hidden px-4 py-4 wrap-anywhere text-slate-700 md:table-cell">{categoryNames.get(product.categoryId) ?? `Category #${product.categoryId}`}</td>
                        <td className="hidden px-4 py-4 text-right whitespace-nowrap text-slate-800 tabular-nums sm:table-cell">{money.format(Number(product.unitPrice))}</td>
                        {canManage && product.unitCost !== undefined && (
                          <td className="hidden px-4 py-4 text-right whitespace-nowrap text-slate-700 tabular-nums xl:table-cell">{money.format(Number(product.unitCost))}</td>
                        )}
                        <td className="hidden px-4 py-4 text-right text-slate-700 tabular-nums xl:table-cell">{product.lowStockThreshold}</td>
                        <td className="hidden px-4 py-4 text-right text-slate-700 tabular-nums xl:table-cell">{product.leadTimeDays}</td>
                        {canManage && (
                          <td className="px-3 py-4 sm:px-5">
                            <div className="flex flex-wrap justify-end gap-2 sm:flex-nowrap">
                              <button type="button" aria-label={`Edit ${product.name}`} disabled={locked || categoriesQuery.result.status !== 'success'} onClick={() => openAction({ type: 'edit', product })} className={secondaryButton}>
                                <Pencil size={15} aria-hidden="true" /> Edit
                              </button>
                              <button type="button" aria-label={`Archive ${product.name}`} disabled={locked} onClick={() => openAction({ type: 'archive', product })} className={secondaryButton}>
                                <Archive size={15} aria-hidden="true" /> Archive
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-4 text-sm sm:px-5">
              <span className="text-slate-600">{visibleProducts.length ? `Showing ${offset + 1}–${offset + visibleProducts.length}` : '0 products on this page'}</span>
              <div className="flex gap-2">
                <button type="button" disabled={locked || offset === 0} onClick={() => setFilter((current) => ({ ...current, offset: Math.max(0, current.offset - pageSize) }))} className={secondaryButton}>Previous</button>
                <button type="button" disabled={locked || !hasNextPage || offset > 2147483647 - pageSize} onClick={() => setFilter((current) => ({ ...current, offset: current.offset + pageSize }))} className={secondaryButton}>Next</button>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  )
}
