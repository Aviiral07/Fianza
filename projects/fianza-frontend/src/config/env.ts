export interface FrontendEnv {
  apiUrl: string
  defaultAppId: bigint | null
  network: string
}

export function parseAppId(raw: string | undefined): bigint | null {
  if (!raw || !raw.trim()) return null
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid VITE_APP_ID: "${trimmed}" must be a positive integer`)
  }
  const id = BigInt(trimmed)
  if (id <= 0n) {
    throw new Error(`Invalid VITE_APP_ID: must be greater than 0`)
  }
  return id
}

export function getFrontendEnv(): FrontendEnv {
  const rawApi = import.meta.env.VITE_API_URL
  const apiUrl = (typeof rawApi === 'string' && rawApi.trim() ? rawApi.trim() : 'http://localhost:5000/api').replace(/\/+$/, '')
  const network = (import.meta.env.VITE_ALGOD_NETWORK || 'testnet').toLowerCase()
  const defaultAppId = parseAppId(import.meta.env.VITE_APP_ID)
  return { apiUrl, defaultAppId, network }
}
