import { KeyRound, LayoutDashboard, LogOut, PackageCheck } from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router'
import { roleLabels } from '../auth/api'
import { useAuth, useCurrentUser } from '../auth/context'
import { BackendStatus } from '../components/BackendStatus'
import { sectionsFor } from './sections'

export function AppLayout() {
  const { logout } = useAuth()
  const user = useCurrentUser()
  const navigation = [
    { path: '/', label: 'Dashboard', icon: LayoutDashboard },
    ...sectionsFor(user.role),
    { path: '/change-password', label: 'Change password', icon: KeyRound },
  ]

  return (
    <div className="min-h-screen bg-workspace lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <a
        href="#main-content"
        className="sr-only rounded-lg bg-white px-4 py-2 text-stockwise-950 focus:not-sr-only focus:absolute focus:z-10"
      >
        Skip to main content
      </a>

      <aside className="bg-stockwise-950 px-4 py-5 text-white sm:px-6 lg:sticky lg:top-0 lg:flex lg:h-screen lg:overflow-y-auto lg:flex-col lg:px-4 lg:py-7">
        <Link to="/" className="flex w-fit items-center gap-3 rounded-lg px-1 focus-visible:outline-emerald-300">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-300 text-stockwise-950">
            <PackageCheck size={23} aria-hidden="true" />
          </span>
          <div>
            <p className="text-lg leading-tight font-bold tracking-tight">StockWise</p>
            <p className="mt-0.5 text-xs text-emerald-100/70">Inventory management</p>
          </div>
        </Link>

        <nav aria-label="Main navigation" className="mt-5 flex flex-wrap gap-1.5 lg:mt-10 lg:flex-col">
          {navigation.map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              className={({ isActive }) =>
                `flex min-w-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-emerald-300 ${
                  isActive
                    ? 'bg-emerald-300/15 text-emerald-200'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <Icon size={18} className="shrink-0" aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="min-w-0">
        <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6 lg:px-10">
          <BackendStatus />
          <div className="flex min-w-0 max-w-full items-center gap-3 sm:gap-5">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">{roleLabels[user.role]}</p>
              <p className="truncate text-sm font-semibold text-slate-800" title={user.email}>{user.email}</p>
            </div>
            <button type="button" onClick={logout} className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
              <LogOut size={16} aria-hidden="true" />
              Sign out
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-10 lg:py-10">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
