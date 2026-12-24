from collections.abc import Iterator
import pytest
from algopy import Account, OnCompleteAction, UInt64, arc4
from algopy_testing import AlgopyTestContext, algopy_testing_context

from smart_contracts.fianza_escrow.contract import (
    CANCELLED,
    CLAIMED,
    CREATED,
    DISPUTE_WINDOW_SECONDS,
    DISPUTED,
    FUNDED,
    GRACE_SECONDS,
    PARTIALLY_REFUNDED,
    RELEASED,
    RESOLVED,
    SETTLEMENT_PENDING,
    SETTLEMENT_WINDOW_SECONDS,
    Bytes32,
    FianzaEscrow,
)

DEPOSIT = 5_000_000
NOW = 1_700_000_000
LEASE_END = NOW + 30 * 24 * 60 * 60
RESERVE = 100_000


def _hash32(fill: int) -> Bytes32:
    return Bytes32(*[arc4.Byte(fill) for _ in range(32)])


@pytest.fixture()
def ctx() -> Iterator[AlgopyTestContext]:
    with algopy_testing_context() as context:
        context.ledger.patch_global_fields(latest_timestamp=NOW)
        yield context


def _setup_roles(ctx: AlgopyTestContext) -> tuple[Account, Account, Account, Account]:
    landlord = ctx.any.account(opted_apps=[])
    tenant = ctx.any.account(opted_apps=[])
    arbiter = ctx.any.account(opted_apps=[])
    stranger = ctx.any.account(opted_apps=[])
    return landlord, tenant, arbiter, stranger


def _create_contract(
    ctx: AlgopyTestContext,
    landlord: Account,
    tenant: Account,
    arbiter: Account,
    deposit: int = DEPOSIT,
    lease_end: int = LEASE_END,
) -> FianzaEscrow:
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        contract = FianzaEscrow()
        contract.create_agreement(tenant, arbiter, UInt64(deposit), UInt64(lease_end))
    return contract


def _fund_contract(
    ctx: AlgopyTestContext,
    contract: FianzaEscrow,
    tenant: Account,
    deposit: int = DEPOSIT,
    fund_reserve: bool = True,
) -> Account:
    app = ctx.ledger.get_app(contract)
    app_acc = app.address
    if fund_reserve:
        ctx.ledger.update_account(
            app_acc, balance=RESERVE + deposit, min_balance=RESERVE
        )
    else:
        ctx.ledger.update_account(app_acc, balance=deposit, min_balance=RESERVE)

    pay = ctx.any.txn.payment(
        sender=tenant,
        receiver=app_acc,
        amount=deposit,
    )
    app_call = ctx.any.txn.application_call(sender=tenant, app_id=app)
    with ctx.txn.create_group([pay, app_call], active_txn_index=1):
        contract.fund_deposit(pay)
    return app_acc


