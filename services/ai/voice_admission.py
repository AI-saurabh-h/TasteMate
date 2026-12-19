"""Phase 15 provider boundary and local mock transport."""

from __future__ import annotations

import asyncio
import json
import os
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from hmac import compare_digest
from time import monotonic
from typing import Literal
from urllib.request import Request, urlopen
from uuid import uuid4

from anyio import CancelScope
from fastapi import APIRouter, HTTPException, Request as IncomingRequest
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from feature_flags import is_feature_enabled

router = APIRouter(prefix="/internal/voice")


class Readiness(BaseModel):
    mode: Literal["mock", "sarvam"]


class MockStreamRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    voicePass: str = Field(min_length=20, max_length=2044)
    durationMs: int = Field(default=5000, ge=1, le=300_000)


class Lease(BaseModel):
    lease: str
    connectionId: str
    expiresAt: datetime


def provider_mode() -> Literal["mock", "sarvam"] | None:
    if not is_feature_enabled("voice_enabled"):
        return None
    mode = os.environ.get("VOICE_PROVIDER_MODE", "off")
    if mode == "mock":
        return "mock"
    if (
        mode == "sarvam"
        and os.environ.get("SARVAM_API_KEY")
        and os.environ.get("GEMINI_API_KEY")
    ):
        return "sarvam"
    return None


def workload(request: IncomingRequest) -> str:
    token = os.environ.get("VOICE_WORKLOAD_TOKEN")
    supplied = request.headers.get("x-voice-workload-token", "")
    if not token or not compare_digest(token.encode(), supplied.encode()):
        raise HTTPException(404, "Voice transport is unavailable.")
    return token


def admission_call(
    endpoint: str,
    token: str,
    payload: dict[str, object],
    binding: dict[str, str] | None = None,
) -> bytes:
    origin = os.environ.get("MENU_API_ORIGIN", "http://127.0.0.1:3001").rstrip("/")
    request = Request(
        f"{origin}/internal/{endpoint}",
        method="POST",
        data=json.dumps(payload).encode(),
        headers={
            "Content-Type": "application/json",
            "x-voice-workload-token": token,
            **(binding or {}),
        },
    )
    with urlopen(request, timeout=2.5) as response:
        return bytes(response.read(16_384))


async def settle(token: str, lease: Lease, elapsed_ms: int) -> None:
    payload: dict[str, object] = {
        "lease": lease.lease,
        "connectionId": lease.connectionId,
        "eventId": str(uuid4()),
        "billedMs": elapsed_ms,
    }
    for _ in range(2):
        try:
            await run_in_threadpool(admission_call, "usage", token, payload)
            return
        except OSError:
            continue
    # An unacknowledged receipt leaves the durable reservation charged.


@router.get("/readiness", response_model=Readiness, operation_id="voiceReadiness")
def readiness(request: IncomingRequest) -> Readiness:
    workload(request)
    mode = provider_mode()
    if mode is None:
        raise HTTPException(503, "Voice provider is unavailable.")
    return Readiness(mode=mode)


@router.post(
    "/mock-stream",
    operation_id="runVoiceAdmissionMockStream",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {"schema": {"type": "string"}}}}},
)
async def mock_stream(
    input: MockStreamRequest, request: IncomingRequest
) -> StreamingResponse:
    token = workload(request)
    if provider_mode() != "mock":
        raise HTTPException(404, "The mock voice transport is unavailable.")
    try:
        result = await run_in_threadpool(
            admission_call, "voice-admissions", token, {"pass": input.voicePass}
        )
        lease = Lease.model_validate_json(result)
    except (OSError, ValueError) as error:
        raise HTTPException(
            409, "Voice admission is unavailable. Use text chat."
        ) from error

    connection: dict[str, object] = {
        "lease": lease.lease,
        "connectionId": lease.connectionId,
    }

    async def events() -> AsyncIterator[str]:
        started = monotonic()
        remaining = (lease.expiresAt - datetime.now(timezone.utc)).total_seconds()
        deadline = started + min(input.durationMs / 1000, max(0, remaining))
        opened = False
        try:
            while monotonic() < deadline and provider_mode() == "mock":
                await run_in_threadpool(
                    admission_call, "voice-admissions/heartbeat", token, connection
                )
                if not opened:
                    opened = True
                    yield 'data: {"state":"open"}\n\n'
                await asyncio.sleep(max(0, min(1.0, deadline - monotonic())))
            yield 'data: {"state":"closed"}\n\n'
        except OSError:
            yield 'data: {"state":"stopped"}\n\n'
        finally:
            # Disconnect and pause both stop here. A retry uses the same receipt ID.
            with CancelScope(shield=True):
                billed = (
                    min(300_000, max(0, round((monotonic() - started) * 1000)))
                    if opened
                    else 0
                )
                await settle(token, lease, billed)

    return StreamingResponse(
        events(), media_type="text/event-stream", headers={"Cache-Control": "no-store"}
    )
