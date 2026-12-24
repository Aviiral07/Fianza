import React, { useEffect, useState } from 'react'
import { AlgorandClient, microAlgo } from '@algorandfoundation/algokit-utils'
import { useWallet } from '@txnlab/use-wallet-react'
import { FianzaEscrowClient, StateSummary } from '../../contracts/FianzaEscrow'
import { Agreement, FianzaUser } from '../../types/fianza'
import { apiFetch } from '../../utils/api'
import {
  formatMicroAlgoToAlgo,
  formatMicroAlgoToInr,
  parseAlgoToMicroAlgo,
} from '../../utils/amounts'
import { mapContractError } from '../../utils/errorMapping'
import { getAlgodConfigFromViteEnvironment } from '../../utils/network/getAlgoClientConfigs'
import { getFrontendEnv } from '../../config/env'

interface SettlementPanelProps {
  agreement: Agreement
  user: FianzaUser
  summary: StateSummary | null
  evidenceDigestHex: string
  onTxSuccess: () => Promise<void>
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

export const SettlementPanel: React.FC<SettlementPanelProps> = ({
  agreement,
  user,
  summary,
  evidenceDigestHex,
  onTxSuccess,
  onNotify,
}) => {
  const { activeAddress, transactionSigner } = useWallet()
  const { defaultAppId } = getFrontendEnv()
  const appId = agreement.escrow?.appId
    ? BigInt(agreement.escrow.appId)
    : defaultAppId

  const [deductionAlgo, setDeductionAlgo] = useState('0')
  const [arbiterTenantAlgo, setArbiterTenantAlgo] = useState('0')
  const [inrRate, setInrRate] = useState('15')
  const [rateSource, setRateSource] = useState<'live' | 'manual'>('manual')
  const [busy, setBusy] = useState(false)

  const fetchLiveRate = async () => {
    try {
      const data = await apiFetch<{ inrPerAlgo: number }>('/rates/algo-inr')
      if (data.inrPerAlgo > 0) {
        setInrRate(String(data.inrPerAlgo))
        setRateSource('live')
      }
    } catch {
      // Keep manual fallback if offline or rate-limited
    }
  }

  useEffect(() => {
    fetchLiveRate()
  }, [])

  if (!appId || !summary) return null

  const statusNum = Number(summary.status)
  const parsedRate = Number(inrRate)

  const runTx = async (fn: (client: FianzaEscrowClient) => Promise<void>, okMsg: string) => {
    if (!activeAddress || !transactionSigner) {
      onNotify('Connect your wallet first', 'error')
      return
    }
    setBusy(true)
    try {
      const algodCfg = getAlgodConfigFromViteEnvironment()
      const algorand = AlgorandClient.fromConfig({
        algodConfig: {
          server: algodCfg.server,
          port: algodCfg.port,
          token: String(algodCfg.token),
        },
      })
      algorand.setSigner(activeAddress, transactionSigner)
      const client = new FianzaEscrowClient({
        appId,
        algorand,
        defaultSender: activeAddress,
      })
      await fn(client)
      await onTxSuccess()
      onNotify(okMsg, 'success')
    } catch (err) {
      const mapped = mapContractError(err)
      onNotify(mapped.title, 'error', mapped.rawMessage)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card bg-base-100 shadow-sm border border-base-300 p-4 space-y-3">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h3 className="font-bold text-base">Settlement & Dispute Resolution</h3>
        <label className="flex items-center gap-2 text-xs">
          <span>
            INR / ALGO ({rateSource === 'live' ? 'Live CoinGecko' : 'Manual'}, estimate only):
          </span>
          <input
            type="number"
            min="0"
            step="0.01"
            className="input input-bordered input-xs w-20"
            value={inrRate}
            onChange={(e) => {
              setInrRate(e.target.value)
              setRateSource('manual')
            }}
          />
          <button type="button" className="btn btn-xs btn-ghost" onClick={fetchLiveRate}>
            Refresh
          </button>
        </label>
      </div>

      <div className="text-xs opacity-75">
        Locked: {formatMicroAlgoToAlgo(summary.fundedAmount)} ALGO (
        {formatMicroAlgoToInr(summary.fundedAmount, parsedRate)} — estimate only)
        {statusNum === 2 && (
          <>
            {' '}
            • Proposed Deduction: {formatMicroAlgoToAlgo(summary.deduction)} ALGO (
            {formatMicroAlgoToInr(summary.deduction, parsedRate)} — estimate only)
          </>
        )}
      </div>

      {user.role === 'landlord' && statusNum === 1 && (
        <div className="flex flex-wrap gap-2 items-center">
          <input
            type="text"
            placeholder="Deduction (ALGO)"
            className="input input-bordered input-sm w-36"
            value={deductionAlgo}
            onChange={(e) => setDeductionAlgo(e.target.value)}
          />
          <button
            type="button"
            disabled={busy}
            className="btn btn-sm btn-primary"
            onClick={() =>
              runTx(async (client) => {
                const micro = parseAlgoToMicroAlgo(deductionAlgo, { allowZero: true })
                const hash = evidenceDigestHex
                  ? hexToBytes32(evidenceDigestHex)
                  : new Uint8Array(32)
                await client.send.proposeSettlement({
                  args: { deduction: micro, evidenceHash: hash },
                })
              }, 'Settlement proposed')
            }
          >
            Propose Settlement
          </button>
        </div>
      )}

      {user.role === 'tenant' && statusNum === 2 && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            className="btn btn-sm btn-success"
            onClick={() =>
              runTx(
                (client) =>
                  client.send.acceptSettlement({
                    args: {},
                    extraFee: microAlgo(2000),
                  }).then(() => {}),
                'Settlement accepted'
              )
            }
          >
            Accept Settlement
          </button>
          <button
            type="button"
            disabled={busy}
            className="btn btn-sm btn-error"
            onClick={() =>
              runTx(async (client) => {
                const hash = evidenceDigestHex
                  ? hexToBytes32(evidenceDigestHex)
                  : new Uint8Array(32)
                await client.send.disputeSettlement({ args: { evidenceHash: hash } })
              }, 'Settlement disputed')
            }
          >
            Dispute Settlement
          </button>
        </div>
      )}

      {user.role === 'landlord' && statusNum === 2 && (
        <button
          type="button"
          disabled={busy}
          className="btn btn-sm btn-warning"
          onClick={() =>
            runTx(
              (client) =>
                client.send.claimUnanswered({
                  args: {},
                  extraFee: microAlgo(2000),
                }).then(() => {}),
              'Unanswered settlement claimed'
            )
          }
        >
          Claim Unanswered (After 14-Day Window)
        </button>
      )}

      {user.role === 'arbiter' && statusNum === 3 && (
        <div className="flex flex-wrap gap-2 items-center">
          <input
            type="text"
            placeholder="Tenant Award (ALGO)"
            className="input input-bordered input-sm w-40"
            value={arbiterTenantAlgo}
            onChange={(e) => setArbiterTenantAlgo(e.target.value)}
          />
          <button
            type="button"
            disabled={busy}
            className="btn btn-sm btn-primary"
            onClick={() =>
              runTx(async (client) => {
                const micro = parseAlgoToMicroAlgo(arbiterTenantAlgo, { allowZero: true })
                await client.send.arbiterResolve({
                  args: { tenantAmount: micro },
                  extraFee: microAlgo(2000),
                })
              }, 'Dispute resolved by arbiter')
            }
          >
            Arbiter Resolve
          </button>
        </div>
      )}

      {statusNum === 3 && (
        <button
          type="button"
          disabled={busy}
          className="btn btn-xs btn-outline"
          onClick={() =>
            runTx(
              (client) =>
                client.send.resolveStalledDispute({
                  args: {},
                  extraFee: microAlgo(2000),
                }).then(() => {}),
              'Stalled dispute resolved 50/50'
            )
          }
        >
          Resolve Stalled Dispute (50/50 after 30 days)
        </button>
      )}
    </div>
  )
}
