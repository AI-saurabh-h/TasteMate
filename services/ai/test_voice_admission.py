import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from voice_admission import router


def setup(monkeypatch: pytest.MonkeyPatch) -> tuple[TestClient, dict[str, str]]:
    monkeypatch.setenv("VOICE_ENABLED", "true")
    monkeypatch.setenv("VOICE_PROVIDER_MODE", "mock")
    monkeypatch.setenv("VOICE_WORKLOAD_TOKEN", "local-fixture")
    app = FastAPI()
    app.include_router(router)
    return TestClient(app), {"x-voice-workload-token": "local-fixture"}


def test_missing_provider_credentials_and_workload_fail_closed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers = setup(monkeypatch)
    monkeypatch.setenv("VOICE_PROVIDER_MODE", "sarvam")
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    assert client.get("/internal/voice/readiness", headers=headers).status_code == 503
    assert client.get("/internal/voice/readiness").status_code == 404


def test_mock_never_opens_before_admission(monkeypatch: pytest.MonkeyPatch) -> None:
    client, headers = setup(monkeypatch)
    calls: list[str] = []

    def reject(endpoint: str, _token: str, _body: dict[str, object]) -> bytes:
        calls.append(endpoint)
        raise OSError("admission denied")

    monkeypatch.setattr("voice_admission.admission_call", reject)
    response = client.post(
        "/internal/voice/mock-stream", headers=headers, json={"voicePass": "x" * 64}
    )
    assert response.status_code == 409
    assert calls == ["voice-admissions"]


def test_pause_stops_active_mock_and_retries_same_receipt(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers = setup(monkeypatch)
    calls: list[str] = []
    receipts: list[dict[str, object]] = []

    def admission(endpoint: str, _token: str, body: dict[str, object]) -> bytes:
        calls.append(endpoint)
        if endpoint == "voice-admissions":
            return json.dumps(
                {
                    "lease": "mock-lease",
                    "connectionId": "fixture-connection",
                    "expiresAt": (
                        datetime.now(timezone.utc) + timedelta(minutes=5)
                    ).isoformat(),
                }
            ).encode()
        if endpoint == "voice-admissions/heartbeat" and calls.count(endpoint) == 2:
            raise OSError("paused")
        if endpoint == "usage":
            receipts.append(body)
            if len(receipts) == 1:
                raise OSError("receipt response lost")
        return b""

    monkeypatch.setattr("voice_admission.admission_call", admission)
    response = client.post(
        "/internal/voice/mock-stream",
        headers=headers,
        json={"voicePass": "x" * 64, "durationMs": 3000},
    )
    assert response.status_code == 200
    assert '"state":"open"' in response.text
    assert '"state":"stopped"' in response.text
    assert receipts[0] == receipts[1]
    assert calls == [
        "voice-admissions",
        "voice-admissions/heartbeat",
        "voice-admissions/heartbeat",
        "usage",
        "usage",
    ]
