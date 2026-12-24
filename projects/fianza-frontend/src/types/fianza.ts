import { UserRole } from '../utils/roles'

export interface FianzaUser {
  id: string
  name: string
  email: string
  role: UserRole
  walletAddress: string | null
}

export interface Agreement {
  _id: string
  landlord: string | { _id: string; name: string; email: string; walletAddress?: string }
  tenant?: string | { _id: string; name: string; email: string; walletAddress?: string } | null
  property: {
    address: string
    description?: string
  }
  rentStart: string
  rentEnd: string
  depositMicroAlgo: number
  conditions?: string
  status: 'pending' | 'active' | 'cancelled' | 'closed'
  escrow?: {
    appId?: number
    landlordWallet?: string
    tenantWallet?: string
    linkedAt?: string
  }
  history?: Array<{
    action: string
    actor: string
    note?: string
    at: string
  }>
}

export interface EvidenceItem {
  _id: string
  kind: 'move_in' | 'move_out'
  url: string
  sha256: string
  bytes: number
  mimeType: string
  createdAt: string
}

export interface DamageReport {
  _id: string
  inputEvidenceDigest: string
  findings: Array<{
    area: string
    description: string
    severity: 'low' | 'medium' | 'high'
    confidence: number
  }>
  estimatedRepairCostRange: {
    min: number
    max: number
    currency: 'INR'
    isEstimate: true
  }
  modelName: string
  disclaimer: string
  createdAt: string
}

export const ESCROW_STATUS_LABELS: Record<number, string> = {
  0: 'CREATED',
  1: 'FUNDED',
  2: 'SETTLEMENT_PENDING',
  3: 'DISPUTED',
  4: 'RELEASED',
  5: 'PARTIALLY_REFUNDED',
  6: 'RESOLVED',
  7: 'CLAIMED',
  8: 'CANCELLED',
}
