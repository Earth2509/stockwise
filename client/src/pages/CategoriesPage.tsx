import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useState } from 'react'
import {
  CatalogHeading, ConfirmAction, ListError, ListLoading, primaryButton, secondaryButton,
} from '../catalog/CatalogControls'
import { CategoryForm } from '../catalog/CategoryForm'
import type { Category } from '../catalog/types'
import { useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiMutation } from '../lib/useApiMutation'
import { useApiQuery } from '../lib/useApiQuery'

type CategoryAction = { type: 'create' } | { type: 'edit' | 'delete'; category: Category }

export function CategoriesPage() {
  const request = useAuthenticatedApi()
  const [action, setAction] = useState<CategoryAction | null>(null)
  const [notice, setNotice] = useState('')
  const mutation = useApiMutation()
  const load = useCallback(
    async (signal: AbortSignal) => (await request<{ categories: Category[] }>('/categories', { signal })).categories,
    [request],
  )
  const query = useApiQuery(load)
  const locked = action !== null || mutation.busy

  function openAction(next: CategoryAction) {
    mutation.clearError()
    setNotice('')
    setAction(next)
  }

  function cancelAction() {
    mutation.clearError()
    setAction(null)
  }

  function saveCategory(name: string) {
    if (!action || action.type === 'delete') return
    const editing = action.type === 'edit'
    const path = editing ? `/categories/${action.category.id}` : '/categories'
    void mutation.run(
      (signal) => request(path, { method: editing ? 'PATCH' : 'POST', body: { name }, signal }),
      () => {
        setNotice(editing ? 'Category updated.' : 'Category created.')
        setAction(null)
        query.reload()
      },
    )
  }

  function deleteCategory() {
    if (action?.type !== 'delete') return
    void mutation.run(
      (signal) => request<void>(`/categories/${action.category.id}`, { method: 'DELETE', signal }),
      () => {
        setNotice('Category deleted.')
        setAction(null)
        query.reload()
      },
    )
  }

  return (
    <>
      <CatalogHeading title="Categories" description="Create and organize the categories used by your products.">
        <button type="button" disabled={locked || query.result.status !== 'success'} onClick={() => openAction({ type: 'create' })} className={primaryButton}>
          <Plus size={18} aria-hidden="true" /> Add category
        </button>
      </CatalogHeading>

      {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {action && action.type !== 'delete' && (
        <CategoryForm
          key={action.type === 'edit' ? action.category.id : 'new'}
          category={action.type === 'edit' ? action.category : null}
          busy={mutation.busy}
          error={mutation.error}
          onCancel={cancelAction}
          onSave={saveCategory}
        />
      )}
      {action?.type === 'delete' && (
        <ConfirmAction
          title={`Delete ${action.category.name}?`}
          message="Categories can be deleted only when no products reference them, including archived products."
          confirmLabel="Delete category"
          busy={mutation.busy}
          error={mutation.error}
          onCancel={cancelAction}
          onConfirm={deleteCategory}
        />
      )}

      {query.result.status === 'loading' && <ListLoading label="categories" />}
      {query.result.status === 'error' && <ListError message={query.result.message} onRetry={query.reload} />}
      {query.result.status === 'success' && (
        <section aria-label="Category catalog" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
            <h2 className="font-semibold text-slate-800">{query.result.data.length} {query.result.data.length === 1 ? 'category' : 'categories'}</h2>
            <button type="button" disabled={locked} onClick={query.reload} className={secondaryButton}>
              <RefreshCw size={16} aria-hidden="true" /> Refresh
            </button>
          </div>
          {query.result.data.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-600">No categories yet. Add a category to get started.</p>
          ) : (
            <table aria-label="Categories" className="w-full border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-3 sm:px-5">Category name</th>
                  <th scope="col" className="px-4 py-3 text-right sm:px-5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {query.result.data.map((category) => (
                  <tr key={category.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-4 font-semibold wrap-anywhere text-slate-900 sm:px-5">{category.name}</td>
                    <td className="px-4 py-4 sm:px-5">
                      <div className="flex flex-wrap justify-end gap-2 sm:flex-nowrap">
                        <button type="button" aria-label={`Edit ${category.name}`} disabled={locked} onClick={() => openAction({ type: 'edit', category })} className={secondaryButton}>
                          <Pencil size={15} aria-hidden="true" /> Edit
                        </button>
                        <button type="button" aria-label={`Delete ${category.name}`} disabled={locked} onClick={() => openAction({ type: 'delete', category })} className={secondaryButton}>
                          <Trash2 size={15} aria-hidden="true" /> Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  )
}
