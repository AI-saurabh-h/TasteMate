"""Shared ingredient names and families, and menus outside the demo."""

import json
from collections.abc import Iterator
from copy import deepcopy
from pathlib import Path
from typing import Any

import pytest

import fake_menu_service
import ingredient_vocabulary as vocabulary
from accuracy_cases import NO_DAIRY, having, lacking
from fake_menu_service import DISHES, TOOLS
from menu_retrieval import MenuIndex
from negation import read
from test_text_turn import turn
from text_turn import run_text_turn
from text_turn_models import DinerGroup, Intent, Locale, TextReply, TurnMemory

SHARED = Path(__file__).parents[2] / "packages" / "shared"
CASES = json.loads((SHARED / "ingredient-cases.json").read_text(encoding="utf-8"))
WITHOUT: dict[str, tuple[Locale, str]] = {
    "en": ("en", "What do you have without {}?"),
    "hi": ("hi", "{} के बिना कुछ बताओ"),
    "mr": ("mr", "{} नसलेले पदार्थ सांगा"),
    "hi-Latn": ("en", "{} ke bina kuch batao"),
    "mr-Latn": ("en", "{} nako, kahi suchva"),
}


def index() -> MenuIndex:
    everything = Intent(groups=[DinerGroup(id="party", size=1)])
    return MenuIndex(TOOLS.candidates(everything, 1))


def ask(
    question: str, locale: Locale = "en", memory: TurnMemory | None = None
) -> TextReply:
    request = turn(question, locale)
    request.memory = memory or request.memory
    return run_text_turn(request, TOOLS)


def shown(reply: TextReply) -> set[str]:
    return {card.dishId for card in reply.cards}


@pytest.mark.parametrize(("text", "direct", "families"), CASES["identify"])
def test_shared_cases(text: str, direct: list[str], families: list[str]) -> None:
    assert vocabulary.identify(text) == direct
    assert vocabulary.with_families(direct) == {*direct, *families}


@pytest.mark.parametrize("language", WITHOUT)
def test_every_name_is_understood_as_an_exclusion(language: str) -> None:
    menu, template = index(), WITHOUT[language][1]
    for item, entry in vocabulary.INGREDIENTS.items():
        for name in entry[language]:
            reading = read(template.format(name), menu)
            assert reading.terms == [entry["en"][0]], (item, name, reading)


@pytest.mark.parametrize("language", WITHOUT)
@pytest.mark.parametrize(
    ("item", "allowed"),
    [
        ("dairy", NO_DAIRY),
        ("milk", NO_DAIRY),
        ("wheat", lacking("wheat")),
        ("potato", lacking("potato")),
        ("onion", lacking("onion")),
        ("chickpea", lacking("chickpeas") & lacking("gram flour")),
    ],
)
def test_synonyms_leave_out_the_whole_family(
    language: str, item: str, allowed: frozenset[str]
) -> None:
    locale, template = WITHOUT[language]
    for name in vocabulary.INGREDIENTS[item][language]:
        reply = ask(template.format(name), locale)
        assert shown(reply) and shown(reply) <= allowed, (name, reply.reply)


def test_a_family_stays_ruled_out_for_its_members() -> None:
    first = ask("Something without dairy")
    later = ask("Show me a paneer dish", memory=first.memory)
    assert not shown(later), later.reply


@pytest.mark.parametrize(
    ("question", "locale"),
    [
        ("Show me something with aloo", "en"),
        ("मुझे आलू वाला कुछ चाहिए", "hi"),
        ("बटाट्यामध्ये काय आहे?", "mr"),
    ],
)
def test_a_wanted_ingredient_is_found_by_its_other_names(
    question: str, locale: Locale
) -> None:
    reply = ask(question, locale)
    assert shown(reply) and shown(reply) <= having("potato"), reply.reply


@pytest.fixture
def menu(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[dict[str, Any]]]:
    """A copy of the menu that a test may change."""
    dishes = deepcopy(DISHES)
    monkeypatch.setattr(fake_menu_service, "DISHES", dishes)
    yield dishes


