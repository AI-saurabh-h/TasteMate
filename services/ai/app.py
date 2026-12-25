from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

from live_voice import router as live_voice_router
from menu_voice import router as voice_preview_router
from text_telemetry import text_telemetry_lifespan
from text_turn_route import router as guest_text_router
from waiter_speech import router as waiter_speech_router
from waiter_audio import router as waiter_audio_router
from voice_admission import router as voice_admission_router

app = FastAPI(
    title="TasteMate AI API", version="1.0.0", lifespan=text_telemetry_lifespan
)
app.include_router(voice_preview_router)
app.include_router(guest_text_router)
app.include_router(waiter_speech_router)
app.include_router(waiter_audio_router)
app.include_router(voice_admission_router)
app.include_router(live_voice_router)


class HealthResponse(BaseModel):
    status: Literal["ok"]


@app.get("/health", operation_id="getHealth", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(status="ok")
