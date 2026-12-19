const storageKey = 'stockwise.pending-sale'
let pendingInMemory = false

export function hasPendingSale() {
  if (pendingInMemory) return true
  try {
    return window.sessionStorage.getItem(storageKey) === '1'
  } catch {
    return false
  }
}

export function markPendingSale() {
  pendingInMemory = true
  try {
    window.sessionStorage.setItem(storageKey, '1')
  } catch {
    // Keep the in-memory marker when browser storage is disabled.
  }
}

export function clearPendingSale() {
  pendingInMemory = false
  try {
    window.sessionStorage.removeItem(storageKey)
  } catch {
    // Browser storage may be disabled.
  }
}
