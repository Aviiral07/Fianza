import React, { useState } from 'react'
import { useNetwork, useWallet } from '@txnlab/use-wallet-react'
import { apiFetch } from '../../utils/api'
import { getFrontendEnv } from '../../config/env'
import { FianzaUser } from '../../types/fianza'
import { ellipseAddress } from '../../utils/ellipseAddress'

interface WalletLinkPanelProps {
  user: FianzaUser
  onOpenConnectModal: () => void
  onUserUpdated: (user: FianzaUser) => void
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info') => void
}

export const WalletLinkPanel: React.FC<WalletLinkPanelProps> = ({
  user,
  onOpenConnectModal,
  onUserUpdated,
  onNotify,
}) => {
  const { activeAddress, activeWallet } = useWallet()
  const { activeNetwork } = useNetwork()
  const [busy, setBusy] = useState(false)
  const [signLimitation, setSignLimitation] = useState<string | null>(null)
  const { network: expectedNetwork } = getFrontendEnv()

  const networkMismatch =
    Boolean(activeAddress && activeNetwork) &&
    activeNetwork.toLowerCase() !== expectedNetwork.toLowerCase()

  const handleLinkWallet = async () => {
    if (!activeAddress) return
    setBusy(true)
    setSignLimitation(null)
    try {
      const challenge = await apiFetch<{ message: string }>('/wallet/challenge', {
        method: 'POST',
        body: JSON.stringify({ address: activeAddress }),
      })

      const walletWithSignBytes = activeWallet as unknown as {
        signBytes?: (data: Uint8Array) => Promise<Uint8Array>
      }

      if (!walletWithSignBytes || typeof walletWithSignBytes.signBytes !== 'function') {
        setSignLimitation(
          'Your connected wallet provider does not support raw byte signing (signBytes / ARC-0001). Switch to a wallet that supports signBytes (e.g. Pera/Defly/KMD) to link your address.'
        )
        return
      }

      const bytes = new TextEncoder().encode(challenge.message)
      const sigBytes = await walletWithSignBytes.signBytes(bytes)
      const signature = btoa(String.fromCharCode(...sigBytes))

      const res = await apiFetch<{ walletAddress: string }>('/wallet/link', {
        method: 'POST',
        body: JSON.stringify({ address: activeAddress, signature }),
      })
      onUserUpdated({ ...user, walletAddress: res.walletAddress })
      onNotify('Wallet linked and verified', 'success')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Wallet link failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleUnlink = async () => {
    setBusy(true)
    try {
      await apiFetch('/wallet', { method: 'DELETE' })
      onUserUpdated({ ...user, walletAddress: null })
      onNotify('Wallet unlinked', 'info')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to unlink wallet', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card bg-base-100 shadow-sm border border-base-300 p-4 space-y-2">
      {networkMismatch && (
        <div role="alert" className="alert alert-warning text-xs py-2">
          <span>
            Wallet network ({activeNetwork}) does not match app network ({expectedNetwork}). Switch
            networks in your wallet.
          </span>
        </div>
      )}

      {signLimitation && (
        <div role="alert" className="alert alert-info text-xs py-2">
          <span>{signLimitation}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm">
          <div>
            <strong>Connected Wallet:</strong>{' '}
            {activeAddress ? ellipseAddress(activeAddress) : 'Not connected'}
          </div>
          <div>
            <strong>Verified Account Wallet:</strong>{' '}
            {user.walletAddress ? ellipseAddress(user.walletAddress) : 'Not linked'}
          </div>
        </div>

        <div className="flex gap-2">
          <button type="button" className="btn btn-sm btn-outline" onClick={onOpenConnectModal}>
            {activeAddress ? 'Wallet Settings' : 'Connect Wallet'}
          </button>
          {activeAddress && activeAddress !== user.walletAddress && (
            <button
              type="button"
              disabled={busy}
              className="btn btn-sm btn-primary"
              onClick={handleLinkWallet}
            >
              {busy ? 'Signing...' : 'Link Wallet'}
            </button>
          )}
          {user.walletAddress && (
            <button
              type="button"
              disabled={busy}
              className="btn btn-sm btn-ghost text-error"
              onClick={handleUnlink}
            >
              Unlink
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
