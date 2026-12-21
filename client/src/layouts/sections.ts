import { Boxes, Package, ReceiptText, Tags, TrendingUp } from 'lucide-react'

export const workspaceSections = [
  {
    path: '/products',
    label: 'Products',
    description: 'Manage products, pricing, and SKU information.',
    icon: Package,
  },
  {
    path: '/categories',
    label: 'Categories',
    description: 'Organize products into inventory categories.',
    icon: Tags,
  },
  {
    path: '/inventory',
    label: 'Inventory',
    description: 'Review stock levels and inventory movements.',
    icon: Boxes,
  },
  {
    path: '/sales',
    label: 'Sales',
    description: 'Record sales and review transaction history.',
    icon: ReceiptText,
  },
  {
    path: '/forecasting',
    label: 'Forecasting',
    description: 'Forecast demand and review reorder recommendations.',
    icon: TrendingUp,
  },
] as const

export type WorkspaceSection = (typeof workspaceSections)[number]
