"""Recognize "something like X" and compare dishes by what the menu records."""

from __future__ import annotations

import re
from typing import TYPE_CHECKING

import ingredient_vocabulary as vocabulary
from negation import words
from text_turn_models import Dish

if TYPE_CHECKING:
    from menu_retrieval import MenuIndex

CUE = re.compile(
    r"(?<!\w)(?:(?:very |quite |kind of |sort of )?similar(?: to| in taste to)?|along the lines of|(?:on|along) the same lines(?: as)?|"
    r"(?:of |in )?(?:the |that )?same (?:kind|type|sort|style)(?! as)(?: of (?:dish|thing|food|item))?|"
    r"(?:usi|waisa|waisi|vaisa) (?:ke similar|type(?: ka| ki)?|tarah(?: ka| ki)?|jais[aei])|"
    r"(?:उसी|इसी) (?:टाइप|तरह|प्रकार|जैस[ाेी])(?: (?:का|की|के))?|त्याच(?: प्रकार\S*| टाइप\S*)|"
    r"in the same (?:style|vein) as|(?:the )?same (?:kind|type|sort|style)(?: of (?:dish|thing|food))? as|"
    r"(?:(?<=something )|(?<=anything )|(?<=dish )|(?<=dishes )|(?<=options )|(?<=else )|(?<=much )|(?<=bit )|(?<=close )|(?<=tastes ))like|"
    r"(?:se |से )?(?:milta julta|milti julti|मिलता[- ]?जुलता|मिलती[- ]?जुलती|मिलते[- ]?जुलते)|"
    r"jais[aei]|जैस[ाेी])(?!\w)|"
    # Marathi attaches this one to the dish.
    r"\s?(?:सारख(?:ं|ा|ी|े|ंच|ाच)|sarkh[aei])(?!\w)"
)
TASTES = ("heat", "sweetness", "sourness", "saltiness", "umami", "bitterness")
# Above this, dishes share too little to call them similar.
FAR = 0.5


def asks_similar(question: str) -> bool:
    return CUE.search(question) is not None


def cut_reference(question: str, dish: Dish | None, menu: MenuIndex) -> str:
    """The question without the comparison, so the dish is not looked up."""
    rest = CUE.sub(" ", question, count=1)
    if dish:
        titles = [title for title, ids in menu.names.items() if dish.id in ids]
        for title in sorted(titles, key=len, reverse=True):
            pattern = r"\W+".join(re.escape(word) for word in title.split())
            rest, count = re.subn(rf"(?<!\w){pattern}", " ", rest)
            if count:
                break
    rest = " ".join(rest.split())
    # "Something [like X] but ..." must not become "anything but".
    return re.sub(r"\b(something|anything|dish) (?:but|just|only)\b", r"\1", rest)


def _labels(dish: Dish, field: str) -> set[str]:
    if field == "ingredients":
        found = vocabulary.identify(str(dish.profile.get("ingredients") or ""))
        return vocabulary.with_families(found)
    facts = dish.profile.get("recommendation")
    textures = facts.get("textures") if isinstance(facts, dict) else None
    return {
        str(item.get("texture"))
        for item in (textures if isinstance(textures, list) else [])
        if isinstance(item, dict)
    }


def distance(one: Dish, two: Dish) -> float:
    """0 is the same, 1 has nothing in common. Unrecorded facts do not count."""
    parts: list[tuple[float, float]] = []
    pairs = [(one.profile.get(name), two.profile.get(name)) for name in TASTES]
    gaps = [abs(a - b) for a, b in pairs if isinstance(a, int) and isinstance(b, int)]
    if gaps:
        parts.append((3, min(1.0, sum(gaps) / len(gaps) / 4)))
    for name, weight in (("occasion", 2.0), ("gravy", 2.0), ("prepStyle", 1.0)):
        a, b = (words(str(dish.profile.get(name) or "")) for dish in (one, two))
        if a and b:
            parts.append((weight, float(not set(a) & set(b))))
    for name, weight in (("ingredients", 2.0), ("textures", 1.0)):
        first, second = _labels(one, name), _labels(two, name)
        if first and second:
            shared = len(first & second) / len(first | second)
            parts.append((weight, 1 - shared))
    total = sum(weight for weight, _ in parts)
    return sum(weight * gap for weight, gap in parts) / total if total else 1.0
