import { fieldClass, labelClass } from '../catalog/CatalogControls'

export function PasswordFields() {
  return (
    <>
      <label className={labelClass}>
        New password
        <input className={fieldClass} name="newPassword" type="password" autoComplete="new-password" required aria-describedby="password-guidance" />
        <span id="password-guidance" className="mt-1.5 block text-xs font-normal text-slate-500">
          Use at least 15 characters and at most 72 UTF-8 bytes.
        </span>
      </label>
      <label className={labelClass}>
        Confirm new password
        <input className={fieldClass} name="confirmation" type="password" autoComplete="new-password" required />
      </label>
    </>
  )
}
