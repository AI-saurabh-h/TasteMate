from threading import Event

import pytest

from menu_voice import (
    CancelledTurn,
    Dish,
    Menu,
    ObsoleteMenu,
    VoiceAdapters,
    fake_audio,
    run_menu_turn,
)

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
    assert result.audio.startswith(b"RIFF")
    assert set(result.stage_ms) == {"capture", "resolve_and_validate", "release"}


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
    from menu_voice import Availability, AvailableDish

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
    from menu_voice import Availability, AvailableDish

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
