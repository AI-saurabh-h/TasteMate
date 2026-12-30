"""The fail-safe guard: a food the guest rules out is never recommended."""

import json
import re

import pytest

from accuracy_cases import MENU, having, lacking, profile
from fake_menu_service import TOOLS
from menu_retrieval import MenuIndex, STOP
from negation import read
from test_text_turn import turn
from text_turn import MenuTools, run_text_turn
from text_turn_models import (
    Candidates,
    DinerGroup,
    Intent,
    Locale,
    TextReply,
    TurnMemory,
)

INDEX = MenuIndex(TOOLS.candidates(Intent(groups=[DinerGroup(id="p", size=1)]), 1))
INGREDIENTS = sorted(
    {
        item.strip().casefold()
        for dish in MENU.values()
        for item in str(profile(dish)["ingredients"]).split(",")
    }
)
TEMPLATES = [
    "What do you have which doesn’t contain {}?",
    "what do you have which doesnt contain {}",
    "Suggest something that does not include any {}",
    "Show me dishes not containing {}",
    "Which main course doesn't really have {} in it?",
    "Something under ₹100 that doesn't have {}",
    "Anything but {}",
    "I don't like {}, what do you suggest?",
    "I hate {}. Recommend something",
    "I don't want {}, suggest something",
    "What do you have other than {}?",
    "Suggest a dish that isn't {}",
    "Any {}-free dishes?",
    "Skip the {}, what else is good?",
    "Something with no {} please",
    "Show dishes without {}",
    "Recommend something spicy but not {}",
]


def ask(question: str, locale: Locale = "en") -> TextReply:
    return run_text_turn(turn(question, locale), TOOLS)


def shown(reply: TextReply) -> set[str]:
    return {card.dishId for card in reply.cards}


@pytest.mark.parametrize("template", TEMPLATES)
def test_no_ingredient_is_recommended_after_being_ruled_out(template: str) -> None:
    for ingredient in INGREDIENTS:
        reply = ask(template.format(ingredient))
        assert shown(reply) <= lacking(ingredient), (ingredient, reply.reply)


def talk(*questions: str, locale: Locale = "en") -> list[TextReply]:
    replies, memory = [], TurnMemory()
    for question in questions:
        request = turn(question, locale)
        request.memory = memory
        replies.append(run_text_turn(request, TOOLS))
        memory = replies[-1].memory
    return replies


OTHER_LANGUAGES: list[tuple[str, Locale]] = [
    ("{} के बिना कुछ बताइए", "hi"),
    ("बिना {} का कुछ दिखाओ", "hi"),
    ("जिसमें {} ना हो ऐसा कुछ बताओ", "hi"),
    ("मुझे {} पसंद नहीं, कुछ सुझाओ", "hi"),
    ("मुझे {} नहीं चाहिए, कुछ और बताओ", "hi"),
    ("{} छोड़कर क्या है?", "hi"),
    ("{} नसलेलं काहीतरी सुचवा", "mr"),
    ("{} सोडून काय आहे?", "mr"),
    ("{}शिवाय काय आहे?", "mr"),
    ("मला {} आवडत नाही, काहीतरी सुचवा", "mr"),
    ("{} नको, दुसरं काहीतरी सुचवा", "mr"),
]
ROMAN: list[tuple[str, Locale]] = [
    ("jisme {} na ho aisa kuch batao", "hi"),
    ("{} ke bina kuch batao", "hi"),
    ("mujhe {} pasand nahi, kuch suggest karo", "hi"),
    ("mujhe {} nahi chahiye", "hi"),
    ("mala {} nako, kahitari suchva", "mr"),
]


@pytest.mark.parametrize("template", [t for t in TEMPLATES if "under" not in t])
def test_every_wording_gets_an_answer(template: str) -> None:
    reply = ask(template.format("paneer"))
    assert shown(reply), reply.reply
    assert "don’t list paneer" in reply.reply


@pytest.mark.parametrize(("template", "locale"), OTHER_LANGUAGES)
def test_hindi_and_marathi_exclusions(template: str, locale: Locale) -> None:
    reply = ask(template.format("पनीर"), locale)
    assert shown(reply) and shown(reply) <= lacking("paneer"), reply.reply
    assert "पनीर" in reply.reply.split("।")[-2] + reply.reply.split("।")[-1]


