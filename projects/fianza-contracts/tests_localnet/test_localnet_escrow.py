import pytest
from algosdk.atomic_transaction_composer import TransactionWithSigner
from algokit_utils import (
    AlgorandClient,
    AlgoAmount,
    CommonAppCallParams,
    PaymentParams,
    SigningAccount,
)

from smart_contracts.artifacts.fianza_escrow.fianza_escrow_client import (
    CreateAgreementArgs,
    DisputeSettlementArgs,
    FianzaEscrowClient,
    FianzaEscrowFactory,
    FundDepositArgs,
    ProposeSettlementArgs,
    ArbiterResolveArgs,
)

DEPOSIT = 5_000_000
RESERVE = 100_000
DAY = 24 * 60 * 60
SETTLEMENT_WINDOW = 14 * DAY
DISPUTE_WINDOW = 30 * DAY
GRACE_WINDOW = 30 * DAY
HASH_A = b"\xaa" * 32
HASH_B = b"\xbb" * 32


def _get_localnet_algorand() -> AlgorandClient:
    try:
        algorand = AlgorandClient.default_localnet()
        algorand.client.algod.status()
        return algorand
    except Exception as exc:
        pytest.skip(f"LocalNet is not running — skipping real-chain tests: {exc}")


def _latest_timestamp(algorand: AlgorandClient) -> int:
    status = algorand.client.algod.status()
    block = algorand.client.algod.block_info(status["last-round"])
    return int(block["block"]["ts"])


def _advance_time(algorand: AlgorandClient, seconds: int) -> None:
    """Advance LocalNet dev-mode block timestamp offset."""
    current_offset = 0
    try:
        resp = algorand.client.algod.get_timestamp_offset()
        if isinstance(resp, dict):
            current_offset = int(resp.get("offset", 0))
    except Exception:
        current_offset = 0
    new_offset = current_offset + seconds
    algorand.client.algod.set_timestamp_offset(new_offset)
    dispenser = algorand.account.localnet_dispenser()
    algorand.send.payment(
        PaymentParams(
            sender=dispenser.address,
            receiver=dispenser.address,
            amount=AlgoAmount.from_micro_algo(0),
            note=f"tick-{new_offset}".encode(),
        )
    )


def _new_funded_account(algorand: AlgorandClient, algo: int = 20) -> SigningAccount:
    acct = algorand.account.random()
    dispenser = algorand.account.localnet_dispenser()
    algorand.send.payment(
        PaymentParams(
            sender=dispenser.address,
            receiver=acct.address,
            amount=AlgoAmount.from_algo(algo),
        )
    )
    return acct


def _deploy_and_reserve(
    algorand: AlgorandClient,
    landlord: SigningAccount,
    tenant: SigningAccount,
    arbiter: SigningAccount,
    deposit: int = DEPOSIT,
    lease_offset: int = 60,
) -> tuple[FianzaEscrowClient, int]:
    now = _latest_timestamp(algorand)
    lease_end = now + lease_offset
    factory = FianzaEscrowFactory(
        algorand=algorand,
        default_sender=landlord.address,
        default_signer=landlord.signer,
    )
    client, _ = factory.send.create.create_agreement(
        args=CreateAgreementArgs(
            tenant=tenant.address,
            arbiter=arbiter.address,
            deposit_amount=deposit,
            lease_end=lease_end,
        )
    )
    algorand.send.payment(
        PaymentParams(
            sender=landlord.address,
            receiver=client.app_address,
            amount=AlgoAmount.from_micro_algo(RESERVE),
        )
    )
    return client, lease_end


def _fund_escrow(
    algorand: AlgorandClient,
    client: FianzaEscrowClient,
    tenant: SigningAccount,
    deposit: int = DEPOSIT,
) -> None:
    pay = algorand.create_transaction.payment(
        PaymentParams(
            sender=tenant.address,
            receiver=client.app_address,
            amount=AlgoAmount.from_micro_algo(deposit),
        )
    )
    client.send.fund_deposit(
        args=FundDepositArgs(payment=TransactionWithSigner(txn=pay, signer=tenant.signer)),
        params=CommonAppCallParams(sender=tenant.address, signer=tenant.signer),
    )


