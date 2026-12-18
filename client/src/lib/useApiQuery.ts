import { useEffect, useState } from 'react'
import { apiErrorMessage } from './useAuthenticatedApi'

type QueryResult<T> =
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; message: string }

export function useApiQuery<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [revision, setRevision] = useState(0)
  const [settled, setSettled] = useState<{
    load: typeof load
    revision: number
    result: QueryResult<T>
  } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setSettled({ load, revision, result: { status: 'success', data } })
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setSettled({ load, revision, result: { status: 'error', message: apiErrorMessage(error) } })
        }
      })
    return () => controller.abort()
  }, [load, revision])

  const result: QueryResult<T> = settled?.load === load && settled.revision === revision
    ? settled.result
    : { status: 'loading' }

  return { result, reload: () => setRevision((current) => current + 1) }
}
