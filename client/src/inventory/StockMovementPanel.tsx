import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router'
import { ErrorNotice, ListError, ListLoading, fieldClass, labelClass, primaryButton, secondaryButton } from '../catalog/CatalogControls'
import { ApiError, useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiMutation } from '../lib/useApiMutation'
import { useApiQuery } from '../lib/useApiQuery'
import { formatQuantity, positiveInteger, stockLimit } from './format'
import { StockBadge } from './StockBadge'
import { clearPendingMovement, hasPendingMovement, markPendingMovement } from './pendingMovement'
import type { InventoryItem, MovementDirection, StockMovement } from './types'

export function StockMovementPanel({ item, direction, onCancel, onRecorded, onInventoryChanged }: {
  item: InventoryItem
  direction: MovementDirection
  onCancel: () => void
  onRecorded: (movement: StockMovement) => void
  onInventoryChanged: () => void
}) {
  const request = useAuthenticatedApi()
  const mutation = useApiMutation()
  const [quantityInput, setQuantityInput] = useState('')
  const [noteInput, setNoteInput] = useState('')
  const [validationError, setValidationError] = useState('')
  const [unconfirmed, setUnconfirmed] = useState(() => hasPendingMovement(item.productId))
  const isStockIn = direction === 'IN'
  const label = isStockIn ? 'Stock in' : 'Stock out'
  const detailPath = `/inventory/${item.productId}`
  const historyPath = `${detailPath}/movements`

  const loadInventory = useCallback(
    async (signal: AbortSignal) => (await request<{ inventory: InventoryItem }>(detailPath, { signal })).inventory,
    [request, detailPath],
  )
  const detail = useApiQuery(loadInventory)
  const current = detail.result.status === 'success' ? detail.result.data : null
  const quantity = positiveInteger(quantityInput.trim())
  const estimatedBalance = current && quantity ? current.quantityOnHand + (isStockIn ? quantity : -quantity) : null
  const outsideRange = estimatedBalance !== null && (estimatedBalance < 0 || estimatedBalance > stockLimit)

  function refreshBalance() {
    detail.reload()
    onInventoryChanged()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (unconfirmed || !current || mutation.busy) return
    const note = noteInput.trim()
    if (quantity === null) {
      setValidationError('Enter a positive whole-number quantity up to 2,147,483,647.')
      return
    }
    if ([...note].length > 500 || note.includes('\0')) {
      setValidationError('Enter a note of up to 500 characters.')
      return
    }

    setValidationError('')
    void mutation.run(async (signal) => {
      markPendingMovement(item.productId)
      try {
        const { movement } = await request<{ movement: StockMovement }>(`${detailPath}/${isStockIn ? 'stock-in' : 'stock-out'}`, {
          method: 'POST',
          body: { quantity, note: note || null },
          signal,
        })
        if (!movement || movement.productId !== item.productId || movement.movementType !== direction ||
          movement.quantity !== quantity || !Number.isInteger(movement.balanceBefore) ||
          !Number.isInteger(movement.balanceAfter) || movement.balanceBefore < 0 ||
          movement.balanceBefore > stockLimit || movement.balanceAfter < 0 || movement.balanceAfter > stockLimit ||
          movement.balanceAfter !== movement.balanceBefore + (isStockIn ? quantity : -quantity)) {
          throw new Error('Unexpected stock movement response.')
        }
        if (!signal.aborted) clearPendingMovement(item.productId)
        return movement
      } catch (error: unknown) {
        // These Inventory API responses confirm that the request was rejected.
        if (error instanceof ApiError && [400, 401, 403, 404, 409].includes(error.status)) {
          clearPendingMovement(item.productId)
          if (!signal.aborted && (error.status === 409 || error.status === 404)) refreshBalance()
          throw error
        }
        if (signal.aborted) throw error

        // A failed connection may conceal a committed movement. Never retry a write automatically.
        setUnconfirmed(true)
        refreshBalance()
        throw new ApiError(503, 'The movement outcome could not be confirmed. Check movement history before recording it again.')
      }
    }, onRecorded)
  }

  return (
    <section aria-labelledby="movement-form-title" className="mb-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="movement-form-title" className="text-xl font-semibold text-slate-900">{label}</h2>
          <p className="mt-1 text-sm wrap-anywhere text-slate-600">{item.name} · {item.sku}</p>
        </div>
        {mutation.busy ? (
          <button type="button" disabled className={secondaryButton}>Movement history</button>
        ) : (
          <Link to={historyPath} className={secondaryButton}>Movement history</Link>
        )}
      </div>

      <div className="mt-4 space-y-3">
        {detail.result.status === 'loading' && <ListLoading label="current balance" />}
        {detail.result.status === 'error' && <ListError message={detail.result.message} onRetry={detail.reload} />}
        {current && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3">
            <div>
              <p className="text-xs font-medium text-slate-500">Current balance</p>
              <p className="text-xl font-semibold text-slate-900 tabular-nums">{formatQuantity(current.quantityOnHand)} units</p>
            </div>
            <StockBadge item={current} />
          </div>
        )}
      </div>

      <form method="post" onSubmit={submit} className="mt-4 space-y-4">
        {(validationError || mutation.error) && <ErrorNotice message={validationError || mutation.error} />}
        {unconfirmed && !mutation.error && (
          <ErrorNotice message="A previous stock movement could not be confirmed. Review its history before recording another movement." />
        )}
        <fieldset disabled={mutation.busy || unconfirmed} className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            Quantity
            <input autoFocus required inputMode="numeric" value={quantityInput} onChange={(event) => { setQuantityInput(event.target.value); setValidationError('') }} className={fieldClass} />
          </label>
          <label className={labelClass}>
            Note (optional)
            <textarea rows={2} value={noteInput} onChange={(event) => { setNoteInput(event.target.value); setValidationError('') }} className={fieldClass} />
          </label>
        </fieldset>
        {estimatedBalance !== null && (
          <p className="text-sm text-slate-600">
            {outsideRange
              ? 'The amount exceeds the displayed stock range. The API will verify the latest balance.'
              : `Estimated balance after movement: ${formatQuantity(estimatedBalance)} units`}
          </p>
        )}
        {unconfirmed && (
          <p className="text-sm font-medium text-slate-700">
            Review <Link to={historyPath} className="text-stockwise-700 underline">movement history</Link> to confirm the outcome before creating another movement.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={mutation.busy} onClick={onCancel} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={mutation.busy || !current || unconfirmed} className={primaryButton}>
            {mutation.busy ? 'Recording…' : `Record ${label.toLowerCase()}`}
          </button>
        </div>
      </form>
    </section>
  )
}
