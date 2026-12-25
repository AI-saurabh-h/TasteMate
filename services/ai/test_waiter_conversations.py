"""Short guest conversations, with a new session per example and no network."""

import pytest
from test_text_turn import turn
from test_waiter import TOOLS, fetch, verify
from text_turn import MenuTools, run_text_turn
from text_turn_models import Intent, Candidates, Locale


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
