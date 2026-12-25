"""Admitted guest audio turns using the same menu graph as written questions."""

import asyncio
import base64
import os
import re
from collections import Counter
from collections.abc import Callable, Mapping
from functools import partial
from threading import Event
from time import monotonic, perf_counter
from typing import Annotated, Literal
from urllib.error import HTTPError

from anyio import CancelScope
from fastapi import APIRouter, HTTPException, Request, Response
from httpx import HTTPError as ProviderHTTPError
from pydantic import BaseModel, Field, ValidationError
from sarvamai import SarvamAI
from starlette.requests import ClientDisconnect

from menu_voice import AUDIO_FORMATS, MAX_AUDIO_BYTES, fake_audio
from sarvam_voice_smoke import SpeechLanguage, synthesize, transcribe_audio
from text_turn import MenuTools, menu_tools, run_text_turn, spoken_reply
from text_turn_models import (
    Candidates,
    Checked,
    Intent,
    Locale,
    MenuCard,
    Selection,
    StrictModel,
    TextReply,
    TurnMemory,
    TurnRequest,
)
from text_turn_providers import gemini_adapter, openai_adapter
from token_meter import AiAllowanceExceeded, TokenMeter
from voice_admission import Lease, admission_call, provider_mode, workload

router = APIRouter(prefix="/internal/live-voice/{code}")
Identifier = Annotated[
    str,
    Field(
        pattern=r"^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$"
    ),
]
Proof = Annotated[str, Field(min_length=20, max_length=2044)]
Mode = Literal["mock", "sarvam"]
LANGUAGES: dict[Locale, SpeechLanguage] = {"en": "en-IN", "hi": "hi-IN", "mr": "mr-IN"}
FIXTURE: dict[Locale, str] = {
    "en": "What is light to eat?",
    "hi": "कुछ हल्का खाने के लिए सुझाएं",
    "mr": "काही हलके खायला सुचवा",
}


class OpenVoice(StrictModel):
    action: Literal["open"]
    voicePass: Proof


class ResumeVoice(StrictModel):
    action: Literal["resume"]
    lease: Proof


class Connection(StrictModel):
    lease: Proof
    connectionId: Identifier


class UpdateVoice(Connection):
    action: Literal["heartbeat", "detach", "close"]


class VoiceTurn(Connection):
    turnId: Identifier


class CancelVoice(VoiceTurn):
    action: Literal["cancel"]


class TurnContext(BaseModel):
    locale: Locale
    mode: Mode
    memory: TurnMemory


class VoiceResult(BaseModel):
    turnId: Identifier
    transcript: str
    reply: str
    cards: list[MenuCard]
    audioBase64: str
    stageMs: dict[str, float]


class StoppedTurn(RuntimeError):
    pass


def guest(request: Request, code: str) -> tuple[str, str]:
    token = workload(request)
    session = request.headers.get("x-guest-session", "")
    if (
        not re.fullmatch(r"[A-Za-z0-9_-]{16}", code)
        or not session
        or len(session) > 512
    ):
        raise HTTPException(404, "Voice chat is unavailable.")
    return token, session


async def call(
    code: str, token: str, session: str, endpoint: str, payload: Mapping[str, object]
) -> bytes:
    try:
        return await asyncio.to_thread(
            admission_call,
            endpoint,
            token,
            dict(payload),
            {"x-voice-menu-code": code, "x-guest-session": session},
        )
    except HTTPError as error:
        status = error.code if error.code in (401, 403, 404, 409, 429) else 503
        raise HTTPException(status, "Voice chat is unavailable.") from None
    except OSError:
        raise HTTPException(503, "Voice chat is unavailable.") from None


