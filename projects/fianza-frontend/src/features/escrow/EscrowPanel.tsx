import React, { useEffect, useState } from 'react'
import { AlgorandClient, microAlgo } from '@algorandfoundation/algokit-utils'
import { useWallet } from '@txnlab/use-wallet-react'
import { FianzaEscrowClient, StateSummary } from '../../contracts/FianzaEscrow'
import { Agreement, ESCROW_STATUS_LABELS, FianzaUser } from '../../types/fianza'
import { formatMicroAlgoToAlgo } from '../../utils/amounts'
import { mapContractError } from '../../utils/errorMapping'
import { getAlgodConfigFromViteEnvironment } from '../../utils/network/getAlgoClientConfigs'
import { getFrontendEnv } from '../../config/env'

interface EscrowPanelProps {
  agreement: Agreement
  user: FianzaUser
  evidenceDigestHex: string
  onStateUpdated?: (summary: StateSummary) => void
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info', details?: string) => void
}

function hexToBytes32(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/, '')
  const out = new Uint8Array(32)
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error('Evidence digest must be a 64-character hex SHA-256 hash')
  }
  for (let i = 0; i < 32; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

export const EscrowPanel: React.FC<EscrowPanelProps> = ({
  agreement,
  user,
  evidenceDigestHex,
  onStateUpdated,
  onNotify,
}) => {
  const { activeAddress, transactionSigner } = useWallet()
  const { defaultAppId } = getFrontendEnv()
  const appId = agreement.escrow?.appId
    ? BigInt(agreement.escrow.appId)
    : defaultAppId

  const [summary, setSummary] = useState<StateSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmAction, setConfirmAction] = useState<{
    title: string
    amountAlgo: string
    recipient: string
    run: () => Promise<void>
  } | null>(null)

  const getClient = () => {
    if (!appId) throw new Error('No Algorand App ID linked or configured')
    const algodCfg = getAlgodConfigFromViteEnvironment()
    const algorand = AlgorandClient.fromConfig({
      algodConfig: {
        server: algodCfg.server,
        port: algodCfg.port,
        token: String(algodCfg.token),
      },
    })
    if (activeAddress && transactionSigner) {
      algorand.setSigner(activeAddress, transactionSigner)
    }
    return {
      algorand,
      client: new FianzaEscrowClient({
        appId,
        algorand,
        defaultSender: activeAddress || undefined,
      }),
    }
  }

  const refreshChainState = async () => {
    if (!appId) return
    try {
      const { client } = getClient()
      const state = await client.send.getStateSummary({ args: {} })
      if (state.return) {
        setSummary(state.return)
        onStateUpdated?.(state.return)
      }
    } catch (err) {
      const mapped = mapContractError(err)
      onNotify(mapped.title, 'error', mapped.rawMessage)
    }
  }

  useEffect(() => {
    refreshChainState()
  }, [appId?.toString(), activeAddress])

  const executeAction = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
      await refreshChainState()
    } catch (err) {
      const mapped = mapContractError(err)
      onNotify(mapped.title, 'error', mapped.rawMessage)
    } finally {
      setBusy(false)
      setConfirmAction(null)
    }
  }

  if (!appId) {
    return (
      <div className="card bg-base-100 shadow-sm border border-base-300 p-4 text-sm opacity-75">
        No Algorand Escrow App ID linked yet. Link an App ID in Agreements to interact on-chain.
      </div>
    )
  }

  const statusNum = summary ? Number(summary.status) : null

  return (
    <div className="card bg-base-100 shadow-sm border border-base-300 p-4 space-y-3">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <div>
          <h3 className="font-bold text-base">On-Chain Escrow (App #{appId.toString()})</h3>
          {summary && (
            <div className="text-xs opacity-75">
              Status:{' '}
              <span className="badge badge-sm badge-primary">
                {ESCROW_STATUS_LABELS[statusNum ?? 0] || `STATUS_${statusNum}`}
              </span>{' '}
              • Agreed: {formatMicroAlgoToAlgo(summary.depositAmount)} ALGO • Locked:{' '}
              {formatMicroAlgoToAlgo(summary.fundedAmount)} ALGO
            </div>
          )}
        </div>
        <button type="button" className="btn btn-xs btn-outline" onClick={refreshChainState}>
          Refresh Chain
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {user.role === 'tenant' && statusNum === 0 && summary && (
          <button
            type="button"
            disabled={busy || !activeAddress}
            className="btn btn-sm btn-primary"
            onClick={() =>
              setConfirmAction({
                title: 'Fund Escrow Deposit',
                amountAlgo: formatMicroAlgoToAlgo(summary.depositAmount),
                recipient: `Escrow App #${appId.toString()}`,
                run: async () => {
                  const { algorand, client } = getClient()
                  const appAddr = client.appAddress
                  const payment = await algorand.createTransaction.payment({
                    sender: activeAddress!,
                    receiver: appAddr,
                    amount: microAlgo(summary.depositAmount),
                  })
                  await client.send.fundDeposit({ args: { payment } })
                  onNotify('Deposit funded on-chain', 'success')
                },
              })
            }
          >
            Fund Deposit ({formatMicroAlgoToAlgo(summary.depositAmount)} ALGO)
          </button>
        )}

        {statusNum === 1 && evidenceDigestHex && (
          <button
            type="button"
            disabled={busy || !activeAddress}
            className="btn btn-sm btn-outline"
            onClick={() =>
              executeAction(async () => {
                const { client } = getClient()
                await client.send.storeMoveInHash({
                  args: { evidenceHash: hexToBytes32(evidenceDigestHex) },
                })
                onNotify('Move-in SHA-256 digest anchored on-chain', 'success')
              })
            }
          >
            Anchor Move-In Hash
          </button>
        )}

        {user.role === 'landlord' && statusNum === 1 && summary && (
          <button
            type="button"
            disabled={busy || !activeAddress}
            className="btn btn-sm btn-success"
            onClick={() =>
              setConfirmAction({
                title: 'Release Full Deposit to Tenant',
                amountAlgo: formatMicroAlgoToAlgo(summary.fundedAmount),
                recipient: summary.tenant,
                run: async () => {
                  const { client } = getClient()
                  await client.send.releaseFull({
                    args: {},
                    extraFee: microAlgo(1000),
                  })
                  onNotify('Full deposit released to tenant', 'success')
                },
              })
            }
          >
            Release Full Deposit
          </button>
        )}

        {user.role === 'tenant' && statusNum === 1 && summary && (
          <button
            type="button"
            disabled={busy || !activeAddress}
            className="btn btn-sm btn-warning"
            onClick={() =>
              setConfirmAction({
                title: 'Claim Deposit After 30-Day Grace Period',
                amountAlgo: formatMicroAlgoToAlgo(summary.fundedAmount),
                recipient: summary.tenant,
                run: async () => {
                  const { client } = getClient()
                  await client.send.claimAfterGrace({
                    args: {},
                    extraFee: microAlgo(1000),
                  })
                  onNotify('Deposit claimed after grace period', 'success')
                },
              })
            }
          >
            Claim After Grace
          </button>
        )}

        {user.role === 'landlord' && statusNum === 0 && summary && (
          <button
            type="button"
            disabled={busy || !activeAddress}
            className="btn btn-sm btn-error btn-outline"
            onClick={() =>
              setConfirmAction({
                title: 'Cancel Unfunded Escrow',
                amountAlgo: '0',
                recipient: `Escrow App #${appId.toString()}`,
                run: async () => {
                  const { client } = getClient()
                  await client.send.cancelUnfunded({ args: {} })
                  onNotify('Unfunded escrow cancelled', 'success')
                },
              })
            }
          >
            Cancel Unfunded
          </button>
        )}

        {user.role === 'landlord' &&
          statusNum !== null &&
          [4, 5, 6, 7, 8].includes(statusNum) &&
          summary && (
            <button
              type="button"
              disabled={busy || !activeAddress}
              className="btn btn-sm btn-error"
              onClick={() =>
                setConfirmAction({
                  title: 'Delete Closed Escrow App & Reclaim Reserve',
                  amountAlgo: 'Remaining reserve balance',
                  recipient: summary.landlord,
                  run: async () => {
                    const { client } = getClient()
                    await client.send.delete.bare({
                      extraFee: microAlgo(1000),
                    })
                    setSummary(null)
                    onNotify('Escrow app deleted and remaining balance closed to landlord', 'success')
                  },
                })
              }
            >
              Delete App &amp; Reclaim Reserve
            </button>
          )}
      </div>

      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-tx-title"
          className="modal modal-open"
        >
          <div className="modal-box">
            <h4 id="confirm-tx-title" className="font-bold text-lg">
              {confirmAction.title}
            </h4>
            <p className="text-sm mt-2">
              <strong>Amount:</strong> {confirmAction.amountAlgo} ALGO
            </p>
            <p className="text-xs font-mono break-all mt-1">
              <strong>Recipient:</strong> {confirmAction.recipient}
            </p>
            <div className="modal-action">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setConfirmAction(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                className="btn btn-sm btn-primary"
                onClick={() => executeAction(confirmAction.run)}
              >
                {busy ? 'Signing...' : 'Confirm & Sign'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
