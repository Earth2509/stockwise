import { isJwtToken } from './api'
import type { Session } from './api'

const storageKey = 'stockwise.session'

export function readSession(): Session | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey)
    if (!raw) return null

    const session: unknown = JSON.parse(raw)
    if (
      !session || typeof session !== 'object' ||
      !('token' in session) || !isJwtToken(session.token) ||
      !('expiresAt' in session) || typeof session.expiresAt !== 'number' ||
      !Number.isSafeInteger(session.expiresAt) ||
      session.expiresAt <= Date.now() || session.expiresAt > Date.now() + 3600000
    ) {
      return null
    }
    return { token: session.token, expiresAt: session.expiresAt }
  } catch {
    return null
  }
}

export function saveSession(session: Session | null) {
  try {
    if (session) {
      window.sessionStorage.setItem(storageKey, JSON.stringify(session))
    } else {
      window.sessionStorage.removeItem(storageKey)
    }
  } catch {
    // Authentication can still work in memory if browser storage is unavailable.
  }
}
