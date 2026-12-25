export const roleLabels = { admin: 'Admin', manager: 'Manager', staff: 'Staff' } as const
export type Role = keyof typeof roleLabels

export type CurrentUser = {
  id: number
  email: string
  role: Role
}

export type Session = {
  token: string
  expiresAt: number
}

export function isJwtToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)
}

export class AuthApiError extends Error {
  status: number

  constructor(status: number) {
    super('Authentication request failed.')
    this.status = status
  }
}

async function authRequest(path: string, options: RequestInit, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`/api/auth/${path}`, {
    ...options,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  })

  if (!response.ok) throw new AuthApiError(response.status)
  return response.json()
}

export async function requestLogin(email: string, password: string, signal: AbortSignal): Promise<Session> {
  const data = await authRequest('login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  }, signal)

  if (
    !data || typeof data !== 'object' ||
    !('token' in data) || !isJwtToken(data.token) ||
    !('tokenType' in data) || data.tokenType !== 'Bearer' ||
    !('expiresIn' in data) || typeof data.expiresIn !== 'number' ||
    !Number.isInteger(data.expiresIn) || data.expiresIn <= 0 || data.expiresIn > 3600
  ) {
    throw new Error('Unexpected login response.')
  }

  return { token: data.token, expiresAt: Date.now() + data.expiresIn * 1000 }
}

export async function getCurrentUser(token: string, signal: AbortSignal): Promise<CurrentUser> {
  const data = await authRequest('me', {
    headers: { Authorization: `Bearer ${token}` },
  }, signal)

  if (!data || typeof data !== 'object' || !('user' in data)) {
    throw new Error('Unexpected account response.')
  }

  const user = data.user
  if (
    !user || typeof user !== 'object' ||
    !('id' in user) || typeof user.id !== 'number' || !Number.isInteger(user.id) || user.id <= 0 ||
    !('email' in user) || typeof user.email !== 'string' || !user.email ||
    !('role' in user) || typeof user.role !== 'string' || !Object.hasOwn(roleLabels, user.role)
  ) {
    throw new Error('Unexpected account response.')
  }

  return { id: user.id, email: user.email, role: user.role as Role }
}
