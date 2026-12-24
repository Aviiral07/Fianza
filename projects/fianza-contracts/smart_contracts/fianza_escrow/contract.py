from typing import TypeAlias, Literal

from algopy import (
    Account,
    ARC4Contract,
    Bytes,
    Global,
    GlobalState,
    Txn,
    UInt64,
    arc4,
    gtxn,
    itxn,
)

CREATED = 0
FUNDED = 1
SETTLEMENT_PENDING = 2
DISPUTED = 3
RELEASED = 4
PARTIALLY_REFUNDED = 5
RESOLVED = 6
CLAIMED = 7
CANCELLED = 8

SETTLEMENT_WINDOW_SECONDS = 14 * 24 * 60 * 60
DISPUTE_WINDOW_SECONDS = 30 * 24 * 60 * 60
GRACE_SECONDS = 30 * 24 * 60 * 60

Bytes32: TypeAlias = arc4.StaticArray[arc4.Byte, Literal[32]]


class MoveInHashStored(arc4.Struct):
    sender: arc4.Address
    evidence_hash: Bytes32


class SettlementProposed(arc4.Struct):
    deduction: arc4.UInt64
    deadline: arc4.UInt64
    evidence_hash: Bytes32


class SettlementDisputed(arc4.Struct):
    deadline: arc4.UInt64
    evidence_hash: Bytes32


class StateSummary(arc4.Struct):
    status: arc4.UInt64
    landlord: arc4.Address
    tenant: arc4.Address
    arbiter: arc4.Address
    deposit_amount: arc4.UInt64
    funded_amount: arc4.UInt64
    lease_end: arc4.UInt64
    deduction: arc4.UInt64
    deadline: arc4.UInt64


