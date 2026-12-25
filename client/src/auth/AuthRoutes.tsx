import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth, useCurrentUser } from './context'
import { canAccessSection, workspaceSections } from '../layouts/sections'
import type { WorkspaceSection } from '../layouts/sections'

function SessionStatus() {
  const { state, retry, logout } = useAuth()
  const unavailable = state.status === 'unavailable'

  return (
    <main className="grid min-h-screen place-items-center px-4 py-8">
      <section className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          {unavailable ? 'Unable to verify your session' : 'Checking your session'}
        </h1>
        <p role="status" className="mt-2 text-sm leading-relaxed text-slate-600">
          {unavailable ? 'Check that the backend is running, then try again.' : 'Connecting to the authentication API…'}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {unavailable && (
            <button type="button" onClick={retry} className="rounded-lg bg-stockwise-700 px-4 py-2 text-sm font-semibold text-white hover:bg-stockwise-800">
              Retry
            </button>
          )}
          <button type="button" onClick={logout} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
            Sign out
          </button>
        </div>
      </section>
    </main>
  )
}

function returnPath(value: unknown) {
  if (!value || typeof value !== 'object' || !('from' in value) || typeof value.from !== 'string') return '/'
  const path = value.from
  // Only restore internal application routes and avoid redirecting back to login.
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return '/'

  try {
    const target = new URL(path, window.location.origin)
    if (target.origin !== window.location.origin || target.pathname.startsWith('//') || /^\/login(?:\/|$)/i.test(target.pathname)) {
      return '/'
    }
    return target.pathname + target.search + target.hash
  } catch {
    return '/'
  }
}

export function RequireAuth() {
  const { state } = useAuth()
  const { pathname, search, hash } = useLocation()

  if (state.status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: pathname + search + hash }} />
  }
  if (state.status !== 'authenticated') return <SessionStatus />
  return <Outlet />
}

export function RequireSection({ path }: { path: WorkspaceSection['path'] }) {
  const { role } = useCurrentUser()
  const section = workspaceSections.find((entry) => entry.path === path)
  if (!section || !canAccessSection(section, role)) return <Navigate to="/" replace />
  return <Outlet />
}

export function GuestOnly() {
  const { state } = useAuth()
  const location = useLocation()

  if (state.status === 'authenticated') return <Navigate to={returnPath(location.state)} replace />
  if (state.status !== 'anonymous') return <SessionStatus />
  return <Outlet />
}