@pytest.mark.parametrize(("template", "locale"), ROMAN)
def test_roman_script_exclusions(template: str, locale: Locale) -> None:
    for ingredient in ("paneer", "onion", "potato", "tomato"):
        reply = ask(template.format(ingredient), locale)
        assert shown(reply) and shown(reply) <= lacking(ingredient), reply.reply


def test_unknown_word_in_a_list_is_not_dropped() -> None:
    for question, locale in (
        ("Show me dishes without paneer or zorblat", "en"),
        ("झुंबर और पनीर के बिना कुछ बताओ", "hi"),
    ):
        reply = ask(question, "hi" if locale == "hi" else "en")
        assert not shown(reply) and "₹" not in reply.reply


@pytest.mark.parametrize(
    ("listed", "names"),
    [
        ("onion or garlic", ("onion", "garlic")),
        ("paneer, potato or tomato", ("paneer", "potato", "tomato")),
        ("paneer or potato", ("paneer", "potato")),
    ],
)
def test_every_item_in_a_list_is_excluded(listed: str, names: tuple[str, ...]) -> None:
    reply = ask(f"Show me dishes that don't contain {listed}")
    assert shown(reply) and shown(reply) <= lacking(*names)


def test_exclusion_is_found_even_when_budget_hides_those_dishes() -> None:
    reply = ask("Something under ₹100 that doesn't contain paneer")
    assert shown(reply) and shown(reply) <= lacking("paneer")


def test_excluded_and_wanted_ingredients_are_kept_apart() -> None:
    reply = ask("Something with potato that doesn't contain peas")
    assert shown(reply) and shown(reply) <= having("potato") & lacking("peas")


@pytest.mark.parametrize("word", ["zorblat", "masala", "makhani"])
def test_unknown_or_name_only_words_are_not_ignored(word: str) -> None:
    reply = ask(f"What doesn't contain {word}?")
    assert not reply.cards and "won’t guess" in reply.reply


def test_allergen_notes_extend_an_exclusion() -> None:
    reply = ask("Show me something that doesn't contain milk")
    assert not any(
        re.search(r"\bmilk\b", str(profile(MENU[key])["allergens"]))
        for key in shown(reply)
    )


@pytest.mark.parametrize(
    "question",
    [
        "I want something in paneer that is not spicy",
        "Not this one, a paneer dish please",
        "I don't mind, suggest a paneer dish",
        "No, suggest a paneer dish",
        "Why not suggest a paneer dish",
        "I don't have much time, suggest a paneer dish",
        "मला पनीरमध्ये काहीतरी सुचवा, जास्त तिखट नको",
        "Suggest a paneer dish",
    ],
)
def test_harmless_negations_exclude_nothing(question: str) -> None:
    reading = read(question, INDEX)
    assert not reading.found and not reading.unclear


def test_two_negations_make_a_request() -> None:
    reply = ask("Don't show me dishes without paneer")
    assert shown(reply) and shown(reply) <= having("paneer")


@pytest.mark.parametrize(
    "question",
    [
        "No spicy food please",
        "I don't want anything spicy",
        "Nothing spicy, and without paneer",
        "I can't have anything too spicy, suggest something",
    ],
)
def test_ruled_out_heat_is_not_dropped(question: str) -> None:
    reply = ask(question)
    assert reply.outcome != "staff_handoff"
    for key in shown(reply):
        assert int(str(profile(MENU[key])["heat"])) <= 4, reply.reply


def test_ruled_out_dish_is_skipped_but_not_its_ingredients() -> None:
    first, second = talk("I don't want paneer tikka", "Suggest something rich")
    assert shown(first) and "paneer-tikka" not in shown(first) | shown(second)
    assert "paneer-butter-masala" in shown(second) | shown(first)


def test_recipe_changes_go_to_staff() -> None:
    for question in ("Paneer Tikka without onion", "I'll have naan, no butter"):
        reply = ask(question)
        assert reply.outcome == "staff_handoff" and not reply.cards


