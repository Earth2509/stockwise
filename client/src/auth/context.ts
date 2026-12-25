import { createContext, useContext } from 'react'
import type { CurrentUser, Session } from './api'

export type AuthState =
  | { status: 'anonymous' }
  | { status: 'checking'; session: Session }
  | { status: 'unavailable'; session: Session }
  | { status: 'authenticated'; session: Session; user: CurrentUser }

type AuthContextValue = {
  state: AuthState
  login: (email: string, password: string, signal: AbortSignal) => Promise<void>
  logout: () => void
  retry: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider.')
  return context
}

export function useCurrentUser() {
  const { state } = useAuth()
  if (state.status !== 'authenticated') throw new Error('An authenticated user is required.')
  return state.user
}
