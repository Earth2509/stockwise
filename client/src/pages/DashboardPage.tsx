import { ArrowUpRight, ChartNoAxesCombined } from 'lucide-react'
import { Link } from 'react-router'
import { workspaceSections } from '../layouts/sections'

export function DashboardPage() {
  return (
    <>
      <div className="mb-7">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Dashboard</h1>
        <p className="mt-2 text-sm text-slate-600 sm:text-base">Track sales and stock across your warehouse.</p>
      </div>

      <section aria-labelledby="analytics-title" className="flex flex-col items-start gap-5 rounded-2xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center sm:p-7">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-stockwise-100 text-stockwise-700">
          <ChartNoAxesCombined size={28} aria-hidden="true" />
        </span>
        <div>
          <h2 id="analytics-title" className="text-xl font-semibold tracking-tight text-slate-900">Sales and inventory overview</h2>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-slate-600">
            Dashboard metrics are awaiting API integration.
          </p>
        </div>
      </section>

      <section aria-labelledby="workspace-title" className="mt-9">
        <h2 id="workspace-title" className="text-lg font-semibold tracking-tight text-slate-900">Workspace</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {workspaceSections.map(({ path, label, description, icon: Icon }) => (
            <Link
              key={path}
              to={path}
              className="group flex min-h-44 flex-col rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-stockwise-700 hover:bg-emerald-50/40"
            >
              <div className="mb-4 flex items-center justify-between">
                <span className="flex size-10 items-center justify-center rounded-lg bg-stockwise-100 text-stockwise-700">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <ArrowUpRight size={16} className="text-slate-400 group-hover:text-stockwise-700" aria-hidden="true" />
              </div>
              <h3 className="font-semibold text-slate-900">{label}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{description}</p>
            </Link>
          ))}
        </div>
      </section>
    </>
  )
}
