import React, { useState } from 'react'
import { apiFetch } from '../../utils/api'
import { FianzaUser } from '../../types/fianza'

interface AuthPanelProps {
  user: FianzaUser | null
  sessionError?: boolean
  onRetry?: () => void
  onAuthenticated: (user: FianzaUser) => void
  onLogout: () => void
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info') => void
}

export const AuthPanel: React.FC<AuthPanelProps> = ({
  user,
  sessionError = false,
  onRetry,
  onAuthenticated,
  onLogout,
  onNotify,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<'tenant' | 'landlord'>('tenant')
  const [busy, setBusy] = useState(false)

  if (user) {
    return (
      <div className="card bg-base-100 shadow-sm border border-base-300 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="font-semibold">{user.name}</span>{' '}
          <span className="badge badge-primary badge-sm uppercase">{user.role}</span>
          <div className="text-xs opacity-70">{user.email}</div>
        </div>
        <button
          type="button"
          className="btn btn-sm btn-outline"
          onClick={async () => {
            await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {})
            onLogout()
          }}
        >
          Sign out
        </button>
      </div>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register'
      const body =
        mode === 'login' ? { email, password } : { name, email, password, role }
      const data = await apiFetch<{ user: FianzaUser }>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      onAuthenticated(data.user)
      onNotify(mode === 'login' ? 'Signed in' : 'Account created', 'success')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Authentication failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card bg-base-100 shadow-md border border-base-300 max-w-md mx-auto p-6">
      {sessionError && (
        <div role="alert" className="alert alert-error text-xs py-2 mb-4 flex justify-between items-center">
          <span>Unable to reach backend server.</span>
          {onRetry && (
            <button type="button" className="btn btn-xs btn-outline" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      )}
      <div className="tabs tabs-boxed mb-4" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          className={`tab flex-1 ${mode === 'login' ? 'tab-active' : ''}`}
          onClick={() => setMode('login')}
        >
          Sign In
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          className={`tab flex-1 ${mode === 'register' ? 'tab-active' : ''}`}
          onClick={() => setMode('register')}
        >
          Register
        </button>
      </div>

      <form onSubmit={submit} className="space-y-3">
        {mode === 'register' && (
          <>
            <label className="form-control w-full">
              <span className="label-text text-sm">Full Name</span>
              <input
                type="text"
                required
                className="input input-bordered input-sm w-full"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="form-control w-full">
              <span className="label-text text-sm">Account Role</span>
              <select
                className="select select-bordered select-sm w-full"
                value={role}
                onChange={(e) => setRole(e.target.value as 'tenant' | 'landlord')}
              >
                <option value="tenant">Tenant</option>
                <option value="landlord">Landlord</option>
              </select>
            </label>
          </>
        )}

        <label className="form-control w-full">
          <span className="label-text text-sm">Email</span>
          <input
            type="email"
            required
            className="input input-bordered input-sm w-full"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        <label className="form-control w-full">
          <span className="label-text text-sm">Password</span>
          <input
            type="password"
            required
            minLength={8}
            maxLength={72}
            className="input input-bordered input-sm w-full"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <span className="label-text-alt opacity-70 mt-1">
            Minimum 8 characters (max 72 bytes).
          </span>
        </label>

        <button type="submit" disabled={busy} className="btn btn-primary btn-sm w-full">
          {busy ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
        </button>
      </form>
    </div>
  )
}