# ------------------------------------------------------------------ creation
def test_create_agreement_success(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    assert c.get_status() == CREATED
    summary = c.get_state_summary()
    assert summary.status == CREATED
    assert summary.landlord == arc4.Address(landlord)
    assert summary.tenant == arc4.Address(tenant)
    assert summary.arbiter == arc4.Address(arbiter)
    assert summary.deposit_amount == DEPOSIT
    assert summary.funded_amount == 0
    assert summary.lease_end == LEASE_END


@pytest.mark.parametrize(
    "case",
    [
        "tenant_eq_landlord",
        "arbiter_eq_landlord",
        "arbiter_eq_tenant",
        "zero_deposit",
        "past_lease_end",
        "zero_tenant",
        "zero_arbiter",
    ],
)
def test_create_agreement_failures(ctx: AlgopyTestContext, case: str) -> None:
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    t, a, dep, le = tenant, arbiter, DEPOSIT, LEASE_END
    if case == "tenant_eq_landlord":
        t = landlord
    elif case == "arbiter_eq_landlord":
        a = landlord
    elif case == "arbiter_eq_tenant":
        a = tenant
    elif case == "zero_deposit":
        dep = 0
    elif case == "past_lease_end":
        le = NOW
    elif case == "zero_tenant":
        t = Account()
    elif case == "zero_arbiter":
        a = Account()

    with pytest.raises(AssertionError):
        _create_contract(ctx, landlord, t, a, deposit=dep, lease_end=le)


# ------------------------------------------------------------------- funding
def test_fund_deposit_success(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    _fund_contract(ctx, c, tenant)
    assert c.get_status() == FUNDED
    assert c.get_state_summary().funded_amount == DEPOSIT


def test_fund_deposit_fails_without_reserve(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    with pytest.raises(AssertionError, match="reserve"):
        _fund_contract(ctx, c, tenant, fund_reserve=False)


def test_fund_deposit_fails_wrong_caller_and_payment_checks(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, stranger = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    app = ctx.ledger.get_app(c)
    app_acc = app.address
    ctx.ledger.update_account(app_acc, balance=RESERVE + DEPOSIT, min_balance=RESERVE)

    # Wrong app caller (landlord)
    pay = ctx.any.txn.payment(sender=tenant, receiver=app_acc, amount=DEPOSIT)
    call = ctx.any.txn.application_call(sender=landlord, app_id=app)
    with ctx.txn.create_group([pay, call], active_txn_index=1), pytest.raises(AssertionError):
        c.fund_deposit(pay)

    # Wrong payment sender (stranger)
    pay = ctx.any.txn.payment(sender=stranger, receiver=app_acc, amount=DEPOSIT)
    call = ctx.any.txn.application_call(sender=tenant, app_id=app)
    with ctx.txn.create_group([pay, call], active_txn_index=1), pytest.raises(AssertionError):
        c.fund_deposit(pay)

    # Wrong receiver (landlord)
    pay = ctx.any.txn.payment(sender=tenant, receiver=landlord, amount=DEPOSIT)
    call = ctx.any.txn.application_call(sender=tenant, app_id=app)
    with ctx.txn.create_group([pay, call], active_txn_index=1), pytest.raises(AssertionError):
        c.fund_deposit(pay)

    # Wrong amount
    pay = ctx.any.txn.payment(sender=tenant, receiver=app_acc, amount=DEPOSIT - 1)
    call = ctx.any.txn.application_call(sender=tenant, app_id=app)
    with ctx.txn.create_group([pay, call], active_txn_index=1), pytest.raises(AssertionError):
        c.fund_deposit(pay)

    # close_remainder_to set
    pay = ctx.any.txn.payment(
        sender=tenant, receiver=app_acc, amount=DEPOSIT, close_remainder_to=stranger
    )
    call = ctx.any.txn.application_call(sender=tenant, app_id=app)
    with ctx.txn.create_group([pay, call], active_txn_index=1), pytest.raises(AssertionError):
        c.fund_deposit(pay)

    # rekey_to set
    pay = ctx.any.txn.payment(
        sender=tenant, receiver=app_acc, amount=DEPOSIT, rekey_to=stranger
    )
    call = ctx.any.txn.application_call(sender=tenant, app_id=app)
    with ctx.txn.create_group([pay, call], active_txn_index=1), pytest.raises(AssertionError):
        c.fund_deposit(pay)

    # Payment not immediately preceding app call (index 0 vs 2)
    pay = ctx.any.txn.payment(sender=tenant, receiver=app_acc, amount=DEPOSIT)
    spacer = ctx.any.txn.payment(sender=tenant, receiver=tenant, amount=0)
    call = ctx.any.txn.application_call(sender=tenant, app_id=app)
    with ctx.txn.create_group([pay, spacer, call], active_txn_index=2), pytest.raises(AssertionError):
        c.fund_deposit(pay)


def test_double_fund_fails(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    _fund_contract(ctx, c, tenant)
    with pytest.raises(AssertionError, match="CREATED"):
        _fund_contract(ctx, c, tenant)


# ------------------------------------------------------------ move-in hash
def test_store_move_in_hash_write_once_and_auth(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, stranger = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    h1 = _hash32(0xAA)

    # Fails before FUNDED
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}), pytest.raises(AssertionError):
        c.store_move_in_hash(h1)

    _fund_contract(ctx, c, tenant)

    # Stranger fails
    with ctx.txn.create_group(active_txn_overrides={"sender": stranger}), pytest.raises(AssertionError):
        c.store_move_in_hash(h1)

    # Tenant succeeds
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}):
        c.store_move_in_hash(h1)

    # Second write fails (even by landlord)
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}), pytest.raises(AssertionError):
        c.store_move_in_hash(_hash32(0xBB))