@router.post(
    "/control",
    response_model=Lease | None,
    operation_id="controlGuestVoice",
    responses={204: {"description": "Voice connection or turn updated"}},
)
async def control(
    code: str,
    request: Request,
    response: Response,
    input: Annotated[
        OpenVoice | ResumeVoice | UpdateVoice | CancelVoice,
        Field(discriminator="action"),
    ],
) -> Lease | Response:
    token, session = guest(request, code)
    if isinstance(input, (OpenVoice, ResumeVoice)) or input.action == "heartbeat":
        if provider_mode() is None:
            raise HTTPException(503, "Voice chat is unavailable.")
    if isinstance(input, OpenVoice):
        endpoint, payload = "voice-admissions", {"pass": input.voicePass}
    else:
        endpoint = {
            "resume": "voice-admissions/resume",
            "heartbeat": "voice-admissions/heartbeat",
            "detach": "voice-admissions/detach",
            "close": "voice-turns/end",
            "cancel": "voice-turns/cancel",
        }[input.action]
        payload = input.model_dump(exclude={"action"})
    result = await call(code, token, session, endpoint, payload)
    response.headers["Cache-Control"] = "no-store"
    if isinstance(input, (OpenVoice, ResumeVoice)):
        try:
            return Lease.model_validate_json(result)
        except ValidationError:
            raise HTTPException(503, "Voice chat is unavailable.") from None
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


async def read_recording(request: Request) -> bytes:
    data = bytearray()
    try:
        async with asyncio.timeout(8):
            async for chunk in request.stream():
                if len(data) + len(chunk) > MAX_AUDIO_BYTES:
                    raise HTTPException(413, "Recording is too large.")
                data.extend(chunk)
    except (ClientDisconnect, TimeoutError):
        raise HTTPException(400, "Recording was interrupted.") from None
    if not data:
        raise HTTPException(400, "Recording is empty.")
    return bytes(data)


def recommend(
    turn: TurnRequest, session: str, mode: Mode, ensure_active: Callable[[], None]
) -> tuple[TextReply, Callable[[], None]]:
    workload_token = os.environ["RECOMMENDATION_WORKLOAD_TOKEN"]
    tools = menu_tools(turn, workload_token, session)
    checks: list[tuple[Intent, Candidates, list[Selection], Checked]] = []

    def check(
        intent: Intent, batch: Candidates, choices: list[Selection], timeout: float
    ) -> Checked:
        checked = tools.check(intent, batch, choices, timeout)
        if checked.status == "verified":
            checks.append((intent, batch, choices, checked))
        return checked

    meter = TokenMeter(turn.qrCode, turn.turnId, session, workload_token, ensure_active)
    primary, secondary = (
        (gemini_adapter(meter), openai_adapter(meter))
        if mode == "sarvam"
        else (None, None)
    )
    reply = run_text_turn(
        turn,
        MenuTools(tools.candidates, check),
        primary,
        secondary,
        ensure_active=ensure_active,
    )

    def recheck() -> None:
        ensure_active()
        if reply.outcome != "recommendation":
            return
        pending = Counter((card.dishId, card.quantity) for card in reply.cards)
        for intent, batch, choices, expected in reversed(checks):
            covered = Counter((line.dishId, line.quantity) for line in expected.lines)
            if not covered or not covered <= pending:
                continue
            ensure_active()
            if tools.check(intent, batch, choices, 2.5) != expected:
                raise StoppedTurn
            pending -= covered
        if pending:
            raise StoppedTurn

    return reply, recheck


