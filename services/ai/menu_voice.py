"""Private restaurant-owner voice preview for the currently published menu."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import os
import re
import wave
from collections.abc import Callable
from dataclasses import dataclass
from hmac import compare_digest
from threading import Event
from typing import Literal
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request as ProviderRequest
from urllib.request import urlopen

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError

from phase02_pair import FixtureStages, TurnResult, run_turn
from sarvam_voice_smoke import Language, synthesize, transcribe_audio
from price_limits import rupees
from text_turn import SAFETY, local_interpret, normalize, spoken_reply
from text_turn_models import MenuCard, TurnMemory

router = APIRouter()
active_turn = asyncio.Lock()
MAX_AUDIO_BYTES = 2_000_000
AUDIO_FORMATS = {
    "audio/mp4": "question.m4a",
    "audio/ogg": "question.ogg",
    "audio/wav": "question.wav",
    "audio/webm": "question.webm",
}
PRICE_LOOKUPS = (
    re.compile(r"(?:what(?:['’]s| is) the )?price of (.+)"),
    re.compile(r"(?:how much is|किंमत|दाम) (.+)"),
    re.compile(
        r"(.+?) (?:किती(?: (?:रुपय(?:ांना|ाला|े)|आहे|पडेल|आहेत))*"
        r"|(?:ची |चा |चे )?किंमत(?: (?:किती|काय|सांगा|आहे))*)"
    ),
)
MENU_LIST_REQUEST = re.compile(
    r"(?:"
    r"(?:तुमच्याकडे\s+|मेनूमध्ये\s+)?"
    r"(?:कोणते(?:\s+कोणते)?|कुठले(?:\s+कुठले)?|काय\s+काय)"
    r"(?:\s+(?:पदार्थ|डिश(?:ेस)?))?\s+(?:आहेत?|मिळतात)"
    r"(?:\s+आणि\s+(?:त्यांची\s+किंमत\s+)?किती"
    r"(?:\s+रुपय(?:ाला|ांना|े))?(?:\s+आहेत?)?)?"
    r"|मेनू\s+(?:दाखवा|सांगा)"
    r"|(?:what|which)\s+(?:other\s+)?(?:dishes|items|options)\s+"
    r"(?:are\s+available|do\s+you\s+have)(?:\s+and\s+how\s+much\s+(?:are\s+they|do\s+they\s+cost))?"
    r"|(?:show\s+me|what(?:'s|\s+is)\s+on)\s+(?:the\s+|your\s+)?menu"
    r")"
)


class Dish(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=120)
    pricePaise: int = Field(ge=0)


AvailabilityStatus = Literal["available", "sold_out", "outside_hours"]


class AvailableDish(BaseModel):
    dishId: str
    status: AvailabilityStatus


class Availability(BaseModel):
    version: int
    dishes: list[AvailableDish]


class Menu(BaseModel):
    version: int
    dishes: list[Dish] = Field(min_length=1, max_length=300)
    availability: Availability | None = None


class PreviewQrMenu(BaseModel):
    menu: Menu | None


class PreviewChatReply(BaseModel):
    reply: str = Field(min_length=1, max_length=2000)
    cards: list[MenuCard] = Field(default_factory=list, max_length=24)


class PreviewChatSession(BaseModel):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


class VoiceReply(BaseModel):
    caption: str
    audioBase64: str
    stageMs: dict[str, float]
    mode: Literal["mock", "sarvam"]
    transcript: str | None = None


class PreviewUnavailable(Exception):
    pass


class ObsoleteMenu(Exception):
    pass


class CancelledTurn(Exception):
    pass


@dataclass(frozen=True)
class VoiceAdapters:
    capture: Callable[[bytes, str, Language], str]
    select: Callable[[str, list[Dish]], str | None]
    speak: Callable[[str, Language], bytes]


def split_menu_request(question: str) -> tuple[str, bool]:
    if SAFETY.search(normalize(question)):
        return question, False
    clauses = re.split(r"[.!?।](?=\s|$)", normalize(question))
    content = [part.strip() for part in clauses if part.strip()]
    remaining = [part for part in content if not MENU_LIST_REQUEST.fullmatch(part)]
    if len(remaining) == len(content):
        return question, False
    recommendation = ". ".join(remaining)
    if recommendation:
        intent = local_interpret(recommendation, TurnMemory()).intent
        if intent is None or (
            intent.diet or intent.budgetPaise is not None or intent.requireFullPortions
        ):
            return question, False
    return recommendation, True


def menu_listing(menu: Menu, language: Language, exclude: set[str]) -> PreviewChatReply:
    available = (
        {row.dishId for row in menu.availability.dishes if row.status == "available"}
        if menu.availability
        else set()
    )
    dishes = [
        dish for dish in menu.dishes if dish.id in available and dish.id not in exclude
    ]
    cards = [
        MenuCard(
            dishId=dish.id,
            name=dish.name,
            quantity=1,
            unitPricePaise=dish.pricePaise,
            subtotalPaise=dish.pricePaise,
        )
        for dish in dishes[:5]
    ]
    if not cards:
        if exclude:
            return PreviewChatReply(
                reply="इतर कोणताही उपलब्ध पदार्थ पडताळता आला नाही."
                if language == "mr-IN"
                else "I couldn’t verify another available dish."
            )
        return PreviewChatReply(
            reply="सध्या उपलब्ध पदार्थ पडताळता आले नाहीत."
            if language == "mr-IN"
            else "I couldn’t verify any available dishes right now."
        )
    prices = ", ".join(
        f"{card.name} {rupees(card.unitPricePaise).removesuffix('.00')}"
        for card in cards
    )
    if language == "mr-IN":
        heading = "इतर उपलब्ध पदार्थ" if exclude else "सध्या उपलब्ध पदार्थ"
        tail = " मेनूमध्ये आणखी पर्याय आहेत." if len(dishes) > len(cards) else ""
        return PreviewChatReply(reply=f"{heading} आहेत {prices}.{tail}", cards=cards)
    heading = "Other available dishes" if exclude else "Available dishes"
    tail = " There are more options on the menu." if len(dishes) > len(cards) else ""
    return PreviewChatReply(reply=f"{heading} include {prices}.{tail}", cards=cards)


def load_published_menu(language: Language, *, qr_code: str = "") -> Menu:
    origin = os.environ.get("MENU_API_ORIGIN", "http://127.0.0.1:3001").rstrip("/")
    locale = "mr" if language == "mr-IN" else "en"
    path = f"/v1/public/qr/{qr_code}" if qr_code else "/v1/public/menu"
    try:
        with urlopen(
            f"{origin}{path}?{urlencode({'locale': locale})}", timeout=3
        ) as response:
            body = response.read(2_000_000)
            menu = (
                PreviewQrMenu.model_validate_json(body).menu
                if qr_code
                else Menu.model_validate_json(body)
            )
            if (
                menu is None
                or menu.availability is None
                or menu.availability.version != menu.version
                or {dish.id for dish in menu.dishes}
                != {dish.dishId for dish in menu.availability.dishes}
            ):
                raise PreviewUnavailable
            return menu
    except (URLError, OSError, ValueError) as error:
        raise PreviewUnavailable from error


def request_recommendation(
    qr_code: str, question: str, language: Language
) -> PreviewChatReply:
    if not qr_code:
        return PreviewChatReply(
            reply=(
                "शिफारशीची चाचणी घेण्यासाठी प्रकाशित मेनूचा QR कोड तयार करा."
                if language == "mr-IN"
                else "Create a QR code for your published menu to test recommendations."
            )
        )
    if len(question) > 500:
        return PreviewChatReply(
            reply="कृपया थोडक्यात विचारा."
            if language == "mr-IN"
            else "Please ask a shorter question."
        )
    origin = os.environ.get("MENU_API_ORIGIN", "http://127.0.0.1:3001").rstrip("/")
    endpoint = f"{origin}/v1/guest/sessions/{qr_code}"
    locale = "mr" if language == "mr-IN" else "en"

    def post(
        url: str, body: dict[str, object], token: str = "", timeout: float = 3
    ) -> bytes:
        headers = {"Content-Type": "application/json"}
        if token:
            headers["x-guest-session"] = token
            if preview_workload := os.environ.get("RECOMMENDATION_WORKLOAD_TOKEN"):
                headers["x-tastemate-admin-preview"] = preview_workload
        request = ProviderRequest(
            url, data=json.dumps(body).encode(), headers=headers, method="POST"
        )
        with urlopen(request, timeout=timeout) as response:
            return bytes(response.read(128_000))

    try:
        session = PreviewChatSession.model_validate_json(
            post(endpoint, {"locale": locale, "notice": "v1", "consent": False})
        )
        try:
            return PreviewChatReply.model_validate_json(
                post(
                    f"{endpoint}/turn", {"message": question}, session.token, timeout=12
                )
            )
        finally:
            close = ProviderRequest(
                endpoint, method="DELETE", headers={"x-guest-session": session.token}
            )
            try:
                with urlopen(close, timeout=2):
                    pass
            except OSError:
                # The opt-out session still expires if cleanup cannot reach NestJS.
                pass
    except (OSError, ValueError) as error:
        raise PreviewUnavailable from error


def marathi_price_names(name: str) -> set[str]:
    # Speech may attach a possessive ending to the last word of a dish name.
    stems = {name}
    if name.endswith("ा"):
        stems.add(f"{name[:-1]}्या")
        if name.endswith("सा"):
            stems.add(f"{name[:-2]}शा")
    elif re.fullmatch(r"[क-ह]", name[-1:]):
        stems.add(f"{name}ा")
    return {
        name,
        *(f"{stem}{ending}" for stem in stems for ending in ("ची", "चा", "चे")),
    }


def select_preview_dish(question: str, dishes: list[Dish]) -> str | None:
    text = normalize(question).strip(" ?!.,।॥")
    if SAFETY.search(text):
        return None
    name = text
    for pattern in PRICE_LOOKUPS:
        if match := pattern.fullmatch(text):
            name = match.group(1).strip(" ,")
            break
    matches = {
        dish.id for dish in dishes if name in marathi_price_names(normalize(dish.name))
    }
    return next(iter(matches)) if len(matches) == 1 else None


def fake_audio() -> bytes:
    output = io.BytesIO()
    with wave.open(output, "wb") as sample:
        sample.setnchannels(1)
        sample.setsampwidth(2)
        sample.setframerate(16000)
        sample.writeframes(b"\x00\x00" * 3200)
    return output.getvalue()


def adapters_for(mode: Literal["mock", "sarvam"]) -> VoiceAdapters:
    if mode == "mock":
        return VoiceAdapters(
            capture=lambda _data, _kind, _language: "fixture recording",
            select=lambda _question, dishes: dishes[0].id,
            speak=lambda _caption, _language: fake_audio(),
        )
    sarvam_key = os.environ.get("SARVAM_API_KEY")
    if not sarvam_key:
        raise PreviewUnavailable
    sarvam = SarvamAI(api_subscription_key=sarvam_key, timeout=8)
    return VoiceAdapters(
        capture=lambda data, kind, language: transcribe_audio(
            sarvam, (AUDIO_FORMATS[kind], data, kind), language
        ),
        select=select_preview_dish,
        speak=lambda text, language: synthesize(sarvam, text, language),
    )


def answer(selected: Dish | None, language: Language) -> str:
    if selected is None:
        if language == "mr-IN":
            return "मेनूमधील एखाद्या पदार्थाचे नाव सांगा. आहार किंवा ॲलर्जीविषयी कर्मचाऱ्यांना विचारा."
        return "Please name a dish from the menu. For diet or allergy questions, check with restaurant staff."
    whole, paise = divmod(selected.pricePaise, 100)
    if language == "mr-IN":
        amount = f"{whole} रुपये" + (f" आणि {paise} पैसे" if paise else "")
        return f"मेनूमध्ये {selected.name} ची किंमत {amount} आहे."
    amount = f"{whole} rupees" + (f" and {paise} paise" if paise else "")
    return f"{selected.name} is on the menu for {amount}."


def answer_availability(
    dish: Dish, status: AvailabilityStatus, language: Language
) -> str:
    if status == "sold_out":
        return (
            f"{dish.name} सध्या संपले आहे."
            if language == "mr-IN"
            else f"{dish.name} is currently sold out."
        )
    if status == "outside_hours":
        return (
            f"{dish.name} सध्या वाढण्याची वेळ नाही."
            if language == "mr-IN"
            else f"{dish.name} is outside its serving hours."
        )
    return answer(dish, language)


def run_menu_turn(
    data: bytes,
    content_type: str,
    language: Language,
    adapters: VoiceAdapters,
    cancelled: Event,
    menu_source: Callable[[Language], Menu] = load_published_menu,
    *,
    recommend: Callable[[str], PreviewChatReply] | None = None,
) -> TurnResult:
    def check_active() -> None:
        if cancelled.is_set():
            raise CancelledTurn

    menu = menu_source(language)

    selected_id: str | None = None
    checked_status: AvailabilityStatus | None = None
    recommended_cards: list[MenuCard] = []

    def current_status() -> AvailabilityStatus | None:
        check_active()
        current = menu_source(language)
        if current.version != menu.version:
            raise ObsoleteMenu
        if recommended_cards:
            dishes = {dish.id: (dish.name, dish.pricePaise) for dish in current.dishes}
            available = (
                {
                    dish.dishId
                    for dish in current.availability.dishes
                    if dish.status == "available"
                }
                if current.availability
                else set()
            )
            if any(
                dishes.get(card.dishId) != (card.name, card.unitPricePaise)
                or card.dishId not in available
                or card.subtotalPaise != card.quantity * card.unitPricePaise
                for card in recommended_cards
            ):
                raise ObsoleteMenu
        if selected_id is None:
            return None
        if current.availability is None:
            return "available"
        return next(
            (
                entry.status
                for entry in current.availability.dishes
                if entry.dishId == selected_id
            ),
            None,
        )

    def capture() -> str:
        check_active()
        text = (
            data.decode("utf-8")
            if content_type == "text/plain"
            else adapters.capture(data, content_type, language)
        ).strip()
        if not text or len(text) > 1000:
            raise ValueError("Invalid question length")
        return text

    def resolve_question(text: str) -> str:
        nonlocal selected_id, checked_status, recommended_cards
        check_active()
        selected = adapters.select(text, menu.dishes)
        if selected is None and recommend:
            recommendation = recommend(text)
            recommended_cards = recommendation.cards
            current_status()
            return recommendation.reply
        dish = next((dish for dish in menu.dishes if dish.id == selected), None)
        if selected is not None and dish is None:
            raise ValueError("Unapproved dish ID")
        selected_id = selected
        checked_status = current_status()
        if dish is None:
            return answer(None, language)
        if checked_status is None:
            raise PreviewUnavailable
        return answer_availability(dish, checked_status, language)

    def resolve(text: str) -> str:
        question, include_menu = split_menu_request(text)
        if not include_menu:
            return resolve_question(text)
        caption = resolve_question(question) if question else ""
        exclude = {card.dishId for card in recommended_cards}
        if selected_id and checked_status == "available":
            exclude.add(selected_id)
        listing = menu_listing(menu, language, exclude)
        recommended_cards.extend(listing.cards)
        current_status()
        return f"{caption} {listing.reply}".strip()

    def speak(caption: str) -> bytes:
        check_active()
        if content_type == "text/plain":
            return b""
        return adapters.speak(
            spoken_reply(caption, "mr" if language == "mr-IN" else "en"), language
        )

    result = run_turn(FixtureStages(capture, resolve, speak), graph=True)
    if current_status() != checked_status:
        raise ObsoleteMenu
    return result


async def watch_disconnect(request: Request, cancelled: Event) -> None:
    while not await request.is_disconnected():
        await asyncio.sleep(0.1)
    cancelled.set()


@router.post("/internal/voice-preview/turn", response_model=VoiceReply)
async def turn(
    request: Request, response: Response, language: Language = "mr-IN"
) -> VoiceReply:
    expected_token = os.environ.get("VOICE_PREVIEW_TOKEN")
    token = request.headers.get("x-voice-preview-token", "")
    mode_setting = os.environ.get("VOICE_PREVIEW_MODE", "off")
    if (
        not expected_token
        or not compare_digest(token.encode(), expected_token.encode())
        or mode_setting not in ("mock", "sarvam")
    ):
        raise HTTPException(404, "Voice preview is unavailable.")
    qr_code = request.headers.get("x-voice-preview-qr", "")
    if qr_code and not re.fullmatch(r"[A-Za-z0-9_-]{16}", qr_code):
        raise HTTPException(400, "Invalid menu QR code.")
    if active_turn.locked():
        raise HTTPException(429, "A test turn is already running.")
    content_type = request.headers.get("content-type", "").split(";", 1)[0].lower()
    if content_type not in AUDIO_FORMATS and content_type != "text/plain":
        raise HTTPException(415, "Unsupported recording format.")
    maximum = 4000 if content_type == "text/plain" else MAX_AUDIO_BYTES

    async with active_turn:
        data = bytearray()
        try:
            async with asyncio.timeout(8):
                async for chunk in request.stream():
                    if len(data) + len(chunk) > maximum:
                        raise HTTPException(413, "The question is too large.")
                    data.extend(chunk)
        except TimeoutError as error:
            raise HTTPException(408, "The question upload timed out.") from error
        if not data:
            raise HTTPException(400, "No question was received.")
        mode: Literal["mock", "sarvam"] = "mock" if mode_setting == "mock" else "sarvam"
        cancelled = Event()
        watcher = asyncio.create_task(watch_disconnect(request, cancelled))
        try:
            result = await run_in_threadpool(
                run_menu_turn,
                bytes(data),
                content_type,
                language,
                adapters_for(mode),
                cancelled,
                lambda locale: load_published_menu(locale, qr_code=qr_code),
                recommend=(
                    lambda question: request_recommendation(qr_code, question, language)
                )
                if mode == "sarvam"
                else None,
            )
        except PreviewUnavailable as error:
            raise HTTPException(
                503,
                "The menu, live availability or voice provider is unavailable. Try again or ask restaurant staff.",
            ) from error
        except ObsoleteMenu as error:
            raise HTTPException(
                409, "The menu or availability changed. Ask your question again."
            ) from error
        except CancelledTurn as error:
            raise HTTPException(409, "The turn was cancelled.") from error
        except (
            ApiError,
            SystemExit,
            URLError,
            OSError,
            IndexError,
            KeyError,
            TypeError,
            ValueError,
        ) as error:
            raise HTTPException(
                502, "The voice provider could not answer this question."
            ) from error
        finally:
            cancelled.set()
            watcher.cancel()

    response.headers["Cache-Control"] = "private, no-store"
    return VoiceReply(
        caption=result.reply,
        audioBase64=base64.b64encode(result.audio).decode(),
        stageMs=result.stage_ms,
        mode=mode,
        transcript=result.transcript
        if mode == "sarvam" and content_type in AUDIO_FORMATS
        else None,
    )
