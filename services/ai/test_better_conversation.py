"""Phase A5: price limits, relative requests, similar dishes, named reasons."""

import pytest

from accuracy_cases import MENU, NO_PANEER, number, upto
from fake_menu_service import TOOLS
from test_text_turn import turn
from text_turn import run_text_turn
from text_turn_models import Locale, TextReply, TurnMemory


def talk(*questions: str, locale: Locale = "en") -> list[TextReply]:
    memory, replies = TurnMemory(), []
    for question in questions:
        request = turn(question, locale)
        request.memory = memory
        replies.append(run_text_turn(request, TOOLS))
        memory = replies[-1].memory
    return replies


def shown(reply: TextReply) -> set[str]:
    return {card.dishId for card in reply.cards}


def prices(reply: TextReply) -> list[int]:
    return [number(MENU[key], "pricePaise") for key in shown(reply)]


@pytest.mark.parametrize(
    ("question", "locale", "low", "high"),
    [
        ("Something for less than 150", "en", 0, 150),
        ("My budget is 100, what can I get?", "en", 0, 100),
        ("Show dishes above 200 rupees", "en", 200, 999),
        ("Something between 100 and 200 rupees", "en", 100, 200),
        ("I don't want to spend more than 100", "en", 0, 100),
        ("₹200 से ज़्यादा वाला कुछ दिखाओ", "hi", 200, 999),
        ("100 से 200 रुपये के बीच कुछ बताओ", "hi", 100, 200),
        ("150 पेक्षा कमी काहीतरी सुचवा", "mr", 0, 150),
        ("150 tak kuch batao", "en", 0, 150),
    ],
)
def test_price_limits(question: str, locale: Locale, low: int, high: int) -> None:
    [reply] = talk(question, locale=locale)
    assert prices(reply), reply.reply
    assert all(low * 100 <= price <= high * 100 for price in prices(reply))


@pytest.mark.parametrize(
    ("first", "second", "locale"),
    [
        ("Suggest something filling", "Show me cheaper alternatives to those", "en"),
        ("Suggest something filling", "Anything less expensive?", "en"),
        ("कुछ पेट भरने वाला बताओ", "इससे सस्ता कुछ दिखाओ", "hi"),
        ("काहीतरी पोटभर सुचवा", "यापेक्षा स्वस्त काही दाखवा", "mr"),
    ],
)
def test_cheaper_uses_the_dishes_just_shown(
    first: str, second: str, locale: Locale
) -> None:
    before, after = talk(first, second, locale=locale)
    assert prices(after), after.reply
    assert max(prices(after)) < min(prices(before))


def test_dearer_and_what_else_keep_the_floor() -> None:
    before, after, more = talk(
        "What can I eat under ₹100?", "Something more expensive", "What else?"
    )
    assert min(prices(after)) > max(prices(before))
    assert prices(more) and min(prices(more)) > max(prices(before))


def test_cheaper_without_earlier_dishes_asks_for_a_limit() -> None:
    [reply] = talk("Something cheaper")
    assert not reply.cards and "under ₹150" in reply.reply


def test_cheaper_keeps_exclusions() -> None:
    *_, last = talk("Something rich without paneer", "Something cheaper")
    assert shown(last) and shown(last) <= NO_PANEER


@pytest.mark.parametrize(
    ("question", "locale", "allowed"),
    [
        (
            "Suggest something similar to Paneer Butter Masala",
            "en",
            {"shahi-paneer", "palak-paneer", "dal-makhani"},
        ),
        ("Anything like Samosa?", "en", {"vada-pav", "paneer-tikka", "dhokla"}),
        ("गुलाब जामुन जैसा कुछ बताओ", "hi", {"jalebi", "rasgulla", "rice-kheer"}),
        ("गुलाबजाम सारखं काहीतरी सुचवा", "mr", {"jalebi", "rasgulla", "rice-kheer"}),
        ("idli jaisa kuch batao", "en", {"dhokla", "khichdi", "uttapam"}),
    ],
)
def test_similar_dishes(question: str, locale: Locale, allowed: set[str]) -> None:
    [reply] = talk(question, locale=locale)
    assert shown(reply) and shown(reply) <= allowed, reply.reply


def test_similar_keeps_other_limits() -> None:
    [reply] = talk("Something like Palak Paneer but without paneer")
    assert shown(reply) and shown(reply) <= NO_PANEER, reply.reply
    [reply] = talk("Something like Paneer Butter Masala under ₹200")
    assert shown(reply) <= upto(20000)


def test_similar_to_the_dish_just_shown() -> None:
    _, reply = talk("Tell me about Rajma", "Something similar please")
    assert shown(reply) and "rajma" not in shown(reply)


@pytest.mark.parametrize(
    ("question", "locale", "reasons"),
    [
        ("A dessert under ₹50", "en", ["sweet", "up to ₹50"]),
        ("A paneer dish under ₹100", "en", ["with paneer", "up to ₹100"]),
        ("Something spicy above ₹500", "en", ["₹500 or more"]),
        ("₹20 से कम में कुछ बताओ", "hi", ["₹20 तक"]),
        ("20 पेक्षा कमी काहीतरी सुचवा", "mr", ["₹20 पर्यंत"]),
    ],
)
def test_no_match_names_every_reason(
    question: str, locale: Locale, reasons: list[str]
) -> None:
    [reply] = talk(question, locale=locale)
    assert not reply.cards
    assert all(reason in reply.reply for reason in reasons), reply.reply


def test_yes_accepts_the_offer_beyond_the_limit() -> None:
    none, accepted = talk("A paneer dish under ₹100", "Yes please")
    assert "₹220" in none.reply and "Paneer Tikka" not in none.reply
    assert "paneer-tikka" in shown(accepted), accepted.reply
    assert not accepted.memory.relaxedDishIds


def test_an_offer_is_dropped_by_another_question_and_keeps_exclusions() -> None:
    *_, last = talk("A paneer dish under ₹100", "Tell me about Rajma", "yes")
    assert "paneer-tikka" not in shown(last)
    *_, last = talk("I don't want paneer", "A main course under ₹20", "yes")
    assert shown(last) and shown(last) <= NO_PANEER, last.reply


def test_diet_is_named_but_never_relaxed() -> None:
    [reply] = talk("A non-veg main course")
    assert not reply.cards and not reply.memory.relaxedDishIds
    assert "non-veg" in reply.reply
