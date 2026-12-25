import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, PackageCheck } from 'lucide-react'
import { AuthApiError } from '../auth/api'
import { useAuth } from '../auth/context'
import { BackendStatus } from '../components/BackendStatus'

function loginErrorMessage(error: unknown) {
  if (error instanceof AuthApiError) {
    if (error.status === 400) return 'Enter a valid email and password.'
    if (error.status === 401) return 'Invalid email or password. Please try again.'
    if (error.status === 429) return 'Too many login attempts. Please try again later.'
  }
  return 'Unable to sign in. Check the backend connection and try again.'
}

export function LoginPage() {
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const pending = useRef<AbortController | null>(null)

  useEffect(() => () => pending.current?.abort(), [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return

    setError('')
    const encoder = new TextEncoder()
    if (!email.trim() || encoder.encode(email.trim()).length > 254) {
      setError('Enter a valid email address.')
      return
    }
    if (!password || encoder.encode(password).length > 72) {
      setError('Enter a password of at most 72 UTF-8 bytes.')
      return
    }

    const controller = new AbortController()
    pending.current = controller
    setSubmitting(true)
    try {
      await login(email.trim(), password, controller.signal)
    } catch (error: unknown) {
      if (!controller.signal.aborted) setError(loginErrorMessage(error))
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setSubmitting(false)
    }
  }

  const inputClass = 'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-3 text-base text-slate-900 placeholder:text-slate-400 disabled:bg-slate-50'

  return (
    <main className="min-h-screen bg-workspace lg:grid lg:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)]">
      <div className="flex flex-col bg-stockwise-950 px-6 py-7 text-white sm:px-10 lg:min-h-screen lg:px-12 lg:py-12">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-300 text-stockwise-950">
            <PackageCheck size={25} aria-hidden="true" />
          </span>
          <div>
            <p className="text-xl font-bold tracking-tight">StockWise</p>
            <p className="text-sm text-emerald-100/75">Inventory management</p>
          </div>
        </div>
        <div className="my-auto hidden max-w-md lg:block">
          <h2 className="text-4xl leading-tight font-bold tracking-tight">Warehouse operations</h2>
          <p className="mt-4 text-base leading-relaxed text-emerald-100/75">
            Access products, stock movements, sales, and inventory insights in one workspace.
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col px-5 py-6 sm:px-10 lg:px-14 lg:py-10">
        <div className="flex justify-end"><BackendStatus /></div>

        <section className="mx-auto my-auto w-full max-w-md py-10 lg:py-14" aria-labelledby="login-title">
          <div className="mb-7">
            <h1 id="login-title" className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Sign in</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">Use your StockWise account to access your workspace.</p>
          </div>
          <form method="post" onSubmit={handleSubmit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7" aria-busy={submitting}>
            {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
            <div>
              <label htmlFor="email" className="mb-2 block text-sm font-semibold text-slate-800">Email address</label>
              <input id="email" name="email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} disabled={submitting} placeholder="you@example.com" className={inputClass} />
            </div>
            <div>
              <label htmlFor="password" className="mb-2 block text-sm font-semibold text-slate-800">Password</label>
              <input id="password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} disabled={submitting} className={inputClass} />
            </div>
            <button type="submit" disabled={submitting} className="flex w-full items-center justify-center gap-2 rounded-lg bg-stockwise-700 px-4 py-3 text-sm font-semibold text-white hover:bg-stockwise-800 disabled:cursor-wait disabled:opacity-70">
              {submitting ? 'Signing in…' : 'Sign in'}
              {!submitting && <ArrowRight size={18} aria-hidden="true" />}
            </button>
          </form>
        </section>
      </div>
    </main>
  )
}
