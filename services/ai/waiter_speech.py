"""Speech for completed guest replies. Called only by the authenticated web server."""

import json
import os
import re
from hmac import compare_digest
from typing import Annotated, Protocol, Literal
from urllib.request import Request, urlopen

from fastapi import APIRouter, Header, HTTPException, Response
from pydantic import BaseModel, Field

router = APIRouter()


class SpokenReply(BaseModel):
    reply: str = Field(min_length=1, max_length=750)
    locale: Literal["mr", "hi", "en"] = "en"


class SpeechProvider(Protocol):
    def __call__(self, text: str) -> bytes: ...


def openai_speech(text: str, locale: str = "en") -> bytes:
    key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not key:
        raise ValueError("Missing speech configuration")
    payload = {
        "model": "gpt-4o-mini-tts",
        "voice": "coral",
        "response_format": "mp3",
        "input": text,
        "instructions": "Speak in natural Indian English like a warm restaurant waiter. Pronounce Indian food names clearly. Sound conversational and relaxed, with a short pause between options. Read the supplied words exactly.",
    }
    if locale == "hi":
        payload["instructions"] = (
            "Speak natural conversational Hindi like a friendly Indian waiter. Read the supplied words exactly in Hindi, including prices in rupees."
        )
    elif locale == "mr" or re.search("[ऀ-ॿ]", text):
        payload["instructions"] = (
            "Speak only in natural, conversational Marathi as a friendly waiter in Maharashtra. Pronounce each dish naturally. Read amounts in Marathi rupees. Read the supplied Marathi words exactly, without translating into Hindi or English."
        )
    request = Request(
        "https://api.openai.com/v1/audio/speech",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
    )
    with urlopen(request, timeout=7) as response:
        data: bytes = response.read(1500001)
        if (
            not data
            or len(data) > 1500000
            or not response.headers.get_content_type().startswith("audio/")
        ):
            raise ValueError("Invalid audio")
        return data


def synthesize(reply: str, provider: SpeechProvider) -> bytes:
    unit = "रुपये" if re.search("[ऀ-ॿ]", reply) else "rupees"
    spoken = re.sub(r"₹([\d,]+(?:\.\d+)?)", r"\1 " + unit, reply)
    return provider(spoken.replace(" × ", " portions of "))


@router.post(
    "/internal/waiter-speech",
    operation_id="waiterSpeech",
    response_class=Response,
    responses={
        200: {
            "content": {
                "audio/mpeg": {"schema": {"type": "string", "format": "binary"}}
            }
        }
    },
)
def waiter_speech(
    body: SpokenReply,
    workload: Annotated[str, Header(alias="x-recommendation-token")] = "",
) -> Response:
    expected = os.environ.get("RECOMMENDATION_WORKLOAD_TOKEN", "")
    if (
        not expected
        or not compare_digest(expected.encode(), workload.encode())
        or os.environ.get("VOICE_ENABLED") != "true"
        or os.environ.get("WAITER_SPEECH_MODE") != "openai"
    ):
        raise HTTPException(status_code=404, detail="Speech unavailable")
    try:
        return Response(
            synthesize(body.reply, lambda text: openai_speech(text, body.locale)),
            media_type="audio/mpeg",
            headers={"Cache-Control": "no-store"},
        )
    except (OSError, ValueError):
        raise HTTPException(status_code=503, detail="Speech unavailable") from None
