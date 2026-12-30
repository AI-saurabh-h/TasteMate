"""The shared ingredient names and families in packages/shared/ingredients.json.

Keep this in step with packages/shared/ingredients.js. Both are tested against
ingredient-cases.json.
"""

import json
import re
from collections.abc import Iterable
from difflib import get_close_matches
from pathlib import Path

from negation import words

_PATH = Path(__file__).resolve().parents[2] / "packages/shared/ingredients.json"
_LANGUAGES = ("en", "hi", "mr", "hi-Latn", "mr-Latn")
INGREDIENTS: dict[str, dict[str, list[str]]] = json.loads(
    _PATH.read_text(encoding="utf-8")
)["ingredients"]


def ingredient_words(text: str) -> list[str]:
    # Guests and menus differ on nukta, chandrabindu and plurals.
    text = text.replace("\u093c", "").replace("\u0901", "\u0902")
    found = [word.replace("\u093c", "") for word in words(text)]
    return [
        re.sub(r"(?<=o)es$|(?<!s)s$", "", word) if len(word) > 3 else word
        for word in found
    ]


_IDS: dict[str, str] = {}
# As written, for the menu search, which does not stem words.
SPELLINGS: dict[str, list[str]] = {}
for _id, _entry in INGREDIENTS.items():
    _names = [name for language in _LANGUAGES for name in _entry[language]]
    SPELLINGS[_id] = list(dict.fromkeys(" ".join(words(name)) for name in _names))
    for _name in _names:
        _IDS.setdefault(" ".join(ingredient_words(_name)), _id)
_LONGEST = max(phrase.count(" ") + 1 for phrase in _IDS)
_TYPED = [phrase for phrase in _IDS if phrase.isascii() and " " not in phrase]


def ingredient_id(name: str) -> str | None:
    return _IDS.get(" ".join(ingredient_words(name)))


def misspelled_id(word: str) -> str | None:
    """A long Roman-script word that is close to one known ingredient only."""
    if not (word.isascii() and 5 <= len(word) <= 40):
        return None
    near = {_IDS[m] for m in get_close_matches(word, _TYPED, n=3, cutoff=0.86)}
    return near.pop() if len(near) == 1 else None


def identify(text: str) -> list[str]:
    """The longest names win, so "coconut milk" is coconut and not milk."""
    found: dict[str, None] = {}
    tokens = ingredient_words(text)
    at = 0
    while at < len(tokens):
        for width in range(min(_LONGEST, len(tokens) - at), 0, -1):
            if match := _IDS.get(" ".join(tokens[at : at + width])):
                found[match] = None
                break
        else:
            width = 1
        at += width
    return list(found)


def with_families(found: Iterable[str]) -> set[str]:
    """The ingredients and every family they belong to."""
    everything: set[str] = set()
    queue = list(found)
    while queue:
        item = queue.pop()
        if item in INGREDIENTS and item not in everything:
            everything.add(item)
            queue += INGREDIENTS[item].get("in", [])
    return everything


def label(ingredient: str, style: str = "en") -> str:
    """The name to show a guest who writes in this style."""
    entry = INGREDIENTS[ingredient]
    return (entry.get(style) or entry["en"])[0]
