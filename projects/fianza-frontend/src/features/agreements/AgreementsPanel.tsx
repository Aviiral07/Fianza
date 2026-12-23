import React, { useState } from 'react'
import { apiFetch } from '../../utils/api'
import { Agreement, FianzaUser } from '../../types/fianza'
import { formatMicroAlgoToAlgo, parseAlgoToMicroAlgo } from '../../utils/amounts'

interface AgreementsPanelProps {
  user: FianzaUser
  agreements: Agreement[]
  selectedId: string | null
  onSelect: (id: string) => void
  onRefresh: () => Promise<void>
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info') => void
}

export const AgreementsPanel: React.FC<AgreementsPanelProps> = ({
  user,
  agreements,
  selectedId,
  onSelect,
  onRefresh,
  onNotify,
}) => {
  const [address, setAddress] = useState('')
  const [description, setDescription] = useState('')
  const [rentStart, setRentStart] = useState('')
  const [rentEnd, setRentEnd] = useState('')
  const [depositAlgo, setDepositAlgo] = useState('5')
  const [conditions, setConditions] = useState('')
  const [lastInviteCode, setLastInviteCode] = useState<string | null>(null)
  const [acceptCode, setAcceptCode] = useState('')
  const [appIdInput, setAppIdInput] = useState('')
  const [busy, setBusy] = useState(false)

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const micro = parseAlgoToMicroAlgo(depositAlgo)
      const res = await apiFetch<{ agreement: Agreement; inviteCode: string }>('/agreements', {
        method: 'POST',
        body: JSON.stringify({
          property: { address, description },
          rentStart,
          rentEnd,
          depositMicroAlgo: Number(micro),
          conditions,
        }),
      })
      setLastInviteCode(res.inviteCode)
      setAddress('')
      setDescription('')
      await onRefresh()
      onSelect(res.agreement._id)
      onNotify('Agreement created — share the one-time invite code with your tenant', 'success')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create agreement', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await apiFetch<{ agreement: Agreement }>('/agreements/accept', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: acceptCode.trim() }),
      })
      setAcceptCode('')
      await onRefresh()
      onSelect(res.agreement._id)
      onNotify('Agreement accepted', 'success')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to accept invite', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleLinkApp = async (agreementId: string) => {
    const parsed = Number(appIdInput.trim())
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      onNotify('Enter a valid positive Algorand App ID', 'error')
      return
    }
    setBusy(true)
    try {
      await apiFetch(`/agreements/${agreementId}/escrow`, {
        method: 'POST',
        body: JSON.stringify({ appId: parsed }),
      })
      setAppIdInput('')
      await onRefresh()
      onNotify(`Linked App ID ${parsed}`, 'success')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to link App ID', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {user.role === 'landlord' && (
        <form
          onSubmit={handleCreate}
          className="card bg-base-100 shadow-sm border border-base-300 p-4 space-y-3"
        >
          <h3 className="font-bold text-base">Create Rental Agreement</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Property address"
              className="input input-bordered input-sm"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
            <input
              type="text"
              placeholder="Deposit (ALGO, e.g. 5.5)"
              className="input input-bordered input-sm"
              value={depositAlgo}
              onChange={(e) => setDepositAlgo(e.target.value)}
            />
            <input
              type="date"
              required
              aria-label="Rent start date"
              className="input input-bordered input-sm"
              value={rentStart}
              onChange={(e) => setRentStart(e.target.value)}
            />
            <input
              type="date"
              required
              aria-label="Rent end date"
              className="input input-bordered input-sm"
              value={rentEnd}
              onChange={(e) => setRentEnd(e.target.value)}
            />
          </div>
          <input
            type="text"
            placeholder="Property description / conditions"
            className="input input-bordered input-sm w-full"
            value={conditions}
            onChange={(e) => setConditions(e.target.value)}
          />
          <button type="submit" disabled={busy} className="btn btn-primary btn-sm">
            {busy ? 'Creating...' : 'Create Agreement'}
          </button>

          {lastInviteCode && (
            <div role="status" className="alert alert-success text-xs py-2 flex justify-between">
              <span>
                One-time invite code: <code className="font-mono">{lastInviteCode}</code>
              </span>
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => navigator.clipboard?.writeText(lastInviteCode)}
              >
                Copy
              </button>
            </div>
          )}
        </form>
      )}

      {user.role === 'tenant' && (
        <form
          onSubmit={handleAccept}
          className="card bg-base-100 shadow-sm border border-base-300 p-4 flex flex-wrap gap-2 items-center"
        >
          <input
            type="text"
            required
            placeholder="Paste landlord invite code"
            className="input input-bordered input-sm flex-1 min-w-[200px]"
            value={acceptCode}
            onChange={(e) => setAcceptCode(e.target.value)}
          />
          <button type="submit" disabled={busy} className="btn btn-primary btn-sm">
            Accept Invite
          </button>
        </form>
      )}

      <div className="space-y-2">
        <h3 className="font-bold text-sm uppercase opacity-70">Your Agreements</h3>
        {agreements.length === 0 && (
          <p className="text-sm opacity-60">No agreements yet.</p>
        )}
        {agreements.map((ag) => (
          <div
            key={ag._id}
            className={`card bg-base-100 border p-3 cursor-pointer ${
              selectedId === ag._id ? 'border-primary ring-1 ring-primary' : 'border-base-300'
            }`}
            onClick={() => onSelect(ag._id)}
          >
            <div className="flex flex-wrap justify-between items-center gap-2">
              <div>
                <div className="font-semibold text-sm">{ag.property.address}</div>
                <div className="text-xs opacity-70">
                  Deposit: {formatMicroAlgoToAlgo(ag.depositMicroAlgo)} ALGO • Status:{' '}
                  <span className="badge badge-xs badge-outline uppercase">{ag.status}</span>
                  {ag.escrow?.appId ? ` • App #${ag.escrow.appId}` : ' • No escrow linked'}
                </div>
              </div>
              {user.role === 'landlord' && ag.status === 'active' && !ag.escrow?.appId && (
                <div
                  className="flex gap-1 items-center"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="text"
                    placeholder="App ID"
                    className="input input-bordered input-xs w-24"
                    value={appIdInput}
                    onChange={(e) => setAppIdInput(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    className="btn btn-xs btn-secondary"
                    onClick={() => handleLinkApp(ag._id)}
                  >
                    Link App
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
