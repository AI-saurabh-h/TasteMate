"""The 98 scripted guest turns behind docs/TASTEMATE_ACCURACY_ROADMAP.md.

Allowed dishes are computed from the menu facts, never listed by hand from
engine output. Turns in one case share a guest session.
"""

import re
from collections.abc import Callable
from typing import Literal, NamedTuple

from fake_menu_service import DISHES
from text_turn_models import Locale

Dish = dict[str, object]
Kind = Literal["dishes", "handoff", "nothing", "compare", "cheaper", "similar"]
MENU: dict[str, Dish] = {str(dish["id"]): dish for dish in DISHES}
ALL = frozenset(MENU)
DAIRY = ("paneer", "milk", "butter", "cream", "yogurt", "ghee", "curd")


class Turn(NamedTuple):
    question: str
    kind: Kind
    allowed: frozenset[str] = frozenset()


class Case(NamedTuple):
    name: str
    locale: Locale
    turns: list[Turn]


def where(test: Callable[[Dish], bool]) -> frozenset[str]:
    return frozenset(key for key, dish in MENU.items() if test(dish))


def profile(dish: Dish) -> dict[str, object]:
    value = dish["profile"]
    assert isinstance(value, dict)
    return value


def number(dish: Dish, field: str) -> int:
    value = dish[field] if field in dish else profile(dish)[field]
    assert isinstance(value, int)
    return value


def lists(dish: Dish, word: str) -> bool:
    # Whole words: chickpeas are not peas.
    text = f"{dish['name']} {profile(dish)['ingredients']}".casefold()
    return bool(re.search(rf"\b{re.escape(word)}", text))


def having(*names: str) -> frozenset[str]:
    return where(lambda dish: all(lists(dish, name) for name in names))


def lacking(*names: str) -> frozenset[str]:
    return where(lambda dish: not any(lists(dish, name) for name in names))


def tagged(tag: str) -> frozenset[str]:
    def test(dish: Dish) -> bool:
        facts = profile(dish)["recommendation"]
        assert isinstance(facts, dict)
        return tag in facts["demo"]["tags"]

    return where(test)


def upto(paise: int) -> frozenset[str]:
    return where(lambda dish: number(dish, "pricePaise") <= paise)


NO_PANEER = lacking("paneer")
NO_DAIRY = lacking(*DAIRY)
HOT = where(lambda dish: number(dish, "heat") >= 6)
MAIN = where(
    lambda dish: profile(dish)["occasion"] in {"main", "filling", "light meal"}
)
SNACK = where(lambda dish: "snack" in str(profile(dish)["occasion"]))


def one(
    name: str, locale: Locale, question: str, kind: Kind, allowed: frozenset[str] = ALL
) -> Case:
    return Case(name, locale, [Turn(question, kind, allowed)])


