export type SaleSummary = {
  id: number
  saleNumber: string
  soldAt: string
  createdBy: number | null
  itemCount: number
  totalAmount: string
  totalCost?: string
  grossProfit?: string
}

export type SaleItem = {
  productId: number
  sku: string
  name: string
  quantity: number
  unitPrice: string
  unitCost?: string
  lineTotal: string
}

export type Sale = SaleSummary & { items: SaleItem[] }

export type SaleLine = { productId: number; quantity: number }