def test_localnet_release_full_and_delete_returns_reserve() -> None:
    algorand = _get_localnet_algorand()
    landlord = _new_funded_account(algorand)
    tenant = _new_funded_account(algorand)
    arbiter = _new_funded_account(algorand)

    client, _ = _deploy_and_reserve(algorand, landlord, tenant, arbiter)
    _fund_escrow(algorand, client, tenant)

    tenant_before = algorand.account.get_information(tenant.address).amount.micro_algo
    client.send.release_full(
        params=CommonAppCallParams(
            sender=landlord.address,
            signer=landlord.signer,
            extra_fee=AlgoAmount.from_micro_algo(1000),
        )
    )
    tenant_after = algorand.account.get_information(tenant.address).amount.micro_algo
    assert tenant_after - tenant_before == DEPOSIT

    app_bal = algorand.account.get_information(client.app_address).amount.micro_algo
    assert app_bal == RESERVE

    landlord_before = algorand.account.get_information(landlord.address).amount.micro_algo
    client.send.delete.bare(
        params=CommonAppCallParams(
            sender=landlord.address,
            signer=landlord.signer,
            extra_fee=AlgoAmount.from_micro_algo(1000),
        )
    )
    landlord_after = algorand.account.get_information(landlord.address).amount.micro_algo
    assert landlord_after > landlord_before


def test_localnet_wrong_payment_rejected() -> None:
    algorand = _get_localnet_algorand()
    landlord = _new_funded_account(algorand)
    tenant = _new_funded_account(algorand)
    arbiter = _new_funded_account(algorand)

    client, _ = _deploy_and_reserve(algorand, landlord, tenant, arbiter)

    bad_pay = algorand.create_transaction.payment(
        PaymentParams(
            sender=tenant.address,
            receiver=landlord.address,
            amount=AlgoAmount.from_micro_algo(DEPOSIT),
        )
    )
    with pytest.raises(Exception):
        client.send.fund_deposit(
            args=FundDepositArgs(payment=TransactionWithSigner(txn=bad_pay, signer=tenant.signer)),
            params=CommonAppCallParams(sender=tenant.address, signer=tenant.signer),
        )

    short_pay = algorand.create_transaction.payment(
        PaymentParams(
            sender=tenant.address,
            receiver=client.app_address,
            amount=AlgoAmount.from_micro_algo(DEPOSIT - 1),
        )
    )
    with pytest.raises(Exception):
        client.send.fund_deposit(
            args=FundDepositArgs(payment=TransactionWithSigner(txn=short_pay, signer=tenant.signer)),
            params=CommonAppCallParams(sender=tenant.address, signer=tenant.signer),
        )


def test_localnet_propose_and_accept_partial_settlement() -> None:
    algorand = _get_localnet_algorand()
    landlord = _new_funded_account(algorand)
    tenant = _new_funded_account(algorand)
    arbiter = _new_funded_account(algorand)

    client, _ = _deploy_and_reserve(algorand, landlord, tenant, arbiter, lease_offset=10)
    _fund_escrow(algorand, client, tenant)
    _advance_time(algorand, 20)

    client.send.propose_settlement(
        args=ProposeSettlementArgs(deduction=1_500_000, evidence_hash=HASH_A),
        params=CommonAppCallParams(sender=landlord.address, signer=landlord.signer),
    )
    client.send.accept_settlement(
        params=CommonAppCallParams(
            sender=tenant.address,
            signer=tenant.signer,
            extra_fee=AlgoAmount.from_micro_algo(2000),
        )
    )
    assert client.send.get_status().abi_return == 5  # PARTIALLY_REFUNDED


