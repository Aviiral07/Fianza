import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Home from '../../Home'

vi.mock('@txnlab/use-wallet-react', () => ({
  useWallet: () => ({ activeAddress: null, wallets: [], transactionSigner: null }),
  useNetwork: () => ({ activeNetwork: 'testnet' }),
}))

describe('Home session check', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows sessionError alert with Retry on fetch TypeError and retries /auth/me', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Not authorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    vi.stubGlobal('fetch', fetchMock)

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(<Home />)
    })

    expect(container.textContent).toContain('Unable to reach backend server.')
    const retryBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Retry'
    )
    expect(retryBtn).toBeTruthy()

    await act(async () => {
      retryBtn!.click()
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(container.textContent).not.toContain('Unable to reach backend server.')

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