class FianzaEscrow(ARC4Contract):
    """Immutable single-escrow rental deposit contract (amounts in microALGO)."""

    def __init__(self) -> None:
        self.status = GlobalState(UInt64)
        self.landlord = GlobalState(Account)
        self.tenant = GlobalState(Account)
        self.arbiter = GlobalState(Account)
        self.deposit_amount = GlobalState(UInt64)
        self.funded_amount = GlobalState(UInt64)
        self.lease_end = GlobalState(UInt64)
        self.deduction = GlobalState(UInt64)
        self.deadline = GlobalState(UInt64)
        self.move_in_hash = GlobalState(Bytes)
        self.landlord_evidence_hash = GlobalState(Bytes)
        self.tenant_evidence_hash = GlobalState(Bytes)

    @arc4.abimethod(create="require")
    def create_agreement(
        self,
        tenant: Account,
        arbiter: Account,
        deposit_amount: UInt64,
        lease_end: UInt64,
    ) -> None:
        landlord = Txn.sender
        assert tenant != Global.zero_address, "Tenant cannot be zero address"
        assert arbiter != Global.zero_address, "Arbiter cannot be zero address"
        assert tenant != landlord, "Tenant must differ from landlord"
        assert arbiter != landlord, "Arbiter must differ from landlord"
        assert arbiter != tenant, "Arbiter must differ from tenant"
        assert deposit_amount > UInt64(0), "Deposit amount must be positive"
        assert lease_end > Global.latest_timestamp, "Lease end must be in the future"

        self.landlord.value = landlord
        self.tenant.value = tenant
        self.arbiter.value = arbiter
        self.deposit_amount.value = deposit_amount
        self.funded_amount.value = UInt64(0)
        self.lease_end.value = lease_end
        self.deduction.value = UInt64(0)
        self.deadline.value = UInt64(0)
        self.status.value = UInt64(CREATED)

    @arc4.abimethod
    def fund_deposit(self, payment: gtxn.PaymentTransaction) -> None:
        assert self.status.value == UInt64(CREATED), "Escrow is not in CREATED state"
        assert Txn.sender == self.tenant.value, "Only tenant can fund deposit"
        assert (
            payment.group_index + UInt64(1) == Txn.group_index
        ), "Payment must immediately precede app call"
        assert payment.sender == self.tenant.value, "Payment sender must be tenant"
        assert (
            payment.receiver == Global.current_application_address
        ), "Payment receiver must be app address"
        assert payment.amount == self.deposit_amount.value, "Payment must match deposit_amount"
        assert payment.close_remainder_to == Global.zero_address, "close_remainder_to must be zero"
        assert payment.rekey_to == Global.zero_address, "rekey_to must be zero"

        app = Global.current_application_address
        assert (
            app.balance >= app.min_balance + payment.amount
        ), "Fund minimum balance reserve first"

        self.funded_amount.value = self.deposit_amount.value
        self.status.value = UInt64(FUNDED)

    @arc4.abimethod
    def cancel_unfunded(self) -> None:
        assert self.status.value == UInt64(CREATED), "Escrow is not in CREATED state"
        assert Txn.sender == self.landlord.value, "Only landlord can cancel unfunded escrow"
        self.status.value = UInt64(CANCELLED)

    @arc4.baremethod(allow_actions=["DeleteApplication"])
    def delete_application(self) -> None:
        assert Txn.sender == self.landlord.value, "Only landlord can delete escrow"
        s = self.status.value
        assert (
            s == UInt64(CANCELLED)
            or s == UInt64(RELEASED)
            or s == UInt64(PARTIALLY_REFUNDED)
            or s == UInt64(RESOLVED)
            or s == UInt64(CLAIMED)
        ), "Escrow cannot be deleted in current state"
        itxn.Payment(
            receiver=self.landlord.value,
            amount=UInt64(0),
            close_remainder_to=self.landlord.value,
            fee=0,
        ).submit()

    @arc4.abimethod
    def store_move_in_hash(self, evidence_hash: Bytes32) -> None:
        assert self.status.value == UInt64(FUNDED), "Escrow must be FUNDED"
        assert (
            Txn.sender == self.tenant.value or Txn.sender == self.landlord.value
        ), "Only tenant or landlord can store move-in hash"
        existing_hash, exists = self.move_in_hash.maybe()
        assert not exists, "Move-in hash already stored"

        self.move_in_hash.value = evidence_hash.bytes
        arc4.emit(MoveInHashStored(arc4.Address(Txn.sender), evidence_hash))

    @arc4.abimethod
    def release_full(self) -> None:
        assert self.status.value == UInt64(FUNDED), "Escrow must be FUNDED"
        assert Txn.sender == self.landlord.value, "Only landlord can release deposit"

        amount = self.funded_amount.value
        self.funded_amount.value = UInt64(0)
        self.status.value = UInt64(RELEASED)
        self._pay(self.tenant.value, amount)

    @arc4.abimethod
    def propose_settlement(self, deduction: UInt64, evidence_hash: Bytes32) -> None:
        assert self.status.value == UInt64(FUNDED), "Escrow must be FUNDED"
        assert Txn.sender == self.landlord.value, "Only landlord can propose settlement"
        assert Global.latest_timestamp >= self.lease_end.value, "Lease has not ended"
        assert deduction <= self.funded_amount.value, "Deduction exceeds funded amount"

        deadline = Global.latest_timestamp + UInt64(SETTLEMENT_WINDOW_SECONDS)
        self.deduction.value = deduction
        self.landlord_evidence_hash.value = evidence_hash.bytes
        self.deadline.value = deadline
        self.status.value = UInt64(SETTLEMENT_PENDING)
        arc4.emit(SettlementProposed(arc4.UInt64(deduction), arc4.UInt64(deadline), evidence_hash))

    @arc4.abimethod
    def accept_settlement(self) -> None:
        assert self.status.value == UInt64(SETTLEMENT_PENDING), "No pending settlement"
        assert Txn.sender == self.tenant.value, "Only tenant can accept settlement"

        amount = self.funded_amount.value
        deduction = self.deduction.value
        refund = amount - deduction

        self.funded_amount.value = UInt64(0)
        if deduction == UInt64(0):
            self.status.value = UInt64(RELEASED)
        else:
            self.status.value = UInt64(PARTIALLY_REFUNDED)

        self._pay(self.landlord.value, deduction)
        self._pay(self.tenant.value, refund)

    @arc4.abimethod
    def dispute_settlement(self, evidence_hash: Bytes32) -> None:
        assert self.status.value == UInt64(SETTLEMENT_PENDING), "No pending settlement"
        assert Txn.sender == self.tenant.value, "Only tenant can dispute settlement"
        assert Global.latest_timestamp <= self.deadline.value, "Settlement response deadline passed"

        deadline = Global.latest_timestamp + UInt64(DISPUTE_WINDOW_SECONDS)
        self.tenant_evidence_hash.value = evidence_hash.bytes
        self.deadline.value = deadline
        self.status.value = UInt64(DISPUTED)
        arc4.emit(SettlementDisputed(arc4.UInt64(deadline), evidence_hash))

    @arc4.abimethod
    def claim_unanswered(self) -> None:
        assert self.status.value == UInt64(SETTLEMENT_PENDING), "No pending settlement"
        assert Txn.sender == self.landlord.value, "Only landlord can claim unanswered settlement"
        assert Global.latest_timestamp > self.deadline.value, "Settlement response window still open"

        amount = self.funded_amount.value
        deduction = self.deduction.value
        refund = amount - deduction

        self.funded_amount.value = UInt64(0)
        self.status.value = UInt64(CLAIMED)

        self._pay(self.landlord.value, deduction)
        self._pay(self.tenant.value, refund)

    @arc4.abimethod
    def claim_after_grace(self) -> None:
        assert self.status.value == UInt64(FUNDED), "Escrow must be FUNDED"
        assert Txn.sender == self.tenant.value, "Only tenant can claim after grace"
        assert (
            Global.latest_timestamp >= self.lease_end.value + UInt64(GRACE_SECONDS)
        ), "Grace period has not elapsed"

        amount = self.funded_amount.value
        self.funded_amount.value = UInt64(0)
        self.status.value = UInt64(CLAIMED)
        self._pay(self.tenant.value, amount)

    @arc4.abimethod
    def arbiter_resolve(self, tenant_amount: UInt64) -> None:
        assert self.status.value == UInt64(DISPUTED), "Escrow is not DISPUTED"
        assert Txn.sender == self.arbiter.value, "Only arbiter can resolve dispute"

        amount = self.funded_amount.value
        assert tenant_amount <= amount, "Tenant amount exceeds funded amount"
        landlord_amount = amount - tenant_amount

        self.funded_amount.value = UInt64(0)
        self.status.value = UInt64(RESOLVED)

        self._pay(self.tenant.value, tenant_amount)
        self._pay(self.landlord.value, landlord_amount)

    @arc4.abimethod
    def resolve_stalled_dispute(self) -> None:
        assert self.status.value == UInt64(DISPUTED), "Escrow is not DISPUTED"
        assert Global.latest_timestamp > self.deadline.value, "Dispute resolution window still open"

        amount = self.funded_amount.value
        tenant_amount = amount // UInt64(2)
        landlord_amount = amount - tenant_amount

        self.funded_amount.value = UInt64(0)
        self.status.value = UInt64(RESOLVED)

        self._pay(self.tenant.value, tenant_amount)
        self._pay(self.landlord.value, landlord_amount)

    @arc4.abimethod(readonly=True)
    def get_status(self) -> UInt64:
        return self.status.value

    @arc4.abimethod(readonly=True)
    def get_state_summary(self) -> StateSummary:
        return StateSummary(
            status=arc4.UInt64(self.status.value),
            landlord=arc4.Address(self.landlord.value),
            tenant=arc4.Address(self.tenant.value),
            arbiter=arc4.Address(self.arbiter.value),
            deposit_amount=arc4.UInt64(self.deposit_amount.value),
            funded_amount=arc4.UInt64(self.funded_amount.value),
            lease_end=arc4.UInt64(self.lease_end.value),
            deduction=arc4.UInt64(self.deduction.value),
            deadline=arc4.UInt64(self.deadline.value),
        )

    def _pay(self, receiver: Account, amount: UInt64) -> None:
        if amount > UInt64(0):
            itxn.Payment(receiver=receiver, amount=amount, fee=0).submit()
