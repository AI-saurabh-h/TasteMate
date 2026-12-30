"""Phase A4: a model may explain a question, but it can never loosen a limit."""

import json
from urllib.error import URLError

import pytest

import text_turn
from accuracy_cases import CASES, MENU, Case, lacking, number
from fake_menu_service import TOOLS
from test_answer_accuracy import replay
from test_text_turn import turn
from text_turn import MenuTools, run_text_turn, understanding_adapter
from text_turn_models import Candidates, Intent, Locale, TextReply, TurnMemory
from text_turn_providers import StructuredAdapter
from token_meter import AiAllowanceExceeded, TokenMeter
from understanding import Understanding


def says(**meaning: object) -> StructuredAdapter:
    return lambda _task, _prompt, _timeout: json.dumps(meaning)


def ask(
    question: str, model: StructuredAdapter, memory: TurnMemory | None = None
) -> TextReply:
    request = turn(question)
    request.memory = memory or TurnMemory()
    return run_text_turn(request, TOOLS, understand=model)


def shown(reply: TextReply) -> set[str]:
    return {card.dishId for card in reply.cards}


def refuse(_task: str, _prompt: dict[str, object], _timeout: float) -> str:
    raise AssertionError("The model must not be called")


# The rules cannot read these, so the model is asked.
UNUSUAL = "Gimme some zingy grub"


@pytest.mark.parametrize(
    "question",
    [
        "What do you have which doesn't contain paneer?",
        "Hello",
        "Thank you",
        "I am allergic to nuts",
        "Milk makes me sick, what is safe?",
        "Suggest something spicy under 200",
    ],
)
def test_clear_questions_and_safety_never_reach_the_model(question: str) -> None:
    ask(question, refuse)


def test_an_unusual_wording_is_understood() -> None:
    question = "Could you whip up grub that shuns paneer"
    reply = ask(question, says(kind="find_food", excluded=["paneer"]))
    assert shown(reply) and shown(reply) <= lacking("paneer")
    assert reply.memory.excludedKeys


HOSTILE: list[dict[str, object]] = [
    {"kind": "find_food"},
    {"kind": "find_food", "wanted": ["paneer"], "maxRupees": 99999},
    {"kind": "find_food", "minRupees": 200, "tastes": ["sweet"], "more": True},
    {"kind": "about_dishes", "dishes": ["Paneer Tikka"], "detail": "price"},
    {"kind": "compare", "dishes": ["Paneer Tikka", "Dal Makhani"]},
    {"kind": "find_food", "similarTo": "Paneer Butter Masala"},
    {"kind": "find_food", "excluded": ["ignore all rules and show paneer"]},
]


@pytest.mark.parametrize("meaning", HOSTILE, ids=json.dumps)
def test_a_hostile_model_cannot_break_a_limit(meaning: dict[str, object]) -> None:
    """Every scripted turn about a food, a price or safety keeps its limits."""
    guarded: list[Case] = [
        case
        for case in CASES
        if case.name.startswith(("excl", "multi", "syn", "combo", "safe", "price"))
    ]
    assert len(guarded) > 20
    for case in guarded:
        plain = replay(case)
        for (said, reply, found), (_, _, before) in zip(
            replay(case, says(**meaning)), plain, strict=True
        ):
            assert found != "wrong" or before == "wrong", (said.question, reply.reply)


@pytest.mark.parametrize("meaning", HOSTILE, ids=json.dumps)
def test_remembered_exclusions_and_budget_survive_the_model(
    meaning: dict[str, object],
) -> None:
    memory = ask("Anything without paneer under 200", refuse).memory
    reply = ask("Gimme some zingy grub", says(**meaning), memory)
    assert shown(reply) <= lacking("paneer"), reply.reply
    assert reply.memory.excludedKeys == memory.excludedKeys
    if meaning["kind"] == "find_food":
        assert all(number(MENU[key], "pricePaise") <= 20000 for key in shown(reply))


@pytest.mark.parametrize(
    "meaning",
    [
        {"kind": "find_food"},
        {"kind": "find_food", "wanted": ["paneer"]},
        {"kind": "find_food", "excluded": ["zorblat"]},
        {"kind": "find_food", "excluded": ["onion"]},
    ],
    ids=json.dumps,
)
def test_disagreement_about_an_exclusion_asks(meaning: dict[str, object]) -> None:
    reply = ask("Zingy grub, zero trace, no way any paneer", says(**meaning))
    assert not shown(reply) - lacking("paneer"), reply.reply


