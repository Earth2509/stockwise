import { Boxes, Package, ReceiptText, Tags } from 'lucide-react'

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
] as const

export type WorkspaceSection = (typeof workspaceSections)[number]