def test_localnet_dispute_and_arbiter_resolve() -> None:
    algorand = _get_localnet_algorand()
    landlord = _new_funded_account(algorand)
    tenant = _new_funded_account(algorand)
    arbiter = _new_funded_account(algorand)

    client, _ = _deploy_and_reserve(algorand, landlord, tenant, arbiter, lease_offset=10)
    _fund_escrow(algorand, client, tenant)
    _advance_time(algorand, 20)

    client.send.propose_settlement(
        args=ProposeSettlementArgs(deduction=2_000_000, evidence_hash=HASH_A),
        params=CommonAppCallParams(sender=landlord.address, signer=landlord.signer),
    )
    client.send.dispute_settlement(
        args=DisputeSettlementArgs(evidence_hash=HASH_B),
        params=CommonAppCallParams(sender=tenant.address, signer=tenant.signer),
    )
    client.send.arbiter_resolve(
        args=ArbiterResolveArgs(tenant_amount=3_000_000),
        params=CommonAppCallParams(
            sender=arbiter.address,
            signer=arbiter.signer,
            extra_fee=AlgoAmount.from_micro_algo(2000),
        ),
    )
    assert client.send.get_status().abi_return == 6  # RESOLVED


def test_localnet_claim_unanswered_and_claim_after_grace_and_stalled() -> None:
    algorand = _get_localnet_algorand()
    landlord = _new_funded_account(algorand)
    tenant = _new_funded_account(algorand)
    arbiter = _new_funded_account(algorand)

    # claim_unanswered
    c1, _ = _deploy_and_reserve(algorand, landlord, tenant, arbiter, lease_offset=10)
    _fund_escrow(algorand, c1, tenant)
    _advance_time(algorand, 20)
    c1.send.propose_settlement(
        args=ProposeSettlementArgs(deduction=1_000_000, evidence_hash=HASH_A),
        params=CommonAppCallParams(sender=landlord.address, signer=landlord.signer),
    )
    _advance_time(algorand, SETTLEMENT_WINDOW + 10)
    c1.send.claim_unanswered(
        params=CommonAppCallParams(
            sender=landlord.address,
            signer=landlord.signer,
            extra_fee=AlgoAmount.from_micro_algo(2000),
        )
    )
    assert c1.send.get_status().abi_return == 7  # CLAIMED

    # claim_after_grace
    c2, _ = _deploy_and_reserve(algorand, landlord, tenant, arbiter, lease_offset=10)
    _fund_escrow(algorand, c2, tenant)
    _advance_time(algorand, GRACE_WINDOW + 20)
    c2.send.claim_after_grace(
        params=CommonAppCallParams(
            sender=tenant.address,
            signer=tenant.signer,
            extra_fee=AlgoAmount.from_micro_algo(1000),
        )
    )
    assert c2.send.get_status().abi_return == 7  # CLAIMED

    # stalled dispute
    c3, _ = _deploy_and_reserve(algorand, landlord, tenant, arbiter, lease_offset=10)
    _fund_escrow(algorand, c3, tenant)
    _advance_time(algorand, 20)
    c3.send.propose_settlement(
        args=ProposeSettlementArgs(deduction=2_000_000, evidence_hash=HASH_A),
        params=CommonAppCallParams(sender=landlord.address, signer=landlord.signer),
    )
    c3.send.dispute_settlement(
        args=DisputeSettlementArgs(evidence_hash=HASH_B),
        params=CommonAppCallParams(sender=tenant.address, signer=tenant.signer),
    )
    _advance_time(algorand, DISPUTE_WINDOW + 10)
    c3.send.resolve_stalled_dispute(
        params=CommonAppCallParams(
            sender=arbiter.address,
            signer=arbiter.signer,
            extra_fee=AlgoAmount.from_micro_algo(2000),
        )
    )
    assert c3.send.get_status().abi_return == 6  # RESOLVED
