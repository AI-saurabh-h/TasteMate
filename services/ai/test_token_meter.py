import json
from collections.abc import Callable
from email.message import Message
from urllib.error import HTTPError
from urllib.request import Request
from uuid import uuid4

import pytest

from text_turn_providers import StructuredAdapter, gemini_adapter, openai_adapter
from token_meter import AiAllowanceExceeded, TokenMeter


def meter() -> TokenMeter:
    return TokenMeter(
        "fixtureQrCode123", str(uuid4()), "guest-fixture", "server-fixture"
    )


@pytest.mark.parametrize(
    ("factory", "provider", "response", "limit"),
    [
        (
            gemini_adapter,
            "gemini",
            {
                "usageMetadata": {"totalTokenCount": 42},
                "candidates": [{"content": {"parts": [{"text": "{}"}]}}],
            },
            1024,
        ),
        (
            openai_adapter,
            "openai",
            {
                "usage": {"total_tokens": 42},
                "output": [{"content": [{"type": "output_text", "text": "{}"}]}],
            },
            500,
        ),
    ],
)
def test_real_adapters_reserve_before_dispatch_and_settle_reported_totals(
    monkeypatch: pytest.MonkeyPatch,
    factory: Callable[[TokenMeter], StructuredAdapter | None],
    provider: str,
    response: object,
    limit: int,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setenv("TEXT_GEMINI_MODEL", "fixture")
    monkeypatch.setenv("TEXT_OPENAI_MODEL", "fixture")
    events: list[tuple[str, dict[str, object]]] = []
    billing = meter()

    def accounting(
        _self: TokenMeter, action: str, payload: dict[str, object], _timeout: float
    ) -> None:
        events.append((action, payload))

    def provider_call(request: Request, _timeout: float) -> object:
        assert isinstance(request.data, bytes)
        body = json.loads(request.data)
        if provider == "gemini":
            assert body["generationConfig"]["maxOutputTokens"] == limit
            sent = (
                body["systemInstruction"]["parts"][0]["text"]
                + body["contents"][0]["parts"][0]["text"]
            )
        else:
            assert body["max_output_tokens"] == limit
            sent = (
                body["instructions"]
                + body["input"]
                + json.dumps(body["text"]["format"], ensure_ascii=False)
            )
        assert events[0][1]["tokens"] == len(sent.encode()) + 1024 + limit
        events.append(("provider", {}))
        return response

    monkeypatch.setattr(TokenMeter, "_call", accounting)
    monkeypatch.setattr("text_turn_providers.read_json", provider_call)
    adapter = factory(billing)
    assert adapter is not None
    assert adapter("fixture", {"question": "मला एक पदार्थ सुचवा"}, 2.5) == "{}"
    assert [action for action, _ in events] == ["reserve", "provider", "settle"]
    assert events[0][1]["provider"] == provider
    assert events[0][1]["qrCode"] == billing.qr_code
    assert events[2][1] == {
        "attemptId": events[0][1]["attemptId"],
        "turnId": billing.turn_id,
        "tokens": 42,
    }
    assert "question" not in events[0][1]


def test_exhaustion_prevents_even_the_first_provider_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def deny(
        _self: TokenMeter, action: str, _payload: dict[str, object], _timeout: float
    ) -> None:
        assert action == "reserve"
        raise HTTPError("", 429, "fixture", Message(), None)

    def provider(_timeout: float) -> object:
        pytest.fail("An exhausted restaurant reached a provider.")

    monkeypatch.setattr(TokenMeter, "_call", deny)
    with pytest.raises(AiAllowanceExceeded):
        meter().invoke("gemini", "query", 500, 2, provider, lambda _: None)


def test_timed_out_provider_retries_the_same_conservative_receipt(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    receipts: list[dict[str, object]] = []

    def accounting(
        _self: TokenMeter, action: str, payload: dict[str, object], _timeout: float
    ) -> None:
        if action == "settle":
            receipts.append(payload)
            if len(receipts) == 1:
                raise TimeoutError

    def provider(_timeout: float) -> object:
        raise TimeoutError

    monkeypatch.setattr(TokenMeter, "_call", accounting)
    with pytest.raises(TimeoutError):
        meter().invoke("gemini", "query", 500, 2, provider, lambda _: None)
    assert len(receipts) == 2
    assert receipts[0] == receipts[1]
    assert receipts[0]["tokens"] is None