@router.post(
    "/turn",
    response_model=VoiceResult,
    operation_id="runGuestVoiceTurn",
    openapi_extra={
        "parameters": [
            {
                "name": name,
                "in": "header",
                "required": True,
                "schema": {"type": "string"},
            }
            for name in (
                "x-voice-workload-token",
                "x-guest-session",
                "x-voice-lease",
                "x-voice-connection",
                "x-voice-turn",
            )
        ],
        "requestBody": {
            "required": True,
            "content": {
                media: {"schema": {"type": "string", "format": "binary"}}
                for media in AUDIO_FORMATS
            },
        },
    },
)
async def voice_turn(code: str, request: Request, response: Response) -> VoiceResult:
    token, session = guest(request, code)
    mode = provider_mode()
    if mode is None or not os.environ.get("RECOMMENDATION_WORKLOAD_TOKEN"):
        raise HTTPException(503, "Voice chat is unavailable.")
    try:
        turn = VoiceTurn(
            lease=request.headers.get("x-voice-lease", ""),
            connectionId=request.headers.get("x-voice-connection", ""),
            turnId=request.headers.get("x-voice-turn", ""),
        )
    except ValidationError:
        raise HTTPException(400, "Invalid voice connection.") from None
    kind = request.headers.get("content-type", "").split(";", 1)[0].lower()
    if kind not in AUDIO_FORMATS:
        raise HTTPException(415, "Unsupported recording format.")
    recording = await read_recording(request)
    connection = turn.model_dump()
    update = partial(call, code, token, session)
    stopped = Event()
    completed = False
    monitor_admission = False

    async def cancel() -> None:
        stopped.set()
        try:
            await update("voice-turns/cancel", connection)
        except HTTPException:
            pass

    async def monitor_turn() -> None:
        poll_at = monotonic() + 1
        while not await request.is_disconnected():
            now = monotonic()
            if monitor_admission and now >= poll_at:
                poll_at = now + 1
                try:
                    await update("voice-turns/active", connection)
                except HTTPException:
                    if monitor_admission:
                        await cancel()
                        return
            await asyncio.sleep(0.1)
        await cancel()

    def ensure_active() -> None:
        if stopped.is_set() or provider_mode() != mode:
            raise StoppedTurn

    async def active() -> None:
        ensure_active()
        await update("voice-turns/active", connection)
        ensure_active()

    watcher = asyncio.create_task(monitor_turn())
    try:
        async with asyncio.timeout(24):
            context = TurnContext.model_validate_json(
                await update("voice-turns/begin", connection)
            )
            if context.mode != mode:
                raise StoppedTurn
            monitor_admission = True
            await active()
            started = perf_counter()
            sarvam = (
                SarvamAI(api_subscription_key=os.environ["SARVAM_API_KEY"], timeout=5.0)
                if mode == "sarvam"
                else None
            )
            language = LANGUAGES[context.locale]
            transcript = (
                await asyncio.to_thread(
                    transcribe_audio,
                    sarvam,
                    (AUDIO_FORMATS[kind], recording, kind),
                    language,
                )
                if sarvam
                else FIXTURE[context.locale]
            ).strip()
            if not transcript or len(transcript) > 500:
                raise HTTPException(422, "Speech could not be understood.")
            stage_ms = {"speechToText": round((perf_counter() - started) * 1000, 2)}
            await active()
            question = TurnRequest(
                qrCode=code,
                turnId=turn.turnId,
                locale=context.locale,
                question=transcript,
                memory=context.memory,
            )
            started = perf_counter()
            reply, recheck = await asyncio.to_thread(
                recommend, question, session, mode, ensure_active
            )
            stage_ms["menuGraph"] = round((perf_counter() - started) * 1000, 2)
            await active()
            started = perf_counter()
            wav = (
                await asyncio.to_thread(
                    synthesize,
                    sarvam,
                    spoken_reply(reply.reply, context.locale),
                    language,
                )
                if sarvam
                else fake_audio()
            )
            if not wav or len(wav) > 8_000_000:
                raise HTTPException(503, "Voice reply is unavailable.")
            stage_ms["textToSpeech"] = round((perf_counter() - started) * 1000, 2)
            await active()
            started = perf_counter()
            await asyncio.to_thread(recheck)
            stage_ms["menuRecheck"] = round((perf_counter() - started) * 1000, 2)
            result = VoiceResult(
                turnId=turn.turnId,
                transcript=transcript,
                reply=reply.reply,
                cards=reply.cards,
                audioBase64=base64.b64encode(wav).decode("ascii"),
                stageMs=stage_ms,
            )
            ensure_active()
            monitor_admission = False
            await update(
                "voice-turns/finish",
                {
                    **connection,
                    "outcome": reply.outcome,
                    "memory": reply.memory.model_dump(exclude_none=True),
                    "askedDishId": reply.askedDishId,
                    "recommendedDishIds": [card.dishId for card in reply.cards],
                },
            )
            ensure_active()
            completed = True
            response.headers["Cache-Control"] = "no-store"
            return result
    except StoppedTurn:
        raise HTTPException(409, "The voice turn ended or the menu changed.") from None
    except AiAllowanceExceeded:
        raise HTTPException(
            429, "AI allowance is unavailable for this request."
        ) from None
    except HTTPException:
        raise
    except (SystemExit, OSError, ProviderHTTPError, ValueError, KeyError, IndexError):
        raise HTTPException(503, "Voice chat is unavailable.") from None
    finally:
        stopped.set()
        watcher.cancel()
        with CancelScope(shield=True):
            await asyncio.gather(watcher, return_exceptions=True)
            if not completed:
                await cancel()
