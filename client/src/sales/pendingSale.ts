import { positiveInteger } from '../inventory/format'
import type { SaleLine } from './types'

const storageKey = 'stockwise.pending-sale'
const pendingInMemory = new Map<string, SaleSubmission>()
export const maxSaleLines = 100

export type SaleSubmission = { key: string; items: SaleLine[] }

export function createSaleSubmission(items: SaleLine[]): SaleSubmission {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return { key, items }
}

function isSaleLine(value: unknown): value is SaleLine {
  return value !== null && typeof value === 'object'
    && 'productId' in value && typeof value.productId === 'number' && positiveInteger(String(value.productId)) !== null
    && 'quantity' in value && typeof value.quantity === 'number' && positiveInteger(String(value.quantity)) !== null
}

export function readPendingSale(scope: string): SaleSubmission | null {
  const pending = pendingInMemory.get(scope)
  if (pending) return pending
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(`${storageKey}.${scope}`) ?? 'null')
    if (!stored || typeof stored !== 'object' || !('key' in stored) || typeof stored.key !== 'string'
      || !/^[a-f0-9]{32}$/.test(stored.key) || !('items' in stored) || !Array.isArray(stored.items)
      || stored.items.length === 0 || stored.items.length > maxSaleLines || !stored.items.every(isSaleLine)
      || new Set(stored.items.map(({ productId }) => productId)).size !== stored.items.length) {
      return null
    }
    return { key: stored.key, items: stored.items.map(({ productId, quantity }) => ({ productId, quantity })) }
  } catch {
    return null
  }
}

export function savePendingSale(scope: string, submission: SaleSubmission) {
  pendingInMemory.set(scope, submission)
  try {
    window.sessionStorage.setItem(`${storageKey}.${scope}`, JSON.stringify(submission))
  } catch {
    // Keep the submission in memory when browser storage is disabled.
  }
}

export function clearPendingSale(scope: string) {
  pendingInMemory.delete(scope)
  try {
    window.sessionStorage.removeItem(`${storageKey}.${scope}`)
  } catch {
    // Browser storage may be disabled.
  }
}

export function hasLegacyPendingSale() {
  try {
    return window.sessionStorage.getItem(storageKey) === '1'
  } catch {
    return false
  }
}

export function clearLegacyPendingSale() {
  try {
    window.sessionStorage.removeItem(storageKey)
  } catch {
    // Browser storage may be disabled.
  }
}
