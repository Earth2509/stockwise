import { Pencil, RefreshCw, UserPlus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { roleLabels } from '../auth/api'
import type { CurrentUser, Role } from '../auth/api'
import { useAuth, useCurrentUser } from '../auth/context'
import { PasswordFields } from '../auth/PasswordFields'
import { validateNewPassword } from '../auth/password'
import {
  CatalogHeading, ConfirmAction, ErrorNotice, ListError, ListLoading,
  fieldClass, labelClass, primaryButton, secondaryButton,
} from '../catalog/CatalogControls'
import { InventoryPagination, inventoryPageSize } from '../inventory/InventoryPagination'
import { useAuthenticatedApi } from '../lib/useAuthenticatedApi'
import { useApiMutation } from '../lib/useApiMutation'
import { useApiQuery } from '../lib/useApiQuery'

type User = CurrentUser & { name: string | null; isActive: boolean; createdAt: string }
type FormAction = { type: 'create' } | { type: 'edit' | 'role'; user: User }
type Action = FormAction | { type: 'status'; user: User }
type Save = (path: string, body: object, message: string) => void

function RoleField({ role }: { role: Role }) {
  return (
    <label className={labelClass}>
      Role
      <select name="role" defaultValue={role} className={fieldClass}>
        {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
  )
}

function UserForm({ action, busy, error, onCancel, onSave }: {
  action: FormAction
  busy: boolean
  error: string
  onCancel: () => void
  onSave: Save
}) {
  const [validation, setValidation] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const user = action.type === 'create' ? null : action.user
  const title = !user ? 'Add user' : action.type === 'role' ? 'Change role' : 'Edit profile'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setValidation('')
    if (action.type === 'role') {
      onSave(`/users/${action.user.id}/role`, { role: fields.get('role') }, 'Role updated.')
      return
    }
    const name = String(fields.get('name')).trim() || null
    const email = String(fields.get('email')).trim().toLowerCase()
    if (!email || new TextEncoder().encode(email).length > 254 || (name && [...name].length > 120)) {
      setValidation('Enter a valid email and a name of up to 120 characters.')
      return
    }
    if (user) {
      onSave(`/users/${user.id}`, { name, email }, 'Profile updated.')
      return
    }
    const password = String(fields.get('newPassword'))
    const message = validateNewPassword(password, String(fields.get('confirmation')))
    if (message) {
      setValidation(message)
      return
    }
    onSave('/users', { name, email, role: fields.get('role'), password }, 'User created.')
  }

  return (
    <form onSubmit={submit} method="post" className="mb-5 space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold text-slate-900">{title}</h2>
        {user && <p className="mt-1 text-sm wrap-anywhere text-slate-600">{user.email}</p>}
      </div>
      {(validation || error) && <ErrorNotice message={validation || error} />}
      <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
        {action.type !== 'role' && (
          <>
            <label className={labelClass}>
              Display name
              <input name="name" className={fieldClass} defaultValue={user?.name ?? ''} autoComplete="off" placeholder="Optional" />
            </label>
            <label className={labelClass}>
              Email address
              <input name="email" className={fieldClass} defaultValue={user?.email} type="email" autoComplete="off" required />
            </label>
          </>
        )}
        {action.type !== 'edit' && <RoleField role={user?.role ?? 'staff'} />}
        {!user && <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2"><PasswordFields /></div>}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={primaryButton}>
          {busy ? 'Saving…' : user ? 'Save changes' : 'Create user'}
        </button>
        <button type="button" disabled={busy} className={secondaryButton} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

export function UserManagementPage() {
  const current = useCurrentUser()
  const { retry } = useAuth()
  const request = useAuthenticatedApi()
  const mutation = useApiMutation()
  const [offset, setOffset] = useState(0)
  const [action, setAction] = useState<Action | null>(null)
  const [notice, setNotice] = useState('')
  const load = useCallback(async (signal: AbortSignal) => (
    await request<{ users: User[] }>(`/users?limit=${inventoryPageSize + 1}&offset=${offset}`, { signal })
  ).users, [request, offset])
  const query = useApiQuery(load)
  const users = query.result.status === 'success' ? query.result.data : []
  const visible = users.slice(0, inventoryPageSize)
  const locked = action !== null || mutation.busy

  function select(next: Action | null) {
    mutation.clearError()
    setNotice('')
    setAction(next)
  }

  function save(path: string, body: object, message: string) {
    const creating = action?.type === 'create'
    void mutation.run(
      (signal) => request<{ user: User }>(path, { method: creating ? 'POST' : 'PATCH', body, signal }),
      ({ user }) => {
        if (user.id === current.id) {
          retry()
          return
        }
        setAction(null)
        setNotice(creating ? `User created for ${user.email}.` : message)
        query.reload()
      },
    )
  }

  function openProfile(user: User) {
    select(null)
    void mutation.run(
      (signal) => request<{ user: User }>(`/users/${user.id}`, { signal }),
      (result) => setAction({ type: 'edit', user: result.user }),
    )
  }

  return (
    <>
      <CatalogHeading title="User management" description="Manage account details, roles and access.">
        <button type="button" className={primaryButton} disabled={locked} onClick={() => select({ type: 'create' })}>
          <UserPlus size={18} aria-hidden="true" /> Add user
        </button>
      </CatalogHeading>
      {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {!action && mutation.error && <div className="mb-4"><ErrorNotice message={mutation.error} /></div>}
      {action && action.type !== 'status' && (
        <UserForm action={action} busy={mutation.busy} error={mutation.error} onCancel={() => select(null)} onSave={save} />
      )}
      {action?.type === 'status' && (
        <ConfirmAction
          title={`${action.user.isActive ? 'Disable' : 'Enable'} ${action.user.email}?`}
          message={action.user.isActive ? 'This account will lose access immediately. Its transaction history will be kept.' : 'This account will regain access with its current role.'}
          confirmLabel={action.user.isActive ? 'Disable account' : 'Enable account'}
          busy={mutation.busy} error={mutation.error} onCancel={() => select(null)}
          onConfirm={() => save(`/users/${action.user.id}/status`, { isActive: !action.user.isActive }, action.user.isActive ? 'Account disabled.' : 'Account enabled.')}
        />
      )}
      <section aria-label="User accounts" className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-4 sm:p-5">
          <h2 className="text-lg font-semibold text-slate-900">Accounts</h2>
          <button type="button" disabled={locked} onClick={query.reload} className={secondaryButton}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
        </div>
        {query.result.status === 'loading' && <ListLoading label="user accounts" />}
        {query.result.status === 'error' && <ListError message={query.result.message} onRetry={query.reload} />}
        {query.result.status === 'success' && (
          <>
            <ul className="divide-y divide-slate-100">
              {visible.map((user) => (
                <li key={user.id} className="grid gap-3 p-4 sm:p-5 xl:grid-cols-[minmax(0,1fr)_9rem_8rem_auto] xl:items-center">
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-semibold text-slate-900">{user.name || user.email}{current.id === user.id && ' (You)'}</p>
                    {user.name && <p className="mt-1 text-sm text-slate-600">{user.email}</p>}
                  </div>
                  <p className="text-sm font-medium text-slate-700">{roleLabels[user.role]}</p>
                  <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-semibold ${user.isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                    {user.isActive ? 'Active' : 'Inactive'}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={locked} className={secondaryButton} onClick={() => openProfile(user)} aria-label={`Edit profile for ${user.email}`}>
                      <Pencil size={15} aria-hidden="true" /> Edit
                    </button>
                    <button type="button" disabled={locked} className={secondaryButton} onClick={() => select({ type: 'role', user })} aria-label={`Change role for ${user.email}`}>Change role</button>
                    <button type="button" disabled={locked} className={secondaryButton} onClick={() => select({ type: 'status', user })} aria-label={`${user.isActive ? 'Disable' : 'Enable'} ${user.email}`}>
                      {user.isActive ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <InventoryPagination offset={offset} count={visible.length} hasNext={users.length > inventoryPageSize} disabled={locked} onChange={setOffset} />
          </>
        )}
      </section>
    </>
  )
}
