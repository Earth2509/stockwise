import { useState } from 'react'
import type { FormEvent } from 'react'
import { useCurrentUser } from '../auth/context'
import { PasswordFields } from '../auth/PasswordFields'
import { validateNewPassword } from '../auth/password'
import { CatalogHeading, ErrorNotice, fieldClass, labelClass, primaryButton } from '../catalog/CatalogControls'
import { useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiMutation } from '../lib/useApiMutation'

export function ChangePasswordPage() {
  const user = useCurrentUser()
  const request = useAuthenticatedApi()
  const mutation = useApiMutation()
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const currentPassword = String(fields.get('currentPassword'))
    const newPassword = String(fields.get('newPassword'))
    const validation = validateNewPassword(newPassword, String(fields.get('confirmation')))
    setSaved(false)
    mutation.clearError()
    if (validation || currentPassword === newPassword) {
      setError(validation || 'Choose a different password.')
      return
    }
    setError('')
    void mutation.run(
      (signal) => request<void>('/auth/password', { method: 'PATCH', body: { currentPassword, newPassword }, signal }),
      () => {
        form.reset()
        setSaved(true)
      },
    )
  }

  return (
    <>
      <CatalogHeading title="Change password" description={user.email}>{null}</CatalogHeading>
      <form method="post" onSubmit={submit} className="max-w-lg space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        {(error || mutation.error) && <ErrorNotice message={error || mutation.error} />}
        {saved && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Password changed successfully.</p>}
        <fieldset disabled={mutation.busy} className="space-y-5">
          <label className={labelClass}>
            Current password
            <input className={fieldClass} name="currentPassword" type="password" autoComplete="current-password" required />
          </label>
          <PasswordFields />
          <button type="submit" className={primaryButton}>{mutation.busy ? 'Saving…' : 'Change password'}</button>
        </fieldset>
      </form>
    </>
  )
}
