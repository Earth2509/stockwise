import { secondaryButton } from '../catalog/CatalogControls'
import { stockLimit } from './format'

export const inventoryPageSize = 20

export function InventoryPagination({ offset, count, hasNext, disabled = false, onChange }: {
  offset: number
  count: number
  hasNext: boolean
  disabled?: boolean
  onChange: (offset: number) => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-4 text-sm sm:px-5">
      <span className="text-slate-600">{count ? `Showing ${offset + 1}–${offset + count}` : '0 records on this page'}</span>
      <div className="flex gap-2">
        <button type="button" disabled={disabled || offset === 0} onClick={() => onChange(Math.max(0, offset - inventoryPageSize))} className={secondaryButton}>Previous</button>
        <button type="button" disabled={disabled || !hasNext || offset > stockLimit - inventoryPageSize} onClick={() => onChange(offset + inventoryPageSize)} className={secondaryButton}>Next</button>
      </div>
    </div>
  )
}
