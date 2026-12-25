import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { AuthApiError, getCurrentUser, requestLogin } from './api'
import { AuthContext } from './context'
import type { AuthState } from './context'
import { readSession, saveSession } from './session'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => {
    const session = readSession()
    return session ? { status: 'checking', session } : { status: 'anonymous' }
  })

  const logout = useCallback(() => {
    saveSession(null)
    setState({ status: 'anonymous' })
  }, [])

  const session = state.status === 'anonymous' ? null : state.session

  useEffect(() => {
    if (!session) {
      saveSession(null)
      return
    }

    const timeout = window.setTimeout(logout, Math.max(0, session.expiresAt - Date.now()))
    function checkExpiration() {
      if (session && session.expiresAt <= Date.now()) logout()
    }
    window.addEventListener('focus', checkExpiration)

    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener('focus', checkExpiration)
    }
  }, [session, logout])

  useEffect(() => {
    if (state.status !== 'checking') return

    const { session } = state
    const controller = new AbortController()

    void getCurrentUser(session.token, controller.signal)
      .then((user) => {
        if (controller.signal.aborted) return
        setState((current) => {
          if (current !== state) return current
          if (session.expiresAt <= Date.now()) return { status: 'anonymous' }
          return { status: 'authenticated', session, user }
        })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState((current) => {
          if (current !== state) return current
          if (error instanceof AuthApiError && error.status === 401) return { status: 'anonymous' }
          return { status: 'unavailable', session }
        })
      })

    return () => controller.abort()
  }, [state])

  async function login(email: string, password: string, signal: AbortSignal) {
    const session = await requestLogin(email, password, signal)
    const user = await getCurrentUser(session.token, signal)
    signal.throwIfAborted()
    if (session.expiresAt <= Date.now()) throw new Error('Session expired during sign-in.')
    saveSession(session)
    setState({ status: 'authenticated', session, user })
  }

  const retry = useCallback(() => {
    setState((current) => current.status === 'unavailable' || current.status === 'authenticated'
      ? { status: 'checking', session: current.session }
      : current)
  }, [])

  return (
    <AuthContext.Provider value={{ state, login, logout, retry }}>
      {children}
    </AuthContext.Provider>
  )
}
