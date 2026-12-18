import type { InventoryItem } from './types'

export function StockBadge({ item }: { item: InventoryItem }) {
  const label = item.quantityOnHand === 0 ? 'Out of stock' : item.isLowStock ? 'Low stock' : 'In stock'
  const colors = item.quantityOnHand === 0
    ? 'bg-red-50 text-red-800 ring-red-200'
    : item.isLowStock
      ? 'bg-amber-50 text-amber-800 ring-amber-200'
      : 'bg-emerald-50 text-emerald-800 ring-emerald-200'

  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${colors}`}>{label}</span>
}
