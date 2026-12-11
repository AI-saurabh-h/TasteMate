import pytest

from phase02_pair import FixtureStages, run_turn
from sarvam_voice_smoke import validated_reply


@pytest.mark.parametrize("graph", [False, True])
def test_same_fixture_stages_validate_before_speech(graph: bool) -> None:
    calls: list[str] = []

    def capture() -> str:
        calls.append("capture")
        return "vegetable-biryani"

    def resolve(dish_id: str) -> str:
        calls.append("resolve")
        return validated_reply(dish_id)

    def speak(reply: str) -> bytes:
        calls.append("speak")
        assert reply == "Vegetable biryani is on the sample menu for 240 rupees."
        return b"sample"

    result = run_turn(FixtureStages(capture, resolve, speak), graph=graph)
    assert calls == ["capture", "resolve", "speak"]
    assert result.audio == b"sample"
    assert set(result.stage_ms) == {"capture", "resolve_and_validate", "release"}
    assert result.total_ms >= sum(result.stage_ms.values())


@pytest.mark.parametrize("graph", [False, True])
def test_unknown_dish_never_reaches_speech(graph: bool) -> None:
    def speak(_reply: str) -> bytes:
        pytest.fail("Unvalidated output reached speech")

    stages = FixtureStages(lambda: "unknown-dish", validated_reply, speak)
    with pytest.raises(ValueError, match="approved sample menu"):
        run_turn(stages, graph=graph)