# ------------------------------------------------------------ release_full
def test_release_full_exact_balance_and_double_call(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, stranger = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    app_acc = _fund_contract(ctx, c, tenant)

    # Non-landlord fails
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}), pytest.raises(AssertionError):
        c.release_full()
    with ctx.txn.create_group(active_txn_overrides={"sender": stranger}), pytest.raises(AssertionError):
        c.release_full()

    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c.release_full()
    itxn_pay = ctx.txn.last_group.itxn_groups[0][0]
    assert itxn_pay.receiver == tenant
    assert itxn_pay.amount == DEPOSIT
    assert itxn_pay.fee == 0

    assert c.get_status() == RELEASED
    assert c.get_state_summary().funded_amount == 0
    assert app_acc.balance - itxn_pay.amount == RESERVE

    # Double call fails
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}), pytest.raises(AssertionError):
        c.release_full()


# ------------------------------------------------------- settlement lifecycle
def test_propose_and_accept_partial_settlement(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    app_acc = _fund_contract(ctx, c, tenant)

    # Too early before lease_end
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}), pytest.raises(AssertionError):
        c.propose_settlement(UInt64(1_000_000), _hash32(1))

    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END)

    # Deduction > funded_amount fails
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}), pytest.raises(AssertionError):
        c.propose_settlement(UInt64(DEPOSIT + 1), _hash32(1))

    # Non-landlord fails
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}), pytest.raises(AssertionError):
        c.propose_settlement(UInt64(1_000_000), _hash32(1))

    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c.propose_settlement(UInt64(1_500_000), _hash32(1))
    assert c.get_status() == SETTLEMENT_PENDING

    # Non-tenant cannot accept
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}), pytest.raises(AssertionError):
        c.accept_settlement()

    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}):
        c.accept_settlement()
    itxns = [g[0] for g in ctx.txn.last_group.itxn_groups]
    assert len(itxns) == 2
    assert itxns[0].receiver == landlord and itxns[0].amount == 1_500_000 and itxns[0].fee == 0
    assert itxns[1].receiver == tenant and itxns[1].amount == 3_500_000 and itxns[1].fee == 0

    assert c.get_status() == PARTIALLY_REFUNDED
    assert c.get_state_summary().funded_amount == 0
    assert app_acc.balance - sum(t.amount for t in itxns) == RESERVE

    # Double accept fails
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}), pytest.raises(AssertionError):
        c.accept_settlement()


def test_accept_zero_deduction_settlement_skips_zero_itxn(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    _fund_contract(ctx, c, tenant)
    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END)

    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c.propose_settlement(UInt64(0), _hash32(2))

    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}):
        c.accept_settlement()
    itxns = [g[0] for g in ctx.txn.last_group.itxn_groups]
    assert len(itxns) == 1
    assert itxns[0].receiver == tenant and itxns[0].amount == DEPOSIT and itxns[0].fee == 0

    assert c.get_status() == RELEASED


def test_claim_unanswered_timeout(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    _fund_contract(ctx, c, tenant)
    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END)

    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c.propose_settlement(UInt64(DEPOSIT), _hash32(3))

    # Fails before deadline
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}), pytest.raises(AssertionError):
        c.claim_unanswered()

    # Warp past 7-day settlement window
    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END + SETTLEMENT_WINDOW_SECONDS + 1)

    # Tenant cannot dispute after deadline
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}), pytest.raises(AssertionError):
        c.dispute_settlement(_hash32(4))

    # Landlord claims full deduction (zero tenant payment skipped)
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c.claim_unanswered()
    itxns = [g[0] for g in ctx.txn.last_group.itxn_groups]
    assert len(itxns) == 1
    assert itxns[0].receiver == landlord and itxns[0].amount == DEPOSIT and itxns[0].fee == 0

    assert c.get_status() == CLAIMED


