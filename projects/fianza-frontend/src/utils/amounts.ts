const MAX_MICRO_ALGO = 10_000_000_000_000_000n // 10B ALGO

export function parseAlgoToMicroAlgo(raw: string, options: { allowZero?: boolean } = {}): bigint {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new Error('Amount is required')
  }
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error('Amount must be a valid non-negative decimal number')
  }

  const [wholePart, fracPart = ''] = trimmed.split('.')
  if (fracPart.length > 6) {
    throw new Error('Amount supports at most 6 decimal places (1 microALGO)')
  }

  const paddedFrac = fracPart.padEnd(6, '0')
  const micro = BigInt(wholePart) * 1_000_000n + BigInt(paddedFrac)

  if (!options.allowZero && micro <= 0n) {
    throw new Error('Amount must be greater than 0')
  }
  if (micro > MAX_MICRO_ALGO) {
    throw new Error('Amount exceeds maximum allowed ALGO')
  }

  return micro
}

export function formatMicroAlgoToAlgo(micro: bigint | number): string {
  const val = typeof micro === 'bigint' ? micro : BigInt(Math.trunc(micro))
  const whole = val / 1_000_000n
  const frac = (val % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : `${whole}`
}

export function formatMicroAlgoToInr(micro: bigint | number, inrPerAlgo: number): string {
  if (!Number.isFinite(inrPerAlgo) || inrPerAlgo <= 0) {
    return '—'
  }
  const val = typeof micro === 'bigint' ? Number(micro) : micro
  const inr = (val / 1_000_000) * inrPerAlgo
  return `₹${inr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}
