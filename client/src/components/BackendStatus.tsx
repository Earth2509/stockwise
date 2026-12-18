import { useEffect, useState } from 'react'
import { checkApiHealth } from '../lib/api'

type ConnectionStatus = 'checking' | 'connected' | 'unavailable'

const statusDetails = {
  checking: { label: 'Checking API', dot: 'bg-amber-400' },
  connected: { label: 'API connected', dot: 'bg-emerald-500' },
  unavailable: { label: 'API unavailable', dot: 'bg-red-500' },
} satisfies Record<ConnectionStatus, { label: string; dot: string }>

export function BackendStatus() {
  const [status, setStatus] = useState<ConnectionStatus>('checking')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const timeout = window.setTimeout(() => controller.abort(), 5000)

    void checkApiHealth(controller.signal)
      .then(() => {
        if (active) setStatus('connected')
      })
      .catch(() => {
        if (active) setStatus('unavailable')
      })
      .finally(() => window.clearTimeout(timeout))

    return () => {
      active = false
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [attempt])

  const { label, dot } = statusDetails[status]

  return (
    <div className="flex items-center gap-3">
      <span role="status" className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
        {label}
      </span>
      {status === 'unavailable' && (
        <button
          type="button"
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
          onClick={() => {
            setStatus('checking')
            setAttempt((current) => current + 1)
          }}
        >
          Retry
        </button>
      )}
    </div>
  )
}
