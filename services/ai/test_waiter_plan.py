from token_meter import TokenMeter
import json
from urllib.request import Request

import pytest

from test_text_turn import turn
from test_waiter import TOOLS, fetch, verify
from text_turn import MenuTools, configured_adapters, run_text_turn
from text_turn_models import Candidates, Intent, TurnMemory
from text_turn_providers import openai_adapter
from waiter_speech import synthesize


def test_openai_plan_is_bounded_and_does_not_store(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", " test-only-value\n")
    monkeypatch.setenv("TEXT_PROVIDER_MODE", "openai")

    def fake(req: Request, timeout: float) -> object:
        assert req.full_url == "https://api.openai.com/v1/responses"
        assert req.get_header("Authorization") == "Bearer test-only-value"
        assert isinstance(req.data, bytes)
        body = json.loads(req.data)
        assert body["store"] is False
        assert body["text"]["format"]["strict"] is True
        assert "idli" in body["input"]
        plan = dict(
            preferences=["quick"],
            texture=None,
            subject=[],
            suggestions=["idli"],
            detail=None,
            caution=False,
        )
        return {
            "output": [{"content": [{"type": "output_text", "text": json.dumps(plan)}]}]
        }

    monkeypatch.setattr("text_turn_providers.read_json", fake)
    adapter, _ = configured_adapters(mock_meter(monkeypatch))
    assert adapter
    reply = run_text_turn(turn("Recommend a dish"), TOOLS, adapter)
    assert reply.cards[0].dishId == "idli"
    assert "₹90" in reply.reply


@pytest.mark.parametrize("fault", ["unknown", "timeout"])
def test_model_failure_returns_only_verified_options(
    monkeypatch: pytest.MonkeyPatch, fault: str
) -> None:
    monkeypatch.setenv("TEXT_PROVIDER_MODE", "openai")

    def fake(task: str, prompt: dict[str, object], timeout: float) -> str:
        if fault == "timeout":
            raise TimeoutError()
        return json.dumps(
            dict(
                preferences=[],
                texture=None,
                subject=[],
                suggestions=["fake"],
                detail=None,
                caution=False,
            )
        )

    reply = run_text_turn(turn("Recommend a dish"), TOOLS, fake)
    assert [card.dishId for card in reply.cards] == ["dosa", "idli"]
    assert "fake" not in reply.reply


def test_speech_amount_and_pause() -> None:
    assert (
        synthesize("₹80. A crisp shell.", lambda s: s.encode())
        == b"80 rupees. A crisp shell."
    )


def test_no_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "  ")
    assert openai_adapter(mock_meter(monkeypatch)) is None


def test_compare_preserves_original_order() -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = fetch(intent, timeout)
        for i, d in enumerate(batch.groups[0].dishes):
            d.profile.update(heat=i + 2, recommendation={"demo": {"tags": []}})
        return batch

    question = turn("Which one is less spicy?")
    question.memory = TurnMemory(lastShownDishIds=["idli", "dosa"])
    result = run_text_turn(question, MenuTools(menu, verify))
    assert result.reply.startswith("Masala Dosa is milder")
    assert result.memory.lastShownDishIds == ["idli", "dosa"]


def test_gemini_uses_same_validated_plan(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setenv("TEXT_PROVIDER_MODE", "gemini")
    monkeypatch.delenv("TEXT_GEMINI_MODEL", raising=False)
    seen = []

    def fake(req: Request, timeout: float) -> object:
        seen.append(req.full_url)
        assert req.full_url.endswith("/gemini-3.1-flash-lite:generateContent")
        assert isinstance(req.data, bytes) and b"WaiterPlan" in req.data
        plan = dict(
            preferences=[],
            texture=None,
            subject=[],
            suggestions=["idli"],
            detail=None,
            caution=False,
        )
        return {"candidates": [{"content": {"parts": [{"text": json.dumps(plan)}]}}]}

    monkeypatch.setattr("text_turn_providers.read_json", fake)
    primary, _ = configured_adapters(mock_meter(monkeypatch))
    reply = run_text_turn(turn("Recommend a dish"), TOOLS, primary)
    assert len(seen) == 1
    assert reply.cards[0].dishId == "idli"


def mock_meter(monkeypatch: pytest.MonkeyPatch) -> TokenMeter:
    from collections.abc import Callable

    def invoke(
        self: TokenMeter,
        provider: str,
        input_text: str,
        output_limit: int,
        timeout: float,
        send: Callable[[float], object],
        usage: Callable[[object], int | None],
    ) -> object:
        return send(timeout)

    monkeypatch.setattr(TokenMeter, "invoke", invoke)
    return TokenMeter("demo", "turn", "session", "test")
