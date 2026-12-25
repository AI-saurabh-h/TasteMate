from threading import Event

import pytest

from menu_voice import (
    Availability,
    AvailableDish,
    CancelledTurn,
    Dish,
    Menu,
    ObsoleteMenu,
    PreviewChatReply,
    VoiceAdapters,
    fake_audio,
    run_menu_turn,
    select_preview_dish,
)
from text_turn_models import MenuCard

PANEER = Dish(id="paneer", name="पनीर टिक्का", pricePaise=12550)


def test_spoken_amount_is_from_the_published_menu() -> None:
    spoken: list[str] = []

    def speak(reply: str, _language: str) -> bytes:
        spoken.append(reply)
        return fake_audio()

    result = run_menu_turn(
        b"sample",
        "audio/webm",
        "mr-IN",
        VoiceAdapters(
            lambda *_: "पनीर टिक्का किती?",
            lambda *_: "paneer",
            speak,
        ),
        Event(),
        lambda _: Menu(version=1, dishes=[PANEER]),
    )
    assert spoken == ["मेनूमध्ये पनीर टिक्का ची किंमत 125 रुपये आणि 50 पैसे आहे."]
    assert result.reply == spoken[0]
    assert result.transcript == "पनीर टिक्का किती?"
    assert result.audio.startswith(b"RIFF")
    assert set(result.stage_ms) == {"capture", "resolve_and_validate", "release"}


@pytest.mark.parametrize(
    ("question", "dish_id"),
    [
        ("मसाला डोसा किती रुपयांना आहे?", "dosa"),
        ("मसाला डोशाची किंमत किती आहे?", "dosa"),
        ("डाळ तडक्याची किंमत किती आहे?", "dal"),
        ("डाळ तडका, किती रुपये?", "dal"),
        ("पनीर टिक्का", "paneer"),
        ("पनीर टिक्का मला सुरक्षित आहे का?", None),
    ],
)
def test_named_marathi_price_lookup_uses_the_published_menu(
    question: str, dish_id: str | None
) -> None:
    menu = [
        PANEER,
        Dish(id="dosa", name="मसाला डोसा", pricePaise=13500),
        Dish(id="dal", name="डाळ तडका", pricePaise=14500),
    ]
    assert select_preview_dish(question, menu) == dish_id


def test_conflicting_published_dish_names_do_not_return_a_price() -> None:
    duplicate = PANEER.model_copy(update={"id": "second-paneer", "pricePaise": 18500})
    assert select_preview_dish("पनीर टिक्का किती?", [PANEER, duplicate]) is None


@pytest.mark.parametrize(
    "transcript",
    [
        "कोणतीतरी स्पीडिश रेकमेंड करा.",
        "मला काहीतरी क्रिस्पी खायचं आहे.",
        "माझ्यासाठी हलकं काही आहे का?",
        "पनीर टिक्का मला सुरक्षित आहे का?",
    ],
)
def test_every_non_lookup_transcript_uses_checked_chat(transcript: str) -> None:
    chat_reply = "Guest graph fixture response"

    def recommend(question: str) -> PreviewChatReply:
        assert question == transcript
        return PreviewChatReply(reply=chat_reply)

    result = run_menu_turn(
        b"fixture",
        "audio/webm",
        "mr-IN",
        VoiceAdapters(
            lambda *_: transcript, select_preview_dish, lambda *_: fake_audio()
        ),
        Event(),
        lambda _: Menu(version=1, dishes=[PANEER]),
        recommend=recommend,
    )
    assert result.reply == chat_reply


def test_combined_voice_question_recommends_then_lists_other_available_prices() -> None:
    dosa = Dish(id="dosa", name="मसाला डोसा", pricePaise=13500)
    lassi = Dish(id="lassi", name="आंब्याची लस्सी", pricePaise=11000)
    menu = Menu(
        version=3,
        dishes=[dosa, lassi, PANEER],
        availability=Availability(
            version=3,
            dishes=[
                AvailableDish(dishId=dosa.id, status="available"),
                AvailableDish(dishId=lassi.id, status="available"),
                AvailableDish(dishId=PANEER.id, status="sold_out"),
            ],
        ),
    )
    heard = "काहीतरी क्रिस्पी खायचं आहे. तुमच्याकडे कोणते कोणते डिश आहे आणि किती रुपयाला आहे?"
    spoken: list[str] = []

    def recommend(question: str) -> PreviewChatReply:
        assert question == "काहीतरी क्रिस्पी खायचं आहे"
        return PreviewChatReply(
            reply="मसाला डोसा कुरकुरीत आहे. मेनूमधली किंमत ₹135 आहे.",
            cards=[
                MenuCard(
                    dishId=dosa.id,
                    name=dosa.name,
                    quantity=1,
                    unitPricePaise=13500,
                    subtotalPaise=13500,
                )
            ],
        )

    def speak(caption: str, _language: str) -> bytes:
        spoken.append(caption)
        return fake_audio()

    result = run_menu_turn(
        b"fixture",
        "audio/webm",
        "mr-IN",
        VoiceAdapters(lambda *_: heard, select_preview_dish, speak),
        Event(),
        lambda _: menu,
        recommend=recommend,
    )
    assert result.reply.count("मसाला डोसा") == 1
    assert "आंब्याची लस्सी ₹110" in result.reply
    assert "पनीर टिक्का" not in result.reply
    assert "आंब्याची लस्सी 110 रुपये" in spoken[0] and ".00" not in spoken[0]