def test_claim_after_grace(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    _fund_contract(ctx, c, tenant)

    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END + GRACE_SECONDS - 1)
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}), pytest.raises(AssertionError):
        c.claim_after_grace()

    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END + GRACE_SECONDS)
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}), pytest.raises(AssertionError):
        c.claim_after_grace()

    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}):
        c.claim_after_grace()
    itxns = [g[0] for g in ctx.txn.last_group.itxn_groups]
    assert len(itxns) == 1
    assert itxns[0].receiver == tenant and itxns[0].amount == DEPOSIT

    assert c.get_status() == CLAIMED


# ------------------------------------------------------------------- disputes
def test_dispute_and_arbiter_resolve(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, stranger = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    app_acc = _fund_contract(ctx, c, tenant)
    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END)

    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c.propose_settlement(UInt64(2_000_000), _hash32(5))

    # Non-tenant cannot dispute
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}), pytest.raises(AssertionError):
        c.dispute_settlement(_hash32(6))

    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}):
        c.dispute_settlement(_hash32(6))
    assert c.get_status() == DISPUTED

    # Non-arbiter cannot resolve
    with ctx.txn.create_group(active_txn_overrides={"sender": stranger}), pytest.raises(AssertionError):
        c.arbiter_resolve(UInt64(3_000_000))

    # Over-amount fails
    with ctx.txn.create_group(active_txn_overrides={"sender": arbiter}), pytest.raises(AssertionError):
        c.arbiter_resolve(UInt64(DEPOSIT + 1))

    with ctx.txn.create_group(active_txn_overrides={"sender": arbiter}):
        c.arbiter_resolve(UInt64(3_000_000))
    itxns = [g[0] for g in ctx.txn.last_group.itxn_groups]
    assert len(itxns) == 2
    assert itxns[0].receiver == tenant and itxns[0].amount == 3_000_000 and itxns[0].fee == 0
    assert itxns[1].receiver == landlord and itxns[1].amount == 2_000_000 and itxns[1].fee == 0

    assert c.get_status() == RESOLVED
    assert c.get_state_summary().funded_amount == 0
    assert app_acc.balance - sum(t.amount for t in itxns) == RESERVE

    # Double resolve fails
    with ctx.txn.create_group(active_txn_overrides={"sender": arbiter}), pytest.raises(AssertionError):
        c.arbiter_resolve(UInt64(0))


def test_resolve_stalled_dispute_odd_split(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, stranger = _setup_roles(ctx)
    odd_deposit = 1_000_001
    c = _create_contract(ctx, landlord, tenant, arbiter, deposit=odd_deposit)
    _fund_contract(ctx, c, tenant, deposit=odd_deposit)
    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END)

    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c.propose_settlement(UInt64(500_000), _hash32(7))
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}):
        c.dispute_settlement(_hash32(8))

    # Fails before 30-day dispute deadline
    with ctx.txn.create_group(active_txn_overrides={"sender": stranger}), pytest.raises(AssertionError):
        c.resolve_stalled_dispute()

    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END + DISPUTE_WINDOW_SECONDS + 1)

    with ctx.txn.create_group(active_txn_overrides={"sender": stranger}):
        c.resolve_stalled_dispute()
    itxns = [g[0] for g in ctx.txn.last_group.itxn_groups]
    assert len(itxns) == 2
    assert itxns[0].receiver == tenant and itxns[0].amount == 500_000 and itxns[0].fee == 0
    assert itxns[1].receiver == landlord and itxns[1].amount == 500_001 and itxns[1].fee == 0

    assert c.get_status() == RESOLVED


# ---------------------------------------------------- cancel_unfunded / delete
def test_settlement_window_is_14_days() -> None:
    assert SETTLEMENT_WINDOW_SECONDS == 14 * 24 * 60 * 60


def _delete_call(ctx: AlgopyTestContext, contract: FianzaEscrow, sender: Account) -> None:
    app = ctx.ledger.get_app(contract)
    txn = ctx.any.txn.application_call(
        sender=sender,
        app_id=app,
        on_completion=OnCompleteAction.DeleteApplication,
    )
    with ctx.txn.create_group([txn], active_txn_index=0):
        contract.delete_application()


