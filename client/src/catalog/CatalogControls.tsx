import { AlertCircle, LoaderCircle, RefreshCw } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

export const primaryButton = 'inline-flex items-center justify-center gap-2 rounded-lg bg-stockwise-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-stockwise-800 disabled:cursor-not-allowed disabled:opacity-50'
export const secondaryButton = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50'
export const dangerButton = 'inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50'
export const fieldClass = 'mt-1.5 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 disabled:bg-slate-100'
export const labelClass = 'block text-sm font-semibold text-slate-700'

export function CatalogHeading({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">{title}</h1>
        <p className="mt-2 text-sm text-slate-600 sm:text-base">{description}</p>
      </div>
      {children}
    </div>
  )
}

export function ErrorNotice({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      <AlertCircle size={18} className="shrink-0" aria-hidden="true" />
      {message}
    </p>
  )
}

export function ListLoading({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-12 text-sm text-slate-600">
      <LoaderCircle size={18} className="motion-safe:animate-spin" aria-hidden="true" />
      Loading {label}…
    </p>
  )
}

export function ListError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-6">
      <ErrorNotice message={message} />
      <button type="button" onClick={onRetry} className={secondaryButton}>
        <RefreshCw size={16} aria-hidden="true" /> Retry
      </button>
    </div>
  )
}

export function ConfirmAction({ title, message, confirmLabel, busy, error, onCancel, onConfirm }: {
  title: string
  message: string
  confirmLabel: string
  busy: boolean
  error: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])

  return (
    <section aria-labelledby="confirm-title" className="mb-5 space-y-3 rounded-xl border border-red-200 bg-white p-5 sm:p-6">
      <h2 id="confirm-title" ref={heading} tabIndex={-1} className="text-lg font-semibold text-slate-900">{title}</h2>
      <p className="text-sm leading-relaxed text-slate-600">{message}</p>
      {error && <ErrorNotice message={error} />}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={onCancel} className={secondaryButton}>Cancel</button>
        <button type="button" disabled={busy} onClick={onConfirm} className={dangerButton}>
          {busy ? 'Processing…' : confirmLabel}
        </button>
      </div>
    </section>
  )
}
