import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Category, Product, ProductDraft, ProductFields } from './types'
import { ErrorNotice, fieldClass, labelClass, primaryButton, secondaryButton } from './CatalogControls'

const moneyPattern = /^\d{1,10}(?:\.\d{1,2})?$/
const integerMax = 2147483647

function nonnegativeInteger(value: string) {
  return /^\d+$/.test(value) && Number(value) <= integerMax
}

function initialDraft(product: Product | null, categoryId: string): ProductDraft {
  return {
    categoryId: product ? String(product.categoryId) : categoryId,
    sku: product?.sku ?? '',
    name: product?.name ?? '',
    description: product?.description ?? '',
    unitPrice: product?.unitPrice ?? '',
    unitCost: product?.unitCost ?? '',
    lowStockThreshold: String(product?.lowStockThreshold ?? 0),
    leadTimeDays: String(product?.leadTimeDays ?? 0),
  }
}

export function ProductForm({ product, categories, defaultCategory, busy, error, onCancel, onSave }: {
  product: Product | null
  categories: Category[]
  defaultCategory: string
  busy: boolean
  error: string
  onCancel: () => void
  onSave: (fields: ProductFields) => void
}) {
  const [draft, setDraft] = useState(() => initialDraft(product, defaultCategory))
  const [validationError, setValidationError] = useState('')

  function update(field: keyof ProductDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }))
    setValidationError('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const sku = draft.sku.trim()
    const name = draft.name.trim()
    const description = draft.description.trim()
    const categoryId = Number(draft.categoryId)
    if (!sku || !name || !categories.some((category) => category.id === categoryId)) {
      setValidationError('Enter a product name, SKU and valid category.')
      return
    }
    if ([...sku].length > 64 || [...name].length > 160 || [...description].length > 2000 ||
      [sku, name, description].some((text) => text.includes('\0'))) {
      setValidationError('Use up to 64 characters for SKU, 160 for name and 2,000 for description.')
      return
    }
    if (!moneyPattern.test(draft.unitPrice.trim()) || !moneyPattern.test(draft.unitCost.trim())) {
      setValidationError('Enter prices and costs with up to 10 digits and 2 decimal places.')
      return
    }
    if (!nonnegativeInteger(draft.lowStockThreshold) || !nonnegativeInteger(draft.leadTimeDays)) {
      setValidationError('Enter whole, nonnegative values for low-stock threshold and lead time.')
      return
    }

    onSave({
      categoryId, sku, name,
      description: description || null,
      unitPrice: draft.unitPrice.trim(),
      unitCost: draft.unitCost.trim(),
      lowStockThreshold: Number(draft.lowStockThreshold),
      leadTimeDays: Number(draft.leadTimeDays),
    })
  }

  return (
    <section aria-labelledby="product-form-title" className="mb-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 id="product-form-title" className="text-xl font-semibold text-slate-900">{product ? 'Edit product' : 'Add product'}</h2>
      <form method="post" onSubmit={submit} className="mt-5 space-y-4">
        {(validationError || error) && <ErrorNotice message={validationError || error} />}
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            Product name
            <input autoFocus required value={draft.name} onChange={(event) => update('name', event.target.value)} className={fieldClass} />
          </label>
          <label className={labelClass}>
            SKU
            <input required value={draft.sku} onChange={(event) => update('sku', event.target.value)} className={fieldClass} />
          </label>
          <label className={labelClass}>
            Category
            <select required value={draft.categoryId} onChange={(event) => update('categoryId', event.target.value)} className={fieldClass}>
              <option value="">Select a category</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <label className={labelClass}>
            Lead time (days)
            <input required type="number" min={0} max={integerMax} step={1} value={draft.leadTimeDays} onChange={(event) => update('leadTimeDays', event.target.value)} className={fieldClass} />
          </label>
          <label className={labelClass}>
            Unit price (THB)
            <input required inputMode="decimal" value={draft.unitPrice} onChange={(event) => update('unitPrice', event.target.value)} className={fieldClass} />
          </label>
          <label className={labelClass}>
            Unit cost (THB)
            <input required inputMode="decimal" value={draft.unitCost} onChange={(event) => update('unitCost', event.target.value)} className={fieldClass} />
          </label>
          <label className={labelClass}>
            Low-stock threshold
            <input required type="number" min={0} max={integerMax} step={1} value={draft.lowStockThreshold} onChange={(event) => update('lowStockThreshold', event.target.value)} className={fieldClass} />
          </label>
          <label className={labelClass}>
            Description (optional)
            <textarea rows={3} value={draft.description} onChange={(event) => update('description', event.target.value)} className={fieldClass} />
          </label>
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Saving…' : product ? 'Save changes' : 'Create product'}</button>
        </div>
      </form>
    </section>
  )
}
