export type DateRange = { startDate: string; endDate: string }

type SalesMetrics = {
  saleCount: number
  unitsSold: string
  revenue: string
  cost?: string
  grossProfit?: string
}

export type DashboardSummary = SalesMetrics & {
  activeProductCount: number
  lowStockCount: number
  outOfStockCount: number
}

export type DailySales = SalesMetrics & { date: string }

export type TopProduct = {
  productId: number
  sku: string
  name: string
  unitsSold: string
  revenue: string
}

export type LowStockProduct = {
  productId: number
  sku: string
  name: string
  quantityOnHand: number
  lowStockThreshold: number
}

export type Dashboard = {
  period: DateRange & { timeZone: string }
  summary: DashboardSummary
  dailySales: DailySales[]
  topProducts: TopProduct[]
  lowStockProducts: LowStockProduct[]
}