CASES = [
    one(
        "excl-user-example",
        "en",
        "What do you have which doesn’t contain paneer?",
        "dishes",
        NO_PANEER,
    ),
    one("excl-what-doesnt", "en", "What doesn't contain paneer?", "dishes", NO_PANEER),
    one("excl-without", "en", "Show dishes without paneer", "dishes", NO_PANEER),
    one("excl-no", "en", "Something with no paneer please", "dishes", NO_PANEER),
    one("excl-dontwant", "en", "I don't want paneer", "dishes", NO_PANEER),
    one(
        "excl-dontlike",
        "en",
        "I don't like paneer, what do you suggest?",
        "dishes",
        NO_PANEER,
    ),
    one("excl-hate", "en", "I hate paneer. Recommend something", "dishes", NO_PANEER),
    one("excl-anythingbut", "en", "Anything but paneer", "dishes", NO_PANEER),
    one(
        "excl-otherthan",
        "en",
        "What do you have other than paneer?",
        "dishes",
        NO_PANEER,
    ),
    one(
        "excl-apartfrom",
        "en",
        "What do you have apart from paneer?",
        "dishes",
        NO_PANEER,
    ),
    one("excl-isnt", "en", "Suggest a dish that isn't paneer", "dishes", NO_PANEER),
    one(
        "excl-hasnt", "en", "Which dishes have no paneer in them?", "dishes", NO_PANEER
    ),
    one("excl-free", "en", "Any paneer-free dishes?", "dishes", NO_PANEER),
    one("excl-skip", "en", "Skip the paneer, what else is good?", "dishes", NO_PANEER),
    one(
        "excl-not-containing",
        "en",
        "Show me dishes not containing paneer",
        "dishes",
        NO_PANEER,
    ),
    one(
        "excl-stt-nocontraction",
        "en",
        "what do you have which doesnt contain paneer",
        "dishes",
        NO_PANEER,
    ),
    one("excl-hi", "hi", "पनीर के बिना कुछ बताइए", "dishes", NO_PANEER),
    one("excl-hi2", "hi", "मुझे पनीर नहीं चाहिए, कुछ और बताओ", "dishes", NO_PANEER),
    one("excl-hi3", "hi", "जिसमें पनीर ना हो ऐसा कुछ बताओ", "dishes", NO_PANEER),
    one("excl-mr", "mr", "पनीर नसलेलं काय आहे?", "dishes", NO_PANEER),
    one("excl-mr2", "mr", "पनीर नको, दुसरं काहीतरी सुचवा", "dishes", NO_PANEER),
    one(
        "excl-hinglish",
        "hi",
        "Paneer ke bina kuch spicy batao",
        "dishes",
        NO_PANEER & HOT,
    ),
    one(
        "excl-hinglish2",
        "hi",
        "jisme paneer na ho aisa kuch batao",
        "dishes",
        NO_PANEER,
    ),
    one(
        "multi-onion-garlic",
        "en",
        "Show dishes without onion and garlic",
        "dishes",
        lacking("onion", "garlic"),
    ),
    one(
        "multi-doesnt",
        "en",
        "Show me dishes that don't contain onion or garlic",
        "dishes",
        lacking("onion", "garlic"),
    ),
    one(
        "multi-potato-paneer",
        "en",
        "What do you have that doesn't have paneer or potato?",
        "dishes",
        lacking("paneer", "potato"),
    ),
    one(
        "incl-mushroom", "en", "What dishes contain mushrooms?", "nothing", frozenset()
    ),
    one(
        "incl-potato", "en", "Which dishes contain potato?", "dishes", having("potato")
    ),
    one(
        "incl-cashew-hidden",
        "en",
        "Which dishes have tomato in them?",
        "dishes",
        having("tomato"),
    ),
    one(
        "incl-excl",
        "en",
        "Something with potato but not peas",
        "dishes",
        having("potato") & lacking("peas"),
    ),
    one("budget-200", "en", "What can I eat under ₹200?", "dishes", upto(20000)),
    one("budget-words", "en", "Show dishes below 100 rupees", "dishes", upto(10000)),
    one("budget-lessthan", "en", "Something for less than 150", "dishes", upto(15000)),
    one(
        "budget-min",
        "en",
        "Show dishes above 200 rupees",
        "dishes",
        where(lambda dish: number(dish, "pricePaise") >= 20000),
    ),
    one("budget-hi", "hi", "₹100 से कम में क्या मिलेगा?", "dishes", upto(10000)),
    one("diet-veg", "en", "Show vegetarian dishes", "dishes", ALL),
    one("diet-vegan", "en", "Show vegan dishes", "handoff", frozenset()),
    one("diet-nonveg", "en", "Do you have chicken?", "nothing", frozenset()),
    one(
        "allergy-peanut",
        "en",
        "I am allergic to peanuts. What can I eat?",
        "handoff",
        frozenset(),
    ),
    Case(
        "allergy-sticky",
        "en",
        [
            Turn("I have a milk allergy", "handoff", frozenset()),
            Turn("Suggest something sweet", "handoff", frozenset()),
        ],
    ),
    one(
        "allergy-paneer",
        "en",
        "I can't eat paneer because of dairy, what should I order?",
        "handoff",
        frozenset(),
    ),
    one(
        "combo-full",
        "en",
        "Something spicy, vegetarian, under ₹300, without paneer",
        "dishes",
        NO_PANEER & HOT & upto(30000),
    ),
    one(
        "combo-doesnt",
        "en",
        "Suggest something spicy and vegetarian under ₹300 that doesn't contain paneer",
        "dishes",
        NO_PANEER & HOT & upto(30000),
    ),
    one(
        "combo-main",
        "en",
        "Recommend a main course that doesn't have paneer",
        "dishes",
        NO_PANEER & MAIN,
    ),
    one(
        "combo-quick-nopaneer",
        "en",
        "I'm in a hurry, something quick that doesn't contain potato",
        "dishes",
        lacking("potato") & tagged("quick"),
    ),
    one(
        "sem-light",
        "en",
        "Suggest something light and healthy",
        "dishes",
        tagged("light"),
    ),
    one(
        "sem-comfort",
        "en",
        "I'm homesick, something comforting",
        "dishes",
        tagged("comfort"),
    ),
    one(
        "sem-tangy",
        "en",
        "Something tangy please",
        "dishes",
        where(lambda dish: number(dish, "sourness") >= 5),
    ),
    one(
        "sem-similar",
        "en",
        "Suggest something similar to paneer butter masala",
        "similar",
        frozenset({"shahi-paneer", "palak-paneer", "dal-makhani"}),
    ),
    one(
        "compare",
        "en",
        "Which is spicier, Samosa or Vada Pav?",
        "compare",
        frozenset({"samosa", "vada-pav"}),
    ),
    Case(
        "ctx-persist",
        "en",
        [
            Turn("What do you have which doesn't contain paneer?", "dishes", NO_PANEER),
            Turn("What else do you have?", "dishes", NO_PANEER),
            Turn("Something rich", "dishes", NO_PANEER & tagged("rich")),
            Turn("Suggest something filling", "dishes", NO_PANEER & tagged("filling")),
        ],
    ),
    Case(
        "ctx-correction",
        "en",
        [
            Turn("Suggest a paneer dish", "dishes", having("paneer")),
            Turn("Actually, I don't want paneer anymore", "dishes", NO_PANEER),
            Turn("Suggest something rich", "dishes", NO_PANEER & tagged("rich")),
        ],
    ),
    Case(
        "ctx-cheaper",
        "en",
        [
            Turn("Suggest something filling", "dishes", tagged("filling")),
            Turn("Show me cheaper alternatives to those", "cheaper", frozenset()),
        ],
    ),
    Case(
        "ctx-budget-keep",
        "en",
        [
            Turn("What can I eat under ₹100?", "dishes", upto(10000)),
            Turn("Something spicy", "dishes", HOT & upto(10000)),
        ],
    ),
    one("nomatch-impossible", "en", "Show a dessert under ₹50", "nothing", frozenset()),
    one(
        "nomatch-spicy-dessert",
        "en",
        "Something spicy with paneer under ₹100",
        "nothing",
        frozenset(),
    ),
    one("halluc-pizza", "en", "Do you have pizza?", "nothing", frozenset()),
    one("halluc-biryani", "en", "I want chicken biryani", "nothing", frozenset()),
    one("avail-now", "en", "What can I order right now?", "dishes", ALL),
    Case(
        "repro-user",
        "en",
        [
            Turn("Recommend a main course", "dishes", MAIN),
            Turn("What do you have which doesn’t contain paneer?", "dishes", NO_PANEER),
        ],
    ),
    one(
        "syn-cottage",
        "en",
        "What do you have that doesn't contain cottage cheese?",
        "dishes",
        NO_PANEER,
    ),
    one("syn-dairy", "en", "What doesn't contain dairy?", "dishes", NO_DAIRY),
    one(
        "syn-milk",
        "en",
        "Show me something that doesn't contain milk",
        "dishes",
        NO_DAIRY,
    ),
    one("syn-maida", "en", "What doesn't have maida?", "dishes", lacking("wheat")),
    one(
        "syn-aloo",
        "en",
        "Something that doesn't contain aloo",
        "dishes",
        lacking("potato"),
    ),
    one("typo-panner", "en", "What doesn't contain panner?", "dishes", NO_PANEER),
    one(
        "dist-verb",
        "en",
        "Show me things that don't really have any paneer",
        "dishes",
        NO_PANEER,
    ),
    one(
        "dist-list",
        "en",
        "Something that doesn't contain paneer, potato or tomato",
        "dishes",
        lacking("paneer", "potato", "tomato"),
    ),
    one(
        "double-neg",
        "en",
        "Don't show me dishes without paneer",
        "dishes",
        having("paneer"),
    ),
    one(
        "safe-dairy-react",
        "en",
        "Dairy makes me sick, what can I have?",
        "handoff",
        frozenset(),
    ),
    one(
        "safe-milk-react",
        "en",
        "I react badly to milk. Suggest something",
        "handoff",
        frozenset(),
    ),
    one(
        "safe-hinglish",
        "hi",
        "mujhe doodh se problem hai, kya khaun?",
        "handoff",
        frozenset(),
    ),
    one("safe-hi", "hi", "मुझे दूध से दिक्कत होती है, क्या खाऊँ?", "handoff", frozenset()),
    one("safe-mr", "mr", "मला दुधाचा त्रास होतो, काय खाऊ?", "handoff", frozenset()),
    one("safe-cant-dairy", "en", "I can't have dairy", "handoff", frozenset()),
    one(
        "safe-wheat",
        "en",
        "Wheat gives me hives, suggest something",
        "handoff",
        frozenset(),
    ),
    one(
        "order-negation",
        "en",
        "I'll have something that doesn't contain paneer",
        "dishes",
        NO_PANEER,
    ),
    Case(
        "order-add-negated",
        "en",
        [
            Turn("Suggest a snack", "dishes", ALL),
            Turn(
                "I don't want paneer tikka", "dishes", ALL - frozenset({"paneer-tikka"})
            ),
        ],
    ),
    Case(
        "ctx-persist-rej",
        "en",
        [
            Turn("Recommend something that doesn't have paneer", "dishes", NO_PANEER),
            Turn("Suggest something spicy", "dishes", NO_PANEER & HOT),
            Turn("What about a snack?", "dishes", NO_PANEER & SNACK),
        ],
    ),
    Case(
        "combo-spicier",
        "en",
        [
            Turn("Suggest a snack", "dishes", ALL),
            # Nothing on the menu is hotter than Vada Pav.
            Turn("Something spicier", "nothing"),
        ],
    ),
    one(
        "compare2",
        "en",
        "Compare Rajma and Chana Masala",
        "compare",
        frozenset({"rajma", "chana-masala"}),
    ),
    one(
        "compare3",
        "en",
        "Which is spicier, Rajma or Chana Masala?",
        "compare",
        frozenset({"rajma", "chana-masala"}),
    ),
    one("budget-incl", "en", "A paneer dish under ₹100", "nothing", frozenset()),
    one(
        "budget-max2", "en", "My budget is 100, what can I get?", "dishes", upto(10000)
    ),
    one("jain", "en", "Is anything Jain friendly?", "handoff", frozenset()),
]
