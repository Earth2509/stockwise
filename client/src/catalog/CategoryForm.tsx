import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Category } from './types'
import { ErrorNotice, fieldClass, labelClass, primaryButton, secondaryButton } from './CatalogControls'

export function CategoryForm({ category, busy, error, onCancel, onSave }: {
  category: Category | null
  busy: boolean
  error: string
  onCancel: () => void
  onSave: (name: string) => void
}) {
  const [name, setName] = useState(category?.name ?? '')
  const [validationError, setValidationError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim() || [...name.trim()].length > 120 || name.includes('\0')) {
      setValidationError('Enter a category name of 1 to 120 characters.')
      return
    }
    setValidationError('')
    onSave(name.trim())
  }

  return (
    <section aria-labelledby="category-form-title" className="mb-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 id="category-form-title" className="text-xl font-semibold text-slate-900">{category ? 'Edit category' : 'Add category'}</h2>
      <form method="post" onSubmit={submit} className="mt-4 space-y-4">
        {(validationError || error) && <ErrorNotice message={validationError || error} />}
        <label className={labelClass}>
          Category name
          <input autoFocus required value={name} onChange={(event) => { setName(event.target.value); setValidationError('') }} disabled={busy} className={fieldClass} />
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Saving…' : category ? 'Save changes' : 'Create category'}</button>
        </div>
      </form>
    </section>
  )
}
