import json
from pathlib import Path


def test_arc56_spec_has_no_update_and_only_bare_delete() -> None:
    spec_path = (
        Path(__file__).resolve().parents[1]
        / "smart_contracts"
        / "artifacts"
        / "fianza_escrow"
        / "FianzaEscrow.arc56.json"
    )
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    for method in spec["methods"]:
        call_actions = method.get("actions", {}).get("call", [])
        assert "UpdateApplication" not in call_actions
        assert "DeleteApplication" not in call_actions
        create_actions = method.get("actions", {}).get("create", [])
        assert "UpdateApplication" not in create_actions
        assert "DeleteApplication" not in create_actions

    bare_call = spec.get("bareActions", {}).get("call", [])
    assert "UpdateApplication" not in bare_call
    assert "DeleteApplication" in bare_call
