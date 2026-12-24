const CONTRACT_ERROR_MAP: Array<[string, string]> = [
  ['Tenant cannot be zero address', 'Tenant wallet address cannot be the zero address.'],
  ['Arbiter cannot be zero address', 'Arbiter wallet address cannot be the zero address.'],
  ['Tenant must differ from landlord', 'Tenant and landlord must use different wallet addresses.'],
  ['Arbiter must differ from landlord', 'Arbiter and landlord must use different wallet addresses.'],
  ['Arbiter must differ from tenant', 'Arbiter and tenant must use different wallet addresses.'],
  ['Deposit amount must be positive', 'Deposit amount must be greater than 0 ALGO.'],
  ['Lease end must be in the future', 'Lease end timestamp must be in the future.'],
  ['Escrow is not in CREATED state', 'Escrow has already been funded or closed.'],
  ['Only tenant can fund deposit', 'Only the registered tenant wallet can fund this escrow.'],
  ['Payment must immediately precede app call', 'Payment transaction must immediately precede the app call.'],
  ['Payment sender must be tenant', 'Payment sender must match the tenant wallet.'],
  ['Payment receiver must be app address', 'Payment receiver must be the escrow application address.'],
  ['Payment must match deposit_amount', 'Payment amount must exactly match the agreed deposit amount.'],
  ['close_remainder_to must be zero', 'Payment cannot set close_remainder_to.'],
  ['rekey_to must be zero', 'Payment cannot set rekey_to.'],
  ['Fund minimum balance reserve first', 'Escrow application account needs its minimum balance reserve (0.1 ALGO) funded first.'],
  ['Escrow must be FUNDED', 'This action requires the escrow to be in FUNDED state.'],
  ['Only tenant or landlord can store move-in hash', 'Only the tenant or landlord can anchor the move-in evidence hash.'],
  ['Move-in hash already stored', 'Move-in evidence hash has already been anchored on-chain.'],
  ['Only landlord can release deposit', 'Only the landlord can release the full deposit.'],
  ['Only landlord can propose settlement', 'Only the landlord can propose a settlement.'],
  ['Lease has not ended', 'Settlement can only be proposed after the lease end timestamp.'],
  ['Deduction exceeds funded amount', 'Proposed deduction cannot exceed the funded deposit.'],
  ['No pending settlement', 'There is no pending settlement to respond to.'],
  ['Only tenant can accept settlement', 'Only the tenant can accept the proposed settlement.'],
  ['Only tenant can dispute settlement', 'Only the tenant can dispute the proposed settlement.'],
  ['Settlement response deadline passed', 'The 14-day settlement response window has expired.'],
  ['Only landlord can claim unanswered settlement', 'Only the landlord can claim an unanswered settlement.'],
  ['Settlement response window still open', 'The 14-day settlement response window is still open.'],
  ['Only tenant can claim after grace', 'Only the tenant can claim after the grace period.'],
  ['Grace period has not elapsed', 'The 30-day post-lease grace period has not elapsed yet.'],
  ['Escrow is not DISPUTED', 'This action requires the escrow to be in DISPUTED state.'],
  ['Only arbiter can resolve dispute', 'Only the registered arbiter wallet can resolve this dispute.'],
  ['Tenant amount exceeds funded amount', 'Tenant award cannot exceed the funded deposit.'],
  ['Dispute resolution window still open', 'The 30-day dispute resolution window is still open.'],
  ['Only landlord can cancel unfunded escrow', 'Only the landlord can cancel an unfunded escrow.'],
  ['Only landlord can delete escrow', 'Only the landlord can delete this escrow app.'],
  ['Escrow cannot be deleted in current state', 'This escrow can only be deleted after it reaches a terminal state.'],
]

export interface MappedError {
  title: string
  rawMessage: string
}

export function mapContractError(err: unknown): MappedError {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : JSON.stringify(err)

  for (const [needle, friendly] of CONTRACT_ERROR_MAP) {
    if (rawMessage.includes(needle)) {
      return { title: friendly, rawMessage }
    }
  }

  return {
    title: 'Transaction or request failed',
    rawMessage,
  }
}
