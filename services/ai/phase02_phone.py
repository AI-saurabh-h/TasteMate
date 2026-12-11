"""Private, opt-in phone smoke test. Run as a separate service from the AI API."""

import asyncio
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from sarvamai import SarvamAI

from phase02_pair import FixtureStages, run_turn
from sarvam_voice_smoke import (
    select_dish,
    synthesize,
    transcribe_audio,
    validated_reply,
)

PAGE = Path(__file__).with_name("phase02_phone.html")
MAX_AUDIO_BYTES = 2_000_000
AUDIO_FORMATS = {
    "audio/mp4": "input.m4a",
    "audio/ogg": "input.ogg",
    "audio/wav": "input.wav",
    "audio/webm": "input.webm",
}

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
turn_lock = asyncio.Lock()


@app.get("/")
def page() -> FileResponse:
    return FileResponse(PAGE, headers={"Cache-Control": "no-store"})


def render_reply(data: bytes, content_type: str) -> bytes:
    sarvam_key = os.environ.get("SARVAM_API_KEY")
    gemini_key = os.environ.get("GEMINI_API_KEY")
    if not sarvam_key or not gemini_key:
        raise HTTPException(503, "The test service is missing provider configuration.")

    sarvam = SarvamAI(api_subscription_key=sarvam_key, timeout=12)

    def capture() -> str:
        return transcribe_audio(
            sarvam, (AUDIO_FORMATS[content_type], data, content_type), "mr-IN"
        )

    def resolve(transcript: str) -> str:
        return validated_reply(select_dish(transcript, gemini_key), "mr-IN")

    stages = FixtureStages(
        capture, resolve, lambda reply: synthesize(sarvam, reply, "mr-IN")
    )
    try:
        return run_turn(stages, graph=True).audio
    except (SystemExit, ValueError, IndexError, OSError) as exc:
        raise HTTPException(
            502, "The voice providers could not complete this turn."
        ) from exc


@app.post("/turn")
async def turn(request: Request) -> Response:
    if request.headers.get("x-phase02-phone") != "1":
        raise HTTPException(403, "Record from the private test page.")
    content_type = request.headers.get("content-type", "").split(";", 1)[0].lower()
    if content_type not in AUDIO_FORMATS:
        raise HTTPException(415, "Unsupported recording format.")
    if turn_lock.locked():
        raise HTTPException(429, "A test turn is already running. Try again shortly.")

    async with turn_lock:
        data = bytearray()
        async for chunk in request.stream():
            if len(data) + len(chunk) > MAX_AUDIO_BYTES:
                raise HTTPException(413, "The test recording is too large.")
            data.extend(chunk)
        if not data:
            raise HTTPException(400, "No recording was received.")
        audio = await run_in_threadpool(render_reply, bytes(data), content_type)

    return Response(
        audio, media_type="audio/wav", headers={"Cache-Control": "no-store"}
    )
