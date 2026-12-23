import logging
import os
from datetime import datetime, timedelta, timezone

import algokit_utils

logger = logging.getLogger(__name__)


def deploy() -> None:
    """Create a fresh immutable FianzaEscrow app (no update/replace)."""
    algorand = algokit_utils.AlgorandClient.from_environment()
    deployer = algorand.account.from_environment("DEPLOYER")

    from smart_contracts.artifacts.fianza_escrow.fianza_escrow_client import (
        CreateAgreementArgs,
        FianzaEscrowFactory,
    )

    tenant = os.environ["FIANZA_TENANT_ADDRESS"]
    arbiter = os.environ["FIANZA_ARBITER_ADDRESS"]
    deposit_amount = int(os.environ.get("FIANZA_DEPOSIT_MICROALGO", "1000000"))
    lease_end = int(
        os.environ.get(
            "FIANZA_LEASE_END_UNIX",
            str(int((datetime.now(timezone.utc) + timedelta(days=30)).timestamp())),
        )
    )

    factory = FianzaEscrowFactory(
        algorand=algorand,
        default_sender=deployer.address,
        default_signer=deployer.signer,
    )

    client, _ = factory.send.create.create_agreement(
        args=CreateAgreementArgs(
            tenant=tenant,
            arbiter=arbiter,
            deposit_amount=deposit_amount,
            lease_end=lease_end,
        )
    )

    logger.info(
        f"Fianza escrow created: App ID={client.app_id}, App Address={client.app_address}"
    )
