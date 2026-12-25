import json
from email.message import Message
from urllib.error import HTTPError
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from live_voice import router
from test_text_turn import candidates, checked
from text_turn import MenuTools
from text_turn_models import Candidates, Checked, Intent, Selection
from token_meter import TokenMeter

CODE = "exampleMenuQr123"
ROOT = f"/internal/live-voice/{CODE}"


@pytest.fixture
def voice_client(
    monkeypatch: pytest.MonkeyPatch,
) -> tuple[TestClient, dict[str, str]]:
    monkeypatch.setenv("VOICE_ENABLED", "true")
    monkeypatch.setenv("VOICE_PROVIDER_MODE", "mock")
    monkeypatch.setenv("VOICE_WORKLOAD_TOKEN", "local-fixture")
    monkeypatch.setenv("RECOMMENDATION_WORKLOAD_TOKEN", "menu-fixture")
    app = FastAPI()
    app.include_router(router)
    return TestClient(app), {
        "x-voice-workload-token": "local-fixture",
        "x-guest-session": "guest-fixture",
        "x-voice-lease": "local-lease-fixture-0000",
        "x-voice-connection": str(uuid4()),
        "x-voice-turn": str(uuid4()),
        "content-type": "audio/webm",
    }


@pytest.mark.parametrize("invalidated", [None, "stock", "stop"])
def test_only_releases_current_validated_output(
    monkeypatch: pytest.MonkeyPatch,
    voice_client: tuple[TestClient, dict[str, str]],
    invalidated: str | None,
) -> None:
    client, headers = voice_client
    calls: list[str] = []

    def admission(
        endpoint: str, token: str, body: dict[str, object], binding: dict[str, str]
    ) -> bytes:
        assert token == "local-fixture"
        assert binding == {
            "x-voice-menu-code": CODE,
            "x-guest-session": "guest-fixture",
        }
        assert body["turnId"] == headers["x-voice-turn"]
        name = endpoint.split("/")[-1]
        calls.append(name)
        if name == "begin":
            return json.dumps({"locale": "en", "mode": "mock", "memory": {}}).encode()
        if name == "active" and invalidated == "stop" and "audio" in calls:
            raise HTTPError("", 409, "stopped", Message(), None)
        if name == "finish":
            assert body["outcome"] == "recommendation"
            assert "transcript" not in body and "audioBase64" not in body
        return b""

    def check(
        intent: Intent, batch: Candidates, choices: list[Selection], timeout: float
    ) -> Checked:
        calls.append("check")
        result = checked(intent, batch, choices, timeout)
        result.lines[0].lightPreferenceBasis = "light_meal"
        if "audio" in calls and invalidated == "stock":
            return result.model_copy(update={"status": "availability_changed"})
        return result

    def audio() -> bytes:
        calls.append("audio")
        return b"RIFF-fixture"

    monkeypatch.setattr("live_voice.admission_call", admission)
    monkeypatch.setattr("live_voice.fake_audio", audio)
    monkeypatch.setattr(
        "live_voice.menu_tools", lambda *_: MenuTools(candidates, check)
    )
    response = client.post(f"{ROOT}/turn", content=b"fixture", headers=headers)
    assert calls[0] == "begin"
    assert calls.index("audio") > calls.index("check")
    assert calls.count("check") == (1 if invalidated == "stop" else 2)
    if invalidated is not None:
        assert response.status_code == 409
        assert calls[-1] == "cancel"
        assert "finish" not in calls
        assert "audioBase64" not in response.text and "Paneer" not in response.text
    else:
        assert response.status_code == 200
        assert calls[-1] == "finish"
        assert response.json()["cards"][0]["name"] == "Paneer"
        assert response.json()["turnId"] == headers["x-voice-turn"]
        assert response.json()["audioBase64"]
        assert response.headers["Cache-Control"] == "no-store"


def test_voice_defaults_off_and_rejects_wrong_workload_and_oversized_audio(
    monkeypatch: pytest.MonkeyPatch, voice_client: tuple[TestClient, dict[str, str]]
) -> None:
    client, headers = voice_client
    assert client.post(f"{ROOT}/turn", content=b"audio").status_code == 404
    assert (
        client.post(
            f"{ROOT}/turn", headers=headers, content=b"x" * 2_000_001
        ).status_code
        == 413
    )
    monkeypatch.delenv("VOICE_ENABLED")
    assert (
        client.post(f"{ROOT}/turn", headers=headers, content=b"audio").status_code
        == 503
    )


def test_voice_provider_tokens_follow_the_active_guest_turn(
    monkeypatch: pytest.MonkeyPatch,
    voice_client: tuple[TestClient, dict[str, str]],
) -> None:
    client, headers = voice_client
    monkeypatch.setenv("VOICE_PROVIDER_MODE", "sarvam")
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")
    monkeypatch.setenv("GEMINI_API_KEY", "fixture-key")
    monkeypatch.setenv("TEXT_GEMINI_MODEL", "fixture")
    monkeypatch.setattr(
        "live_voice.admission_call",
        lambda endpoint, *_: (
            b'{"locale":"en","mode":"sarvam","memory":{}}'
            if endpoint.endswith("/begin")
            else b""
        ),
    )
    monkeypatch.setattr("live_voice.SarvamAI", lambda **_: object())
    monkeypatch.setattr("live_voice.transcribe_audio", lambda *_: "Price of Paneer")
    monkeypatch.setattr("live_voice.synthesize", lambda *_: b"RIFF-fixture")
    monkeypatch.setattr(
        "live_voice.menu_tools", lambda *_: MenuTools(candidates, checked)
    )
    monkeypatch.setattr(
        "text_turn_providers.read_json",
        lambda *_: {
            "usageMetadata": {"totalTokenCount": 75},
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": '{"subject":["paneer"],"suggestions":[],"preferences":[],"texture":null,"detail":"price","caution":false}'
                            }
                        ]
                    }
                }
            ],
        },
    )
    events: list[tuple[str, dict[str, object]]] = []

    def accounting(
        meter: TokenMeter, action: str, payload: dict[str, object], _timeout: float
    ) -> None:
        assert meter.session == headers["x-guest-session"]
        assert meter.workload == "menu-fixture"
        assert payload["turnId"] == headers["x-voice-turn"]
        events.append((action, payload))

    monkeypatch.setattr(TokenMeter, "_call", accounting)
    response = client.post(f"{ROOT}/turn", content=b"fixture", headers=headers)
    assert response.status_code == 200
    assert [action for action, _ in events] == ["reserve", "settle"]
    for (_, reservation), (_, receipt) in zip(events[::2], events[1::2], strict=True):
        assert reservation["qrCode"] == CODE
        assert reservation["attemptId"] == receipt["attemptId"]
        assert receipt["tokens"] == 75
