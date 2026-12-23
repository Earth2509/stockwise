import { useState } from 'react'
import { fieldClass, labelClass, secondaryButton } from './CatalogControls'

export type ListSort = { field: string; direction: 'asc' | 'desc' }
export type ListSortOption = ListSort & { label: string }

export function ListSearch({ search, disabled, onSearch }: {
  search: string
  disabled: boolean
  onSearch: (search: string) => void
}) {
  const [draft, setDraft] = useState(search)

  return (
    <form className="flex min-w-0 grow flex-wrap items-end gap-2" onSubmit={(event) => {
      event.preventDefault()
      const text = draft.trim()
      setDraft(text)
      onSearch(text)
    }}>
      <label className={`min-w-36 flex-1 ${labelClass}`}>
        Search by name or SKU
        <input type="search" maxLength={160} className={fieldClass} value={draft} disabled={disabled}
          onChange={(event) => setDraft(event.target.value)} />
      </label>
      <button type="submit" className={secondaryButton} disabled={disabled}>Search</button>
      {(draft || search) && (
        <button type="button" className={secondaryButton} disabled={disabled} onClick={() => {
          setDraft('')
          onSearch('')
        }}>Clear search</button>
      )}
    </form>
  )
}

export function ListSortSelect({ options, sort, disabled, onSort }: {
  options: readonly ListSortOption[]
  sort: ListSort
  disabled: boolean
  onSort: (sort: ListSort) => void
}) {
  const valueFor = ({ field, direction }: ListSort) => `${field}:${direction}`

  return (
    <label className={`max-w-full shrink-0 ${labelClass}`}>
      Sort by
      <select value={valueFor(sort)} className={fieldClass} disabled={disabled} onChange={(event) => {
        const choice = options.find((option) => valueFor(option) === event.target.value)
        if (choice) onSort({ field: choice.field, direction: choice.direction })
      }}>
        {options.map((option) => (
          <option key={valueFor(option)} value={valueFor(option)}>{option.label}</option>
        ))}
      </select>
    </label>
  )
}
