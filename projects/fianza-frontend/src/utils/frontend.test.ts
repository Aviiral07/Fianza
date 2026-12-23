import { describe, expect, it } from 'vitest'
import {
  formatMicroAlgoToAlgo,
  formatMicroAlgoToInr,
  parseAlgoToMicroAlgo,
} from './amounts'
import { mapContractError } from './errorMapping'
import { canAccessDashboardTab, getDefaultDashboardTab } from './roles'
import { parseAppId } from '../config/env'

describe('parseAlgoToMicroAlgo & formatting', () => {
  it('converts decimal ALGO strings to integer microALGO using string math', () => {
    expect(parseAlgoToMicroAlgo('5')).toBe(5_000_000n)
    expect(parseAlgoToMicroAlgo('1.234567')).toBe(1_234_567n)
    expect(parseAlgoToMicroAlgo('0', { allowZero: true })).toBe(0n)
    expect(formatMicroAlgoToAlgo(1_250_000n)).toBe('1.25')
    expect(formatMicroAlgoToInr(2_000_000n, 15)).toBe('₹30')
  })

  it('rejects scientific notation, negatives, excess decimals, and zero when disallowed', () => {
    expect(() => parseAlgoToMicroAlgo('1e30')).toThrow()
    expect(() => parseAlgoToMicroAlgo('-1')).toThrow()
    expect(() => parseAlgoToMicroAlgo('1.1234567')).toThrow()
    expect(() => parseAlgoToMicroAlgo('0')).toThrow()
    expect(() => parseAlgoToMicroAlgo('abc')).toThrow()
  })
})

describe('mapContractError', () => {
  it('maps known contract assert messages to friendly text', () => {
    const mapped = mapContractError(
      new Error('logic eval error: assert failed: Only tenant can fund deposit')
    )
    expect(mapped.title).toContain('registered tenant wallet')
    expect(mapped.rawMessage).toContain('Only tenant can fund deposit')
  })

  it('treats unknown errors as real failures with raw message preserved', () => {
    const mapped = mapContractError(new Error('Network timeout 504'))
    expect(mapped.title).toBe('Transaction or request failed')
    expect(mapped.rawMessage).toBe('Network timeout 504')
  })
})

describe('role routing', () => {
  it('routes each role to its default tab and enforces access', () => {
    expect(getDefaultDashboardTab('landlord')).toBe('landlord')
    expect(getDefaultDashboardTab('tenant')).toBe('tenant')
    expect(getDefaultDashboardTab('arbiter')).toBe('arbiter')
    expect(canAccessDashboardTab('arbiter', 'arbiter')).toBe(true)
    expect(canAccessDashboardTab('tenant', 'arbiter')).toBe(false)
    expect(canAccessDashboardTab('landlord', 'landlord')).toBe(true)
  })
})

describe('parseAppId', () => {
  it('validates positive integer app IDs', () => {
    expect(parseAppId(undefined)).toBeNull()
    expect(parseAppId('766160152')).toBe(766160152n)
    expect(() => parseAppId('0')).toThrow()
    expect(() => parseAppId('abc')).toThrow()
  })
})
