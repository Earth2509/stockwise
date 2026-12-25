export type Category = {
  id: number
  name: string
  createdAt: string
}

export type ProductFields = {
  categoryId: number
  sku: string
  name: string
  description: string | null
  unitPrice: string
  unitCost: string
  lowStockThreshold: number
  leadTimeDays: number
}

export type Product = Omit<ProductFields, 'unitCost'> & {
  unitCost?: string
  id: number
  createdAt: string
  updatedAt: string
}

export type ProductDraft = { [Key in keyof ProductFields]: string }
