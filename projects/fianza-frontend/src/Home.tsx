import React, { useEffect, useState } from 'react'
import { StateSummary } from './contracts/FianzaEscrow'
import ConnectWallet from './components/ConnectWallet'
import { AuthPanel } from './features/auth/AuthPanel'
import { WalletLinkPanel } from './features/wallet/WalletLinkPanel'
import { AgreementsPanel } from './features/agreements/AgreementsPanel'
import { EvidencePanel } from './features/evidence/EvidencePanel'
import { EscrowPanel } from './features/escrow/EscrowPanel'
import { SettlementPanel } from './features/settlement/SettlementPanel'
import { Agreement, FianzaUser } from './types/fianza'
import { ApiError, apiFetch } from './utils/api'
import { DashboardTab, getDefaultDashboardTab } from './utils/roles'

export default function Home() {
  const [user, setUser] = useState<FianzaUser | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [sessionError, setSessionError] = useState(false)
  const [agreements, setAgreements] = useState<Agreement[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<DashboardTab>('tenant')
  const [connectOpen, setConnectOpen] = useState(false)
  const [evidenceDigest, setEvidenceDigest] = useState('')
  const [summary, setSummary] = useState<StateSummary | null>(null)
  const [toast, setToast] = useState<{
    msg: string
    variant: 'success' | 'error' | 'info'
    details?: string
  } | null>(null)

  const notify = (
    msg: string,
    variant: 'success' | 'error' | 'info' = 'info',
    details?: string
  ) => {
    setToast({ msg, variant, details })
  }

  const loadAgreements = async () => {
    const res = await apiFetch<{ agreements: Agreement[] }>('/agreements')
    setAgreements(res.agreements)
    if (!selectedId && res.agreements.length > 0) {
      setSelectedId(res.agreements[0]._id)
    }
  }

  const checkSession = () => {
    setAuthChecked(false)
    setSessionError(false)
    apiFetch<{ user: FianzaUser }>('/auth/me')
      .then((res) => {
        setUser(res.user)
        setActiveTab(getDefaultDashboardTab(res.user.role))
        return loadAgreements()
      })
      .catch((err) => {
        if (!(err instanceof ApiError)) {
          setSessionError(true)
        }
      })
      .finally(() => setAuthChecked(true))
  }

  useEffect(() => {
    checkSession()
  }, [])

  const selectedAgreement = agreements.find((a) => a._id === selectedId) || null

  return (
    <div className="min-h-screen bg-base-200 p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <div role="note" className="alert alert-warning text-xs py-2">
          <span>
            <strong>TestNet prototype:</strong> Do not deposit MainNet ALGO or sensitive personal
            documents.
          </span>
        </div>

        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold">Fianza</h1>
            <p className="text-xs opacity-70">
              Evidence-backed Algorand rental deposit escrow
            </p>
          </div>
          {user && (
            <div className="tabs tabs-boxed" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'tenant'}
                className={`tab tab-sm ${activeTab === 'tenant' ? 'tab-active' : ''}`}
                onClick={() => setActiveTab('tenant')}
              >
                Tenant View
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'landlord'}
                className={`tab tab-sm ${activeTab === 'landlord' ? 'tab-active' : ''}`}
                onClick={() => setActiveTab('landlord')}
              >
                Landlord View
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'arbiter'}
                className={`tab tab-sm ${activeTab === 'arbiter' ? 'tab-active' : ''}`}
                onClick={() => setActiveTab('arbiter')}
              >
                Arbiter View
              </button>
            </div>
          )}
        </header>

        {toast && (
          <div
            role={toast.variant === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={`alert ${
              toast.variant === 'error'
                ? 'alert-error'
                : toast.variant === 'success'
                  ? 'alert-success'
                  : 'alert-info'
            } text-sm flex justify-between items-start`}
          >
            <div>
              <div>{toast.msg}</div>
              {toast.details && (
                <details className="text-xs mt-1">
                  <summary className="cursor-pointer">Details</summary>
                  <pre className="whitespace-pre-wrap break-all">{toast.details}</pre>
                </details>
              )}
            </div>
            <button type="button" className="btn btn-xs" onClick={() => setToast(null)}>
              Dismiss
            </button>
          </div>
        )}

        {!authChecked ? (
          <div className="text-center py-8 text-sm opacity-70">Checking session...</div>
        ) : (
          <AuthPanel
            user={user}
            sessionError={sessionError}
            onRetry={checkSession}
            onAuthenticated={(u) => {
              setUser(u)
              setSessionError(false)
              setActiveTab(getDefaultDashboardTab(u.role))
              loadAgreements().catch(() => {})
            }}
            onLogout={() => {
              setUser(null)
              setAgreements([])
              setSelectedId(null)
            }}
            onNotify={notify}
          />
        )}

        {user && (
          <>
            <WalletLinkPanel
              user={user}
              onOpenConnectModal={() => setConnectOpen(true)}
              onUserUpdated={setUser}
              onNotify={notify}
            />

            <AgreementsPanel
              user={user}
              agreements={agreements}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onRefresh={loadAgreements}
              onNotify={notify}
            />

            {selectedAgreement && (
              <div className="space-y-4">
                <EscrowPanel
                  agreement={selectedAgreement}
                  user={user}
                  evidenceDigestHex={evidenceDigest}
                  onStateUpdated={setSummary}
                  onNotify={notify}
                />
                <SettlementPanel
                  agreement={selectedAgreement}
                  user={user}
                  summary={summary}
                  evidenceDigestHex={evidenceDigest}
                  onTxSuccess={loadAgreements}
                  onNotify={notify}
                />
                <EvidencePanel
                  agreement={selectedAgreement}
                  user={user}
                  onDigestLoaded={setEvidenceDigest}
                  onNotify={notify}
                />
              </div>
            )}
          </>
        )}

        <ConnectWallet openModal={connectOpen} closeModal={() => setConnectOpen(false)} />
      </div>
    </div>
  )
}
