"""Short guest conversations, with a new session per example and no network."""

import pytest
from typing import NoReturn
from test_text_turn import turn
from test_waiter import TOOLS, fetch, verify
from text_turn import MenuTools, is_praise, run_text_turn
from text_turn_models import Intent, Candidates, Locale


@pytest.mark.parametrize(
    ("locale", "praise", "expected"),
    [
        ("mr", "हा, गुड गुड गुड आन्सर.", "धन्यवाद"),
        ("mr", "I said good answer", "धन्यवाद"),
        ("mr", "हो, छान उत्तर", "धन्यवाद"),
        ("hi", "हाँ, बहुत अच्छा जवाब", "शुक्रिया"),
        ("en", "Great answer, thanks!", "Thank you"),
        ("en", "Nice!", "Thank you"),
    ],
)
def test_praise_preserves_dish_context(
    locale: Locale, praise: str, expected: str
) -> None:
    first = run_text_turn(turn("How much is Masala Dosa?"), TOOLS)
    follow = turn(praise, locale)
    follow.memory = first.memory

    def unexpected_menu_call(*args: object) -> NoReturn:
        pytest.fail("Praise must not trigger a menu query")

    answer = run_text_turn(
        follow, MenuTools(unexpected_menu_call, unexpected_menu_call)
    )
    assert expected in answer.reply and not answer.cards
    assert answer.memory.lastShownDishIds == first.memory.lastShownDishIds
    assert answer.memory.lastOfferIds == first.memory.lastOfferIds
    next_turn = turn("How much is it?")
    next_turn.memory = answer.memory
    assert [card.dishId for card in run_text_turn(next_turn, TOOLS).cards] == ["dosa"]


def test_praise_with_food_request_is_not_swallowed() -> None:
    assert not is_praise("Good answer, what about Masala Dosa?")


@pytest.mark.parametrize(
    "conversation",
    [
        [("Hello", "Welcome"), ("Hi", "Hi again")],
        [("I'm not sure", "spicy or mild"), ("something spicy", "Masala Dosa")],
        [
            ("I have a peanut allergy", "kitchen"),
            ("recommend something light", "kitchen"),
        ],
        [
            ("Are you a real person?", "AI menu assistant"),
            ("Do you have pizza?", "current menu"),
            ("how much is Masala Dosa", "₹135"),
        ],
        [
            ("something light for two under ₹500", "Masala Dosa"),
            ("what's the weather?", "picking something"),
            ("something else", "Upma"),
        ],
    ],
)
def test_guest_conversation(conversation: list[tuple[str, str]]) -> None:
    request = turn("hello")
    for question, expected in conversation:
        request.question = question
        answer = run_text_turn(request, TOOLS)
        assert expected in answer.reply
        assert answer.reply.count("?") <= 1
        if expected == "kitchen":
            assert not answer.cards and answer.memory.kitchenCheck
            assert "peanut" not in answer.memory.model_dump_json()
        request.memory = answer.memory
    if "weather" in conversation[1][0]:
        assert request.memory.partySize == 2 and request.memory.budgetPaise == 50000


@pytest.mark.parametrize(
    ("utterance", "locale", "reason"),
    [("मला काहीतरी crispy हवंय", "mr", "खुसखुशीत"), ("मुझे कुछ crispy चाहिए", "hi", "खस्ता")],
)
def test_code_switch(utterance: str, locale: Locale, reason: str) -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = fetch(intent, timeout)
        dish = batch.groups[0].dishes[0]
        dish.id, dish.name = "samosa", "Samosa"
        dish.profile.update(
            texture="a crisp, flaky shell with a soft potato and pea filling",
            recommendation={"demo": {"tags": []}},
        )
        batch.groups[0].dishes = [dish]
        return batch

    answer = run_text_turn(turn(utterance, locale), MenuTools(menu, verify))
    assert (
        "समोसा" in answer.reply and reason in answer.reply and "crispy" in answer.reply
    )
    assert "मी सुचवेन" not in answer.reply


def test_generated_words_cannot_add_menu_claims() -> None:
    from text_waiter import spoken_offer

    assert spoken_offer("मग DISH घेऊन बघा", "समोसा", "mr") == "मग समोसा घेऊन बघा"
    assert (
        spoken_offer("In that case, try DISH", "Samosa", "en")
        == "In that case, try Samosa"
    )
    for claim in (
        "DISH is nut-free",
        "Try DISH for ₹5",
        "Try DISH and Pizza",
        "Try DISH DISH",
    ):
        assert not spoken_offer(claim, "Samosa", "en")


def test_budget_question_reads_single_portion_prices_once() -> None:
    answer = run_text_turn(turn("Something light under ₹500"), TOOLS)
    assert answer.memory.awaiting == "party_size" and answer.cards
    for card in answer.cards:
        assert answer.reply.count(card.name) == 1
        assert f"{card.name} (₹{card.unitPricePaise // 100})" in answer.reply
    assert "or Another option" not in answer.reply and ".." not in answer.reply


def test_pairing_follow_up_uses_previous_dish() -> None:
    first = run_text_turn(turn("How much is Masala Dosa?"), TOOLS)
    follow = turn("What would go with that?")
    follow.memory = first.memory
    answer = run_text_turn(follow, TOOLS)
    assert [card.dishId for card in answer.cards] == ["soup"]
