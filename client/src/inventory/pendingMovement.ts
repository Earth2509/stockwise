const storagePrefix = 'stockwise.pending-movement.'
const pendingInMemory = new Set<number>()

export function hasPendingMovement(productId: number) {
  if (pendingInMemory.has(productId)) return true
  try {
    return window.sessionStorage.getItem(`${storagePrefix}${productId}`) === '1'
  } catch {
    return false
  }
}

export function markPendingMovement(productId: number) {
  pendingInMemory.add(productId)
  try {
    window.sessionStorage.setItem(`${storagePrefix}${productId}`, '1')
  } catch {
    // The in-memory marker still protects navigation within the current application.
  }
}

export function clearPendingMovement(productId: number) {
  pendingInMemory.delete(productId)
  try {
    window.sessionStorage.removeItem(`${storagePrefix}${productId}`)
  } catch {
    // Browser storage may be disabled.
  }
}
