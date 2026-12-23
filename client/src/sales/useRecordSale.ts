import { positiveInteger } from '../inventory/format'
import { ApiError, useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiMutation } from '../lib/useApiMutation'
import { clearPendingSale, savePendingSale } from './pendingSale'
import type { SaleSubmission } from './pendingSale'
import type { Sale } from './types'

export function useRecordSale(scope: string) {
  const request = useAuthenticatedApi()
  const { busy, error, run, clearError } = useApiMutation()

  function record(submission: SaleSubmission, { onRecorded, onRejected, onUnconfirmed }: {
    onRecorded: (sale: Sale) => void
    onRejected: (status: number) => void
    onUnconfirmed?: (submission: SaleSubmission) => void
  }) {
    void run(async (signal) => {
      savePendingSale(scope, submission)
      const { key, items } = submission
      try {
        const { sale } = await request<{ sale: Sale }>('/sales', {
          method: 'POST', body: { items }, idempotencyKey: key, signal,
        })
        if (!sale || !positiveInteger(String(sale.id)) || !sale.saleNumber || !Array.isArray(sale.items)
          || sale.items.length !== items.length || !items.every((item) => sale.items.some((saved) =>
            saved.productId === item.productId && saved.quantity === item.quantity))) {
          throw new Error('Unexpected sale response.')
        }
        if (!signal.aborted) clearPendingSale(scope)
        return sale
      } catch (error: unknown) {
        if (!signal.aborted) {
          if (error instanceof ApiError && [400, 409, 422].includes(error.status)) {
            clearPendingSale(scope)
            onRejected(error.status)
          } else {
            onUnconfirmed?.(submission)
          }
        }
        throw error
      }
    }, onRecorded)
  }

  return { busy, error, clearError, record }
}
