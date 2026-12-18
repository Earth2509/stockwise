export type InventoryItem = {
  productId: number
  sku: string
  name: string
  quantityOnHand: number
  lowStockThreshold: number
  updatedAt: string
  isLowStock: boolean
}

export type MovementDirection = 'IN' | 'OUT'

export type StockMovement = {
  id: number
  productId: number
  saleId: number | null
  movementType: MovementDirection | 'SALE'
  quantity: number
  balanceBefore: number
  balanceAfter: number
  occurredAt: string
  createdBy: number | null
  note: string | null
}
