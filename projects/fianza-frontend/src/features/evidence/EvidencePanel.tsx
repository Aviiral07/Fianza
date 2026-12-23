import React, { useEffect, useState } from 'react'
import { apiFetch } from '../../utils/api'
import { Agreement, DamageReport, EvidenceItem, FianzaUser } from '../../types/fianza'

interface EvidencePanelProps {
  agreement: Agreement
  user: FianzaUser
  onDigestLoaded?: (digest: string) => void
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info') => void
}

export const EvidencePanel: React.FC<EvidencePanelProps> = ({
  agreement,
  user,
  onDigestLoaded,
  onNotify,
}) => {
  const [items, setItems] = useState<EvidenceItem[]>([])
  const [digest, setDigest] = useState('')
  const [reports, setReports] = useState<DamageReport[]>([])
  const [kind, setKind] = useState<'move_in' | 'move_out'>('move_in')
  const [file, setFile] = useState<File | null>(null)
  const [verifyMap, setVerifyMap] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)

  const loadAll = async () => {
    try {
      const [evRes, digRes, repRes] = await Promise.all([
        apiFetch<{ evidence: EvidenceItem[] }>(`/agreements/${agreement._id}/evidence`),
        apiFetch<{ digest: string }>(`/agreements/${agreement._id}/evidence/digest`),
        apiFetch<{ reports: DamageReport[] }>(`/agreements/${agreement._id}/damage-report`),
      ])
      setItems(evRes.evidence)
      setDigest(digRes.digest)
      setReports(repRes.reports)
      if (digRes.digest && onDigestLoaded) {
        onDigestLoaded(digRes.digest)
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load evidence', 'error')
    }
  }

  useEffect(() => {
    loadAll()
  }, [agreement._id])

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('image', file)
      fd.append('kind', kind)
      await apiFetch(`/agreements/${agreement._id}/evidence`, {
        method: 'POST',
        body: fd,
      })
      setFile(null)
      await loadAll()
      onNotify('Evidence uploaded and SHA-256 recorded', 'success')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Evidence upload failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleGenerateReport = async () => {
    setBusy(true)
    try {
      await apiFetch(`/agreements/${agreement._id}/damage-report`, {
        method: 'POST',
      })
      await loadAll()
      onNotify('Advisory AI damage report generated', 'success')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to generate AI report', 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleVerifyIntegrity = async () => {
    setBusy(true)
    try {
      const res = await apiFetch<{
        verified: boolean
        items: Array<{ id: string; intact: boolean }>
      }>(`/agreements/${agreement._id}/evidence/verify`)
      const map: Record<string, boolean> = {}
      for (const item of res.items) {
        map[item.id] = item.intact
      }
      setVerifyMap(map)
      onNotify(
        res.verified
          ? 'All stored evidence matches its SHA-256 hash'
          : 'Warning: one or more stored images failed SHA-256 integrity verification',
        res.verified ? 'success' : 'error'
      )
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Integrity check failed', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card bg-base-100 shadow-sm border border-base-300 p-4 space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h3 className="font-bold text-base">Evidence & Advisory AI Report</h3>
        <div className="flex items-center gap-2">
          {digest && (
            <div className="text-xs font-mono bg-base-200 px-2 py-1 rounded">
              Digest: {digest.slice(0, 16)}...
            </div>
          )}
          {items.length > 0 && (
            <button
              type="button"
              disabled={busy}
              className="btn btn-xs btn-outline"
              onClick={handleVerifyIntegrity}
            >
              Verify SHA-256
            </button>
          )}
        </div>
      </div>

      {user.role !== 'arbiter' && agreement.status === 'active' && (
        <form onSubmit={handleUpload} className="flex flex-wrap gap-2 items-center">
          <select
            className="select select-bordered select-xs"
            value={kind}
            onChange={(e) => setKind(e.target.value as 'move_in' | 'move_out')}
          >
            <option value="move_in">Move-in Photo</option>
            <option value="move_out">Move-out Photo</option>
          </select>
          <input
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            className="file-input file-input-bordered file-input-xs"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
          <button type="submit" disabled={busy || !file} className="btn btn-xs btn-primary">
            {busy ? 'Uploading...' : 'Upload Evidence'}
          </button>
          <button
            type="button"
            disabled={busy}
            className="btn btn-xs btn-outline ml-auto"
            onClick={handleGenerateReport}
          >
            Generate Advisory AI Report
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {items.map((ev) => (
          <div key={ev._id} className="border border-base-300 rounded p-2 text-xs space-y-1">
            <div className="flex justify-between items-center">
              <span className="badge badge-xs uppercase">{ev.kind}</span>
              <div className="flex items-center gap-1">
                {verifyMap[ev._id] === true && (
                  <span className="badge badge-xs badge-success">Intact</span>
                )}
                {verifyMap[ev._id] === false && (
                  <span className="badge badge-xs badge-error">Tampered</span>
                )}
                <span className="opacity-60">{ev.mimeType}</span>
              </div>
            </div>
            <img
              src={ev.url}
              alt={`${ev.kind} evidence`}
              className="w-full h-28 object-cover rounded"
            />
            <div className="font-mono text-[10px] break-all opacity-75">
              SHA-256: {ev.sha256}
            </div>
          </div>
        ))}
      </div>

      {reports.length > 0 && (
        <div className="space-y-2 border-t border-base-300 pt-3">
          <h4 className="font-semibold text-sm">Latest Advisory AI Damage Report</h4>
          <div role="note" className="alert alert-info text-xs py-2">
            <span>{reports[0].disclaimer}</span>
          </div>
          <div className="text-xs">
            <strong>Estimated Repair Range (INR, estimate only):</strong>{' '}
            ₹{reports[0].estimatedRepairCostRange.min} – ₹{reports[0].estimatedRepairCostRange.max}
          </div>
          <ul className="space-y-1 text-xs">
            {reports[0].findings.map((f, idx) => (
              <li key={idx} className="bg-base-200 p-2 rounded">
                <strong>{f.area}</strong> ({f.severity}, confidence{' '}
                {Math.round(f.confidence * 100)}%): {f.description}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
