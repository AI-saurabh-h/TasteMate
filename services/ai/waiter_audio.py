"""Short, transient Hindi and Marathi audio turns from authenticated guest sessions."""

import json
import os
import secrets
from collections import deque
from hmac import compare_digest
from threading import Lock
from time import monotonic
from typing import Annotated, Literal
from urllib.request import Request, urlopen
from fastapi import APIRouter, Header, HTTPException, Response, Body
from pydantic import BaseModel

router = APIRouter()


class Transcript(BaseModel):
    text: str


def transcribe(audio: bytes, kind: str, locale: str) -> str:
    key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not key:
        raise ValueError("No provider")
    boundary = secrets.token_hex(24)
    params = {
        "model": "gpt-4o-transcribe",
        "language": locale,
        "prompt": "हिंदी में रेस्तराँ की बातचीत। हिंदी और अंग्रेज़ी मिलाकर बोले गए शब्द देवनागरी में लिखें। अनुवाद न करें।"
        if locale == "hi"
        else "मराठीतील रेस्टॉरंट संभाषण. ग्राहक मराठी आणि इंग्रजी मिसळून बोलू शकतात. ऐकलेले शब्द देवनागरीत लिहा. भाषांतर करू नका.",
    }
    prefix = "".join(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'
        for k, v in params.items()
    )
    prefix += f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="turn.{kind}"\r\nContent-Type: audio/{kind}\r\n\r\n'
    request = Request(
        "https://api.openai.com/v1/audio/transcriptions",
        data=prefix.encode() + audio + f"\r\n--{boundary}--\r\n".encode(),
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Authorization": "Bearer " + key,
        },
    )
    with urlopen(request, timeout=10) as response:
        text = json.loads(response.read(32000)).get("text")
    if not isinstance(text, str) or not 0 < len(text.strip()) <= 500:
        raise ValueError("No transcript")
    return text.strip()


# Bound provider calls even when recognition fails before a guest text turn begins.
_calls: deque[float] = deque()
_lock = Lock()


@router.post(
    "/internal/waiter-transcript",
    operation_id="waiterTranscript",
    response_model=Transcript,
)
def recognize(
    audio: Annotated[bytes, Body(media_type="application/octet-stream")],
    kind: Literal["webm", "mp4"],
    locale: Literal["mr", "hi"],
    response: Response,
    workload: Annotated[str, Header(alias="x-recommendation-token")] = "",
) -> Transcript:
    token = os.environ.get("RECOMMENDATION_WORKLOAD_TOKEN", "")
    if (
        not token
        or not compare_digest(workload.encode(), token.encode())
        or os.environ.get("VOICE_ENABLED") != "true"
        or os.environ.get("WAITER_TRANSCRIPTION_MODE") != "openai"
    ):
        raise HTTPException(404, "Unavailable")
    if (
        not 500 <= len(audio) <= 700000
        or (kind == "webm" and not audio.startswith(b"\x1aE\xdf\xa3"))
        or (kind == "mp4" and audio[4:8] != b"ftyp")
    ):
        raise HTTPException(400, "Unsupported audio")
    with _lock:
        now = monotonic()
        while _calls and now - _calls[0] >= 60:
            _calls.popleft()
        if len(_calls) >= 30:
            raise HTTPException(429, "Voice busy")
        _calls.append(now)
    response.headers["Cache-Control"] = "no-store"
    try:
        return Transcript(text=transcribe(audio, kind, locale))
    except (OSError, ValueError):
        raise HTTPException(503, "Could not transcribe") from None
