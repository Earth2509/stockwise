import { useCallback } from 'react'
import { useAuth } from '../auth/context'

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function apiErrorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Unable to reach the API. Check your connection and try again.'
}

type ApiOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  signal: AbortSignal
  timeoutMs?: number
  idempotencyKey?: string
}

export function useAuthenticatedApi() {
  const { state, logout, retry } = useAuth()
  const token = state.status === 'authenticated' ? state.session.token : null

  return useCallback(async function request<T>(path: string, options: ApiOptions): Promise<T> {
    if (!token) throw new ApiError(401, 'Sign in to continue.')

    const response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.idempotencyKey && { 'Idempotency-Key': options.idempotencyKey }),
        ...(options.body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs ?? 15000)]),
    })

    if (response.status === 401 && !options.signal.aborted) logout()

    // A role may have changed since the last profile check.
    if (response.status === 403 && path !== '/auth/password' && !options.signal.aborted) retry()

    if (!response.ok) {
      const data: unknown = await response.json().catch(() => null)
      const message = response.status < 500 && data && typeof data === 'object' &&
        'error' in data && typeof data.error === 'string'
        ? data.error
        : 'The request could not be completed. Please try again.'
      throw new ApiError(response.status, message)
    }

    if (response.status === 204) return undefined as T
    return response.json() as Promise<T>
  }, [token, logout, retry])
}
