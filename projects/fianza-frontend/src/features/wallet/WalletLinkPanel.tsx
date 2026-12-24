import React, { useState } from 'react'
import { useNetwork, useWallet } from '@txnlab/use-wallet-react'
import algosdk from 'algosdk'
import { apiFetch } from '../../utils/api'
import { getFrontendEnv } from '../../config/env'
import { FianzaUser } from '../../types/fianza'
import { ellipseAddress } from '../../utils/ellipseAddress'
import { getAlgodConfigFromViteEnvironment } from '../../utils/network/getAlgoClientConfigs'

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
  const { activeAddress, activeWallet, transactionSigner } = useWallet()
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

      let linkBody: { address: string; signature?: string; signedTxn?: string }
      if (walletWithSignBytes && typeof walletWithSignBytes.signBytes === 'function') {
        const bytes = new TextEncoder().encode(challenge.message)
        const sigBytes = await walletWithSignBytes.signBytes(bytes)
        const signature = btoa(String.fromCharCode(...sigBytes))
        linkBody = { address: activeAddress, signature }
      } else if (transactionSigner) {
        const algodCfg = getAlgodConfigFromViteEnvironment()
        const algod = new algosdk.Algodv2(
          String(algodCfg.token || ''),
          algodCfg.server,
          algodCfg.port
        )
        const suggestedParams = await algod.getTransactionParams().do()
        const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
          sender: activeAddress,
          receiver: activeAddress,
          amount: 0,
          note: new TextEncoder().encode(challenge.message),
          suggestedParams,
        })
        const signed = await transactionSigner([txn], [0])
        const signedTxn = btoa(String.fromCharCode(...signed[0]))
        linkBody = { address: activeAddress, signedTxn }
      } else {
        setSignLimitation(
          'Your connected wallet provider cannot sign bytes or transactions. Switch to Pera, Defly, Exodus, or KMD.'
        )
        return
      }

      const res = await apiFetch<{ walletAddress: string }>('/wallet/link', {
        method: 'POST',
        body: JSON.stringify(linkBody),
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