def test_wording_depends_on_a_confirmed_list(menu: list[dict[str, Any]]) -> None:
    assert "don’t list paneer" in ask("Something without paneer").reply
    for dish in menu:
        dish["profile"]["recommendation"]["ingredientsComplete"] = True
    replies = [
        ask("Something without paneer").reply,
        ask("पनीर के बिना कुछ बताओ", "hi").reply,
        ask("पनीर नसलेले पदार्थ सांगा", "mr").reply,
    ]
    for text, words in zip(replies, ("full ingredient list", "पूरी सूची", "पूर्ण यादी")):
        assert words in text
    # One unconfirmed dish among the offers is enough to stay careful.
    for dish in menu[::2]:
        dish["profile"]["recommendation"]["ingredientsComplete"] = False
    reply = ask("Something without paneer")
    offered = [dish for dish in menu if dish["id"] in shown(reply)]
    confirmed = all(
        dish["profile"]["recommendation"]["ingredientsComplete"] for dish in offered
    )
    assert ("full ingredient list" in reply.reply) is confirmed


def test_a_manager_link_counts_as_the_ingredient(menu: list[dict[str, Any]]) -> None:
    for dish in menu:
        dish["profile"]["ingredients"] += ", house base"
        dish["profile"]["recommendation"]["ingredientLinks"] = [
            {"listed": "house base", "ingredientId": "mushroom"}
        ]
    assert not shown(ask("Something without mushroom"))


# Nothing here appears in the name tables for the demo menu.
OTHER = [
    ("bharta", "Baingan Bharta", "बैंगन भर्ता", "वांग्याचं भरीत", "brinjal, onion, tomato"),
    ("misal", "Misal Pav", "मिसल पाव", "मिसळ पाव", "sprouts, onion, wheat buns"),
    ("shrikhand", "Shrikhand", "श्रीखंड", "श्रीखंड", "hung curd, sugar, saffron"),
    ("solkadhi", "Solkadhi", "सोलकढ़ी", "सोलकढी", "kokum, coconut milk"),
]


@pytest.fixture
def other_menu(menu: list[dict[str, Any]]) -> list[dict[str, Any]]:
    del menu[len(OTHER) :]
    for dish, (key, name, hi, mr, ingredients) in zip(menu, OTHER):
        dish.update(id=key, name=mr, names={"en": name, "hi": hi, "mr": mr})
        profile = dish["profile"]
        profile.update(ingredients=ingredients, allergens="", heat=5)
        profile["recommendation"].update(aliases=[], pairingDishIds=[])
        profile["recommendation"]["demo"]["tags"] = []
    return menu


@pytest.mark.parametrize(
    ("question", "locale", "allowed"),
    [
        ("What doesn't contain dairy?", "en", {"bharta", "misal", "solkadhi"}),
        ("दूध के बिना कुछ बताओ", "hi", {"bharta", "misal", "solkadhi"}),
        ("दुधाशिवाय काहीतरी सांगा", "mr", {"bharta", "misal", "solkadhi"}),
        ("प्याज़ के बिना कुछ बताओ", "hi", {"shrikhand", "solkadhi"}),
        ("कांदा नसलेले पदार्थ सांगा", "mr", {"shrikhand", "solkadhi"}),
        ("मैदा नको, काहीतरी सुचवा", "mr", {"bharta", "shrikhand", "solkadhi"}),
    ],
)
def test_another_menu_applies_exclusions(
    other_menu: list[dict[str, Any]], question: str, locale: Locale, allowed: set[str]
) -> None:
    reply = ask(question, locale)
    assert shown(reply) and shown(reply) <= allowed, reply.reply
    names = {dish["id"]: dish["names"][locale] for dish in other_menu}
    assert all(card.name == names[card.dishId] for card in reply.cards)


@pytest.mark.parametrize(
    ("question", "locale", "name"),
    [
        ("How much is Baingan Bharta?", "en", "Baingan Bharta"),
        ("बैंगन भर्ता कितने का है?", "hi", "बैंगन भर्ता"),
        ("वांग्याचं भरीत कितीला आहे?", "mr", "वांग्याचं भरीत"),
    ],
)
def test_another_menu_is_named_in_the_guests_language(
    other_menu: list[dict[str, Any]], question: str, locale: Locale, name: str
) -> None:
    reply = ask(question, locale)
    assert [card.name for card in reply.cards] == [name], reply.reply
    assert name in reply.reply and "₹220" in reply.reply.replace("220 रुपये", "₹220")
