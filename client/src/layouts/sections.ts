import { Boxes, Package, ReceiptText, Tags, TrendingUp, Users } from 'lucide-react'
import type { Role } from '../auth/api'

const management: Role[] = ['admin', 'manager']

export const workspaceSections = [
  {
    path: '/products',
    label: 'Products',
    description: 'Manage products, pricing, and SKU information.',
    icon: Package,
    staffDescription: 'Browse products, prices and stock thresholds.',
  },
  {
    path: '/categories',
    label: 'Categories',
    description: 'Organize products into inventory categories.',
    icon: Tags,
    roles: management,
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
    staffDescription: 'Record sales and review your own transactions.',
  },
  {
    path: '/forecasting',
    label: 'Forecasting',
    description: 'Forecast demand and review reorder recommendations.',
    icon: TrendingUp,
    roles: management,
  },
  {
    path: '/users',
    label: 'User management',
    description: 'Create accounts and manage roles and access.',
    icon: Users,
    roles: ['admin'] as Role[],
  },
] as const

export type WorkspaceSection = (typeof workspaceSections)[number]

export function canAccessSection(section: WorkspaceSection, role: Role) {
  return !('roles' in section) || section.roles.includes(role)
}

export function sectionsFor(role: Role) {
  return workspaceSections.filter((section) => canAccessSection(section, role)).map((section) => ({
    ...section,
    description: role === 'staff' && 'staffDescription' in section ? section.staffDescription : section.description,
  }))
}