def test_recommendation_changed_during_speech_is_withheld() -> None:
    available = Availability(
        version=1, dishes=[AvailableDish(dishId=PANEER.id, status="available")]
    )
    sold_out = Availability(
        version=1, dishes=[AvailableDish(dishId=PANEER.id, status="sold_out")]
    )
    reads = iter([available, available, sold_out])
    with pytest.raises(ObsoleteMenu):
        run_menu_turn(
            b"fixture",
            "audio/webm",
            "mr-IN",
            VoiceAdapters(
                lambda *_: "एखादा पदार्थ सुचवा", lambda *_: None, lambda *_: fake_audio()
            ),
            Event(),
            lambda _: Menu(version=1, dishes=[PANEER], availability=next(reads)),
            recommend=lambda _: PreviewChatReply(
                reply="मेनू किमतींची बेरीज ₹125.50.",
                cards=[
                    MenuCard(
                        dishId=PANEER.id,
                        name=PANEER.name,
                        quantity=1,
                        unitPricePaise=12550,
                        subtotalPaise=12550,
                    )
                ],
            ),
        )


def test_invalid_model_selection_never_reaches_synthesis() -> None:
    def speak(_reply: str, _language: str) -> bytes:
        pytest.fail("Unknown dishes must not reach speech synthesis.")

    with pytest.raises(ValueError, match="Unapproved dish ID"):
        run_menu_turn(
            b"sample",
            "audio/webm",
            "en-IN",
            VoiceAdapters(
                lambda *_: "Which is cheapest?", lambda *_: "unpublished", speak
            ),
            Event(),
            lambda _: Menu(version=1, dishes=[PANEER]),
        )


def test_cancellation_and_stale_menu_are_checked_before_speech() -> None:
    cancelled = Event()

    def select(_text: str, _dishes: list[Dish]) -> str:
        cancelled.set()
        return "paneer"

    def speak(_reply: str, _language: str) -> bytes:
        pytest.fail("Cancelled or obsolete turns must not reach speech synthesis.")

    with pytest.raises(CancelledTurn):
        run_menu_turn(
            b"sample",
            "audio/webm",
            "mr-IN",
            VoiceAdapters(lambda *_: "paneer price", select, speak),
            cancelled,
            lambda _: Menu(version=1, dishes=[PANEER]),
        )

    versions = iter([1, 2])
    with pytest.raises(ObsoleteMenu):
        run_menu_turn(
            b"sample",
            "audio/webm",
            "mr-IN",
            VoiceAdapters(lambda *_: "paneer price", lambda *_: "paneer", speak),
            Event(),
            lambda _: Menu(version=next(versions), dishes=[PANEER]),
        )


def test_text_fallback_does_not_synthesize() -> None:
    def speak(_reply: str, _language: str) -> bytes:
        pytest.fail("Typed questions must not incur synthesis.")

    result = run_menu_turn(
        b"paneer price",
        "text/plain",
        "en-IN",
        VoiceAdapters(lambda *_: "", lambda *_: "paneer", speak),
        Event(),
        lambda _: Menu(version=1, dishes=[PANEER]),
    )
    assert "125 rupees and 50 paise" in result.reply
    assert result.audio == b""


def test_sold_out_dish_is_named_without_offering_price() -> None:
    menu = Menu(
        version=1,
        dishes=[PANEER],
        availability=Availability(
            version=1, dishes=[AvailableDish(dishId=PANEER.id, status="sold_out")]
        ),
    )
    spoken: list[str] = []

    def speak(reply: str, _language: str) -> bytes:
        spoken.append(reply)
        return fake_audio()

    result = run_menu_turn(
        b"sample",
        "audio/webm",
        "en-IN",
        VoiceAdapters(lambda *_: "paneer", lambda *_: PANEER.id, speak),
        Event(),
        lambda _: menu,
    )
    assert result.reply == f"{PANEER.name} is currently sold out."
    assert spoken == [result.reply]


def test_recheck_rejects_answer_if_stock_changed_during_synthesis() -> None:
    available = AvailableDish(dishId=PANEER.id, status="available")
    sold_out = AvailableDish(dishId=PANEER.id, status="sold_out")
    reads = iter([available, available, sold_out])
    with pytest.raises(ObsoleteMenu):
        run_menu_turn(
            b"sample",
            "audio/webm",
            "en-IN",
            VoiceAdapters(
                lambda *_: "paneer", lambda *_: PANEER.id, lambda *_: fake_audio()
            ),
            Event(),
            lambda _: Menu(
                version=1,
                dishes=[PANEER],
                availability=Availability(version=1, dishes=[next(reads)]),
            ),
        )
