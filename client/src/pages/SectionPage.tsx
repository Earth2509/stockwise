import type { WorkspaceSection } from '../layouts/sections'

export function SectionPage({ section }: { section: WorkspaceSection }) {
  const Icon = section.icon

  return (
    <>
      <div className="mb-7">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">{section.label}</h1>
        <p className="mt-2 text-sm text-slate-600 sm:text-base">{section.description}</p>
      </div>
      <section className="flex min-h-60 flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-stockwise-100 text-stockwise-700">
          <Icon size={28} aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-lg font-semibold text-slate-900">Awaiting API integration</h2>
        <p className="mt-1 text-sm text-slate-600">The {section.label.toLowerCase()} view is ready for the next development step.</p>
      </section>
    </>
  )
}
