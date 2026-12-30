"""Adversarial searches over a changing outlet with no demo tags."""

import json
import pytest
from test_text_turn import turn
from test_waiter import verify
from text_turn import MenuTools, run_text_turn
from text_turn_models import Candidate, Candidates, CandidatesGroup, Intent, Locale


def catalog(intent: Intent, timeout: float) -> Candidates:
    dishes = [
        Candidate(
            id=f"item-{i}",
            name=f"Seasonal Recipe {i}",
            pricePaise=(100 + i) * 100,
            coversGroup=True,
            approvedPairing=False,
            suggestedQuantity=1,
            profile={"ingredients": f"produce{i}, salt", "texture": "flaky"},
        )
        for i in range(120)
    ]
    for i in range(116, 120):
        dish = dishes[i]
        dish.name = f"Garden Bowl {i}"
        dish.profile.update(
            ingredients="roasted squash, quinoa, green herbs",
            recommendation={"aliases": [f"बगीचा बाउल {i}", f"किनोआ बाउल {i}"]},
        )
    dishes = [
        d
        for d in dishes
        if d.id not in intent.excludeDishIds
        and (intent.budgetPaise is None or d.pricePaise <= intent.budgetPaise)
    ]
    return Candidates(
        menuVersion=9,
        availabilityRevision="b" * 64,
        status="ready",
        groups=[CandidatesGroup(groupId="party", dishes=dishes)],
    )


TOOLS = MenuTools(catalog, verify)


@pytest.mark.parametrize(
    "locale,question,more",
    [
        ("en", "Show me dishes with quinoa", "What else?"),
        ("hi", "किनोआ में क्या खाने के लिए है?", "और क्या है?"),
        ("mr", "किनोआमध्ये काय आहे?", "आणखी काय?"),
        ("hi", "quinoa mein kya hai?", "aur kuch?"),
    ],
)
def test_new_menu_ingredient_persists_across_turns(
    locale: Locale, question: str, more: str
) -> None:
    current = turn(question, locale)
    for expected in (["item-116", "item-117"], ["item-118", "item-119"], []):
        response = run_text_turn(current, TOOLS)
        assert [c.dishId for c in response.cards] == expected
        assert "quinoa" not in response.memory.model_dump_json()
        current.question = more
        current.memory = response.memory


def proposal(menu_term: str | None = None) -> str:
    return json.dumps(
        dict(
            preferences=[],
            texture=None,
            subject=[],
            suggestions=["item-0"],
            detail=None,
            caution=False,
            menuTerm=menu_term,
        )
    )


def test_retrieval_precedes_prompt_and_survives_wrong_ids(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("TEXT_PROVIDER_MODE", "gemini")
    seen: list[str] = []

    def wrong(task: str, prompt: dict[str, object], timeout: float) -> str:
        menu = prompt["menu"]
        assert isinstance(menu, dict)
        seen.extend(menu)
        return proposal()

    response = run_text_turn(turn("What dishes have quinoa?"), TOOLS, wrong)
    assert seen == [f"item-{i}" for i in range(116, 120)]
    assert [c.dishId for c in response.cards] == ["item-116", "item-117"]


def test_translated_ingredient_must_exist_in_current_menu(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("TEXT_PROVIDER_MODE", "gemini")

    def translate(task: str, prompt: dict[str, object], timeout: float) -> str:
        return proposal("squash" if "कद्दू" in str(prompt["question"]) else "unlisted")

    result = run_text_turn(turn("कद्दू में क्या है?", "hi"), TOOLS, translate)
    assert [c.dishId for c in result.cards] == ["item-116", "item-117"]
    assert not run_text_turn(turn("नाशपाती में क्या है?", "hi"), TOOLS, translate).cards


def test_named_dish_and_alias_have_verified_prices() -> None:
    for current in [
        turn("How much is Garden Bowl 119?"),
        turn("बगीचा बाउल 119 की कीमत क्या है?", "hi"),
    ]:
        response = run_text_turn(current, TOOLS)
        assert [c.dishId for c in response.cards] == ["item-119"]
        assert "219" in response.reply


def test_bad_suggestions_do_not_turn_a_missing_item_into_cheapest_dish(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("TEXT_PROVIDER_MODE", "gemini")

    def wrong(task: str, prompt: dict[str, object], timeout: float) -> str:
        return proposal()

    for current in [
        turn("Recommend truffle"),
        turn("ट्रफल में क्या है?", "hi"),
        turn("I want quinoa under ₹150"),
    ]:
        assert not run_text_turn(current, TOOLS, wrong).cards


def test_every_position_in_large_catalog_is_retrievable() -> None:
    for i in range(120):
        name = f"Seasonal Recipe {i}" if i < 116 else f"Garden Bowl {i}"
        response = run_text_turn(turn(f"Price of {name}"), TOOLS)
        assert [(c.dishId, c.unitPricePaise) for c in response.cards] == [
            (f"item-{i}", (100 + i) * 100)
        ]


def test_multiword_ingredient_cannot_span_two_distinct_ingredients() -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = catalog(intent, timeout)
        dishes = batch.groups[0].dishes
        dishes[0].profile["ingredients"] = "wheat bun, gram flour"
        dishes[80].profile["ingredients"] = "wheat flour, salt"
        return batch

    result = run_text_turn(
        turn("Show me dishes with wheat flour"), MenuTools(menu, verify)
    )
    assert [c.dishId for c in result.cards] == ["item-80"]


@pytest.mark.parametrize(
    "question,field",
    [
        ("कुछ मीठा चाहिए", "sweetness"),
        ("कुछ कुरकुरा चाहिए", "texture"),
        ("कुछ तीखा चाहिए", "heat"),
    ],
)
def test_taste_filters_on_menu_without_demo_metadata(question: str, field: str) -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = catalog(intent, timeout)
        if any(
            r.field == field and r.value == "crispy" and r.mode == "required"
            for r in intent.facts
        ) or any(
            r.field == field and r.mode == "required" and r.min >= 6
            for r in intent.tastes
        ):
            batch.groups[0].dishes = batch.groups[0].dishes[-1:]
            batch.groups[0].dishes[0].profile[field] = (
                "crispy" if field == "texture" else 8
            )
        return batch

    result = run_text_turn(turn(question, "hi"), MenuTools(menu, verify))
    assert [c.dishId for c in result.cards] == ["item-119"]


@pytest.mark.parametrize(
    "phrase", ["doesn't have", "does not contain", "doesn\u2019t include"]
)
@pytest.mark.parametrize(
    "template",
    [
        "What do you have in main course which {phrase} paneer?",
        "What do you have something which {phrase} paneer?",
        "I want something which {phrase} paneer.",
    ],
)
def test_main_course_excludes_paneer(phrase: str, template: str) -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = catalog(intent.model_copy(update={"excludeDishIds": []}), timeout)
        batch.groups[0].dishes = batch.groups[0].dishes[:3]
        for dish, name, ingredients in zip(
            batch.groups[0].dishes,
            ["Palak Paneer", "Vegetable Curry", "Dal Tadka"],
            ["paneer, spinach", "peas, carrots, paneer", "lentils, tomato"],
        ):
            dish.name = name
            dish.profile.update(ingredients=ingredients, course="main")
        batch.groups[0].dishes = [
            dish
            for dish in batch.groups[0].dishes
            if dish.id not in intent.excludeDishIds
        ]
        return batch

    result = run_text_turn(
        turn(template.format(phrase=phrase)),
        MenuTools(menu, verify),
    )
    assert [card.dishId for card in result.cards] == ["item-2"]
