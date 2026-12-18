import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-12">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">Page not found</h1>
      <p className="mt-2 text-slate-600">The requested page is unavailable.</p>
      <Link to="/" className="mt-6 inline-flex rounded-lg bg-stockwise-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-stockwise-800">
        Return to dashboard
      </Link>
    </section>
  )
}