def test_cancel_unfunded_and_delete(ctx: AlgopyTestContext) -> None:
    landlord, tenant, arbiter, stranger = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)

    # Cannot delete while CREATED
    with pytest.raises(AssertionError):
        _delete_call(ctx, c, landlord)

    # Non-landlord cannot cancel
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}), pytest.raises(AssertionError):
        c.cancel_unfunded()
    with ctx.txn.create_group(active_txn_overrides={"sender": stranger}), pytest.raises(AssertionError):
        c.cancel_unfunded()

    # Landlord cancels unfunded escrow
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c.cancel_unfunded()
    assert c.get_status() == CANCELLED

    # Cannot fund after CANCELLED
    with pytest.raises(AssertionError, match="CREATED"):
        _fund_contract(ctx, c, tenant)

    # Non-landlord cannot delete
    with pytest.raises(AssertionError):
        _delete_call(ctx, c, tenant)

    # Landlord deletes CANCELLED escrow and closes remaining balance to landlord
    _delete_call(ctx, c, landlord)
    itxn_close = ctx.txn.last_group.itxn_groups[0][0]
    assert itxn_close.receiver == landlord
    assert itxn_close.amount == 0
    assert itxn_close.close_remainder_to == landlord
    assert itxn_close.fee == 0


def test_cancel_unfunded_fails_after_fund_and_delete_blocked_in_active_states(
    ctx: AlgopyTestContext,
) -> None:
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    c = _create_contract(ctx, landlord, tenant, arbiter)
    _fund_contract(ctx, c, tenant)

    # FUNDED: cancel_unfunded and delete blocked
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}), pytest.raises(AssertionError):
        c.cancel_unfunded()
    with pytest.raises(AssertionError):
        _delete_call(ctx, c, landlord)

    # SETTLEMENT_PENDING: delete blocked
    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END)
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c.propose_settlement(UInt64(1_000_000), _hash32(9))
    with pytest.raises(AssertionError):
        _delete_call(ctx, c, landlord)

    # DISPUTED: delete blocked
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}):
        c.dispute_settlement(_hash32(10))
    with pytest.raises(AssertionError):
        _delete_call(ctx, c, landlord)

    # RESOLVED: delete allowed
    with ctx.txn.create_group(active_txn_overrides={"sender": arbiter}):
        c.arbiter_resolve(UInt64(DEPOSIT // 2))
    _delete_call(ctx, c, landlord)
    itxn_close = ctx.txn.last_group.itxn_groups[0][0]
    assert itxn_close.close_remainder_to == landlord
    assert itxn_close.fee == 0


def test_delete_allowed_after_release_partial_and_claimed(ctx: AlgopyTestContext) -> None:
    # RELEASED
    landlord, tenant, arbiter, _ = _setup_roles(ctx)
    c1 = _create_contract(ctx, landlord, tenant, arbiter)
    _fund_contract(ctx, c1, tenant)
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c1.release_full()
    _delete_call(ctx, c1, landlord)

    # PARTIALLY_REFUNDED
    c2 = _create_contract(ctx, landlord, tenant, arbiter)
    _fund_contract(ctx, c2, tenant)
    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END)
    with ctx.txn.create_group(active_txn_overrides={"sender": landlord}):
        c2.propose_settlement(UInt64(500_000), _hash32(11))
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}):
        c2.accept_settlement()
    assert c2.get_status() == PARTIALLY_REFUNDED
    _delete_call(ctx, c2, landlord)

    # CLAIMED
    ctx.ledger.patch_global_fields(latest_timestamp=NOW)
    c3 = _create_contract(ctx, landlord, tenant, arbiter)
    _fund_contract(ctx, c3, tenant)
    ctx.ledger.patch_global_fields(latest_timestamp=LEASE_END + GRACE_SECONDS)
    with ctx.txn.create_group(active_txn_overrides={"sender": tenant}):
        c3.claim_after_grace()
    assert c3.get_status() == CLAIMED
    _delete_call(ctx, c3, landlord)