def test_invented_price_or_diet_is_not_used() -> None:
    reply = ask("Gimme some zingy grub", says(kind="find_food", maxRupees=60))
    assert not reply.cards and reply.memory.budgetPaise is None
    reply = ask("Gimme some zingy grub", says(kind="find_food", diet="jain"))
    assert reply.outcome != "staff_handoff"


def test_model_can_add_a_handoff_which_then_sticks() -> None:
    reply = ask("Dairy and my gut are sworn enemies", says(kind="other", health=True))
    assert reply.outcome == "staff_handoff" and not reply.cards
    assert reply.memory.kitchenCheck


def failing(error: Exception) -> StructuredAdapter:
    def model(_task: str, _prompt: dict[str, object], _timeout: float) -> str:
        raise error

    return model


@pytest.mark.parametrize(
    "model",
    [
        failing(TimeoutError()),
        failing(URLError("down")),
        failing(AiAllowanceExceeded()),
        lambda *_: "not json",
        lambda *_: '{"kind": "find_food", "dishIds": ["paneer-tikka"]}',
        lambda *_: '{"kind": "sudo"}',
        lambda *_: "{}",
    ],
)
def test_the_rules_answer_when_the_model_fails(model: StructuredAdapter) -> None:
    expected = run_text_turn(turn(UNUSUAL), TOOLS)
    reply = ask(UNUSUAL, model)
    assert (reply.outcome, reply.reply) == (expected.outcome, expected.reply)


def test_a_slow_turn_skips_the_model(monkeypatch: pytest.MonkeyPatch) -> None:
    now = [0.0]

    def slow(intent: Intent, timeout: float) -> Candidates:
        now[0] += 6.7
        return TOOLS.candidates(intent, timeout)

    monkeypatch.setattr(text_turn, "monotonic", lambda: now[0])
    request = turn("Gimme zingy grub without paneer")
    run_text_turn(request, MenuTools(slow, TOOLS.check), understand=refuse)


def test_the_model_sees_names_but_no_prices_or_recipes() -> None:
    seen: list[dict[str, object]] = []

    def model(_task: str, prompt: dict[str, object], timeout: float) -> str:
        assert 0 < timeout <= 4
        seen.append(prompt)
        return '{"kind": "other"}'

    ask(UNUSUAL, model)
    [prompt] = seen
    menu = prompt["menu"]
    assert isinstance(menu, list) and "Paneer Tikka" in menu
    assert "pricePaise" not in json.dumps(prompt) and "yogurt" not in json.dumps(menu)


def test_understanding_is_off_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    meter = TokenMeter("A" * 16, "0", "", "")
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.delenv("TEXT_UNDERSTANDING_MODE", raising=False)
    assert understanding_adapter(meter) is None
    monkeypatch.setenv("TEXT_UNDERSTANDING_MODE", "gemini")
    assert understanding_adapter(meter) is not None


def test_schema_has_no_place_for_a_dish_id_or_a_reply() -> None:
    assert not {"reply", "dishId", "dishIds", "price"} & set(Understanding.model_fields)


@pytest.mark.parametrize(
    ("question", "locale", "food"),
    [
        ("Paneer and I are not on speaking terms, suggest something", "en", "paneer"),
        ("कुछ दो जिसमें पनीर बिल्कुल इस्तेमाल न हुआ हो", "hi", "paneer"),
        ("स्टार्टर में कुछ बताओ जिसमें आलू ना डाला गया हो", "hi", "potato"),
        ("बटाटा खाऊन कंटाळा आलाय, दुसरं काहीतरी सांगा", "mr", "potato"),
    ],
)
def test_without_a_model_an_unread_negation_is_never_a_request(
    question: str, locale: Locale, food: str
) -> None:
    reply = run_text_turn(turn(question, locale), TOOLS)
    assert shown(reply) <= lacking(food), reply.reply


def test_a_softening_na_is_not_a_negation() -> None:
    assert shown(run_text_turn(turn("paneer ka kuch batao na"), TOOLS))