def test_exclusion_lasts_for_the_session_and_can_be_withdrawn() -> None:
    replies = talk(
        "What do you have without paneer?",
        "Something rich",
        "What else do you have?",
        "Suggest a main course",
        "Something filling",
        "What about a snack?",
        "Something rich",
        "Paneer is fine now",
    )
    for reply in replies[:-1]:
        assert shown(reply) <= lacking("paneer"), reply.reply
        assert reply.memory.excludedKeys
    assert not replies[-1].memory.excludedKeys
    assert shown(replies[-1]) <= having("paneer") and shown(replies[-1])


def test_memory_holds_menu_keys_not_guest_words() -> None:
    reply = ask("I hate paneer. Recommend something")
    assert "paneer" not in reply.memory.model_dump_json(exclude={"lastShownDishIds"})


def test_exclusions_add_up_across_turns() -> None:
    last = talk("Something without paneer", "and no potato", "What else?")[-1]
    assert shown(last) and shown(last) <= lacking("paneer", "potato")


def test_an_excluded_dish_can_still_be_looked_up() -> None:
    last = talk("Something without paneer", "How much is Paneer Tikka?")[-1]
    assert shown(last) == {"paneer-tikka"} and "₹220" in last.reply
    assert last.memory.excludedKeys


def test_no_match_names_the_ingredients_left_out() -> None:
    reply = ask(
        "Something without wheat, rice, potato, tomato, onion and paneer under ₹100"
    )
    assert not reply.cards and "wheat, rice" in reply.reply


def test_wanted_food_beyond_the_budget_is_not_replaced() -> None:
    reply = ask("A paneer dish under ₹100")
    assert not reply.cards and "paneer" in reply.reply


@pytest.mark.parametrize("mode", ["hostile", "ideal"])
def test_a_model_cannot_bring_back_a_ruled_out_food(
    monkeypatch: pytest.MonkeyPatch, mode: str
) -> None:
    monkeypatch.setenv("TEXT_PROVIDER_MODE", "gemini")

    def model(task: str, prompt: dict[str, object], timeout: float) -> str:
        paneer = ["paneer-tikka", "palak-paneer"] if mode == "hostile" else []
        menu = prompt.get("menu")
        assert isinstance(menu, dict) and not any("paneer" in key for key in menu)
        return json.dumps(
            {
                "preferences": ["paneer"] if paneer else [],
                "texture": None,
                "subject": [],
                "suggestions": [key for key in paneer if key in menu],
                "detail": None,
                "caution": False,
                "menuTerm": "paneer" if paneer else None,
                "opening": "try DISH",
            }
        )

    for question in ("Anything but paneer", "I don't like paneer, what is good?"):
        reply = run_text_turn(turn(question), TOOLS, model)
        assert shown(reply) and shown(reply) <= lacking("paneer"), reply.reply


def test_an_older_menu_service_cannot_let_a_ruled_out_food_through() -> None:
    def ignores_exclusions(intent: Intent, timeout: float) -> Candidates:
        return TOOLS.candidates(
            intent.model_copy(update={"excludedIngredients": None}), timeout
        )

    tools = MenuTools(ignores_exclusions, TOOLS.check)
    reply = run_text_turn(turn("Something rich without paneer"), tools)
    assert shown(reply) and shown(reply) <= lacking("paneer")


@pytest.mark.parametrize(
    ("first", "second"), [("Samosa", "Vada Pav"), ("Rajma", "Chana Masala")]
)
@pytest.mark.parametrize(
    "template",
    [
        "Which is spicier, {} or {}?",
        "Which one is spicier {} or {}?",
    ],
)
def test_comparing_heat_keeps_both_dishes(
    template: str, first: str, second: str
) -> None:
    reply = ask(template.format(first, second))
    ids = {str(d["id"]) for d in MENU.values() if d["name"] in (first, second)}
    assert shown(reply) == ids
    assert f"{second} is spicier" in reply.reply


def test_stop_words_do_not_hide_ingredients() -> None:
    assert not STOP & set(INGREDIENTS)
