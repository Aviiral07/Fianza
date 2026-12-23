# FianzaEscrow Self-Audit & MainNet Readiness Checklist

> **Important:** This document is an internal engineering self-audit and invariant summary, **not** an independent third-party security audit. Do not deploy to MainNet until an independent auditor reviews and signs off on `FianzaEscrow`.

## Verified Invariants (`contract.py` + `tests/`)
1. **Immutability:** `FianzaEscrow.arc56.json` contains zero `UpdateApplication` or `DeleteApplication` handlers (verified by `tests/test_invariants.py`).
2. **Role Separation:** `create_agreement` requires `landlord`, `tenant`, and `arbiter` to be 3 distinct non-zero addresses.
3. **Deposit Conservation & Reserve Protection:**
   - `fund_deposit` verifies `app.balance >= app.min_balance + payment.amount`, `payment.group_index + 1 == Txn.group_index`, `payment.sender == tenant`, `payment.receiver == app_address`, `payment.amount == deposit_amount`, and zero `close_remainder_to` / `rekey_to`.
   - Every payout (`release_full`, `accept_settlement`, `claim_unanswered`, `claim_after_grace`, `arbiter_resolve`, `resolve_stalled_dispute`) zeros `funded_amount` and transitions to a terminal state **before** submitting `itxn.Payment(..., fee=0)` (covered by caller fee pooling), leaving `min_balance` intact.
4. **No Dead-End States:**
   - `CREATED` → `fund_deposit` → `FUNDED`
   - `FUNDED` → `release_full` | `propose_settlement` | `claim_after_grace` (after `lease_end + 30 days`)
   - `SETTLEMENT_PENDING` → `accept_settlement` | `dispute_settlement` (within 7 days) | `claim_unanswered` (after 7 days)
   - `DISPUTED` → `arbiter_resolve` | `resolve_stalled_dispute` (50/50 split after 30 days)

## Remaining Requirement Before MainNet
- Commission an independent third-party Algorand smart contract audit of `projects/fianza-contracts/smart_contracts/fianza_escrow/contract.py` and the compiled TEAL artifacts.
