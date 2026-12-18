import { useEffect, useRef, useState } from 'react'
import { apiErrorMessage } from './useAuthenticatedApi'

export function useApiMutation() {
  const pending = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => () => pending.current?.abort(), [])

  async function run<T>(operation: (signal: AbortSignal) => Promise<T>, onSuccess: (result: T) => void) {
    if (pending.current) return

    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')

    try {
      const result = await operation(controller.signal)
      if (!controller.signal.aborted) onSuccess(result)
    } catch (error: unknown) {
      if (!controller.signal.aborted) setError(apiErrorMessage(error))
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return { busy, error, run, clearError: () => setError('') }
}
