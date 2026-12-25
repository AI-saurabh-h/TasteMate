"""Per-turn retrieval over the outlet's eligible, published menu."""

from __future__ import annotations

import hashlib
import re
import unicodedata
from collections import defaultdict
from dataclasses import dataclass
from difflib import get_close_matches

import local_menu
from text_turn_models import Candidate, Candidates, Dish, TurnMemory


def words(text: str) -> list[str]:
    # Keep vowel signs with their letters in Devanagari and other scripts.
    text = unicodedata.normalize("NFKC", text).casefold()
    return "".join(
        ch if ch.isalnum() or unicodedata.category(ch).startswith("M") else " "
        for ch in text
    ).split()


def key(term: str) -> str:
    # Persist only keys derived from the published vocabulary, never guest text.
    return hashlib.sha256(term.encode()).hexdigest()[:32]


def labels(dish: Dish) -> list[str]:
    facts = dish.profile.get("recommendation")
    aliases = facts.get("aliases") if isinstance(facts, dict) else None
    return [dish.name] + (
        [x for x in aliases if isinstance(x, str)] if isinstance(aliases, list) else []
    )


@dataclass
class Match:
    named: set[str]
    terms: list[str]
    ids: set[str]
    declined: bool = False


# Avoid interpreting ordinary question words as food just because they appear
# in a menu title. Keep taste, diet and course filters in the existing graph.
STOP = set(
    "the of and with for or in on to is it are what have any from more light spicy hot mild sweet soft crispy popular fresh special small large veg vegetarian main course starter dish dishes something options food want price how much under than like can you your one two में का की के और कुछ क्या है हैं वाला वाली मुझे में एक और काय आहे".split()
)


class MenuIndex:
    def __init__(self, batch: Candidates):
        self.names: dict[str, set[str]] = defaultdict(set)
        self.terms: dict[str, set[str]] = defaultdict(set)
        self.ingredients: set[str] = set()
        self.dishes = {d.id: d for group in batch.groups for d in group.dishes}
        for dish in self.dishes.values():
            titles = [
                *labels(dish),
                local_menu.NAME.get(dish.name, ""),
                local_menu.HI_NAME.get(dish.name, ""),
            ]
            for title in titles:
                tokens = words(title)
                if tokens:
                    self.names[" ".join(tokens)].add(dish.id)
                    self.add_terms(tokens, dish.id)
            ingredients = dish.profile.get("ingredients")
            if isinstance(ingredients, str):
                for ingredient in re.split("[,;\\n]", ingredients):
                    tokens = words(ingredient)
                    self.add_terms(tokens, dish.id)
                    if len(tokens) > 1:
                        phrase = " ".join(tokens)
                        self.ingredients.add(phrase)
                        self.terms[phrase].add(dish.id)
        self.by_key = {key(term): ids for term, ids in self.terms.items()}

    def add_terms(self, tokens: list[str], dish_id: str) -> None:
        for token in tokens:
            if len(token) >= 2 and token not in STOP and not token.isnumeric():
                self.terms[token].add(dish_id)

    def token(self, word: str) -> str | None:
        if word in STOP or word.isnumeric():
            return None
        if word in self.terms:
            return word
        for suffix in ("मध्ये", "मध्येच", "चे", "चा", "ची", "s"):
            if word.endswith(suffix) and word.removesuffix(suffix) in self.terms:
                return word.removesuffix(suffix)
        if 5 <= len(word) <= 40 and word.isascii():
            near = get_close_matches(
                word, (t for t in self.terms if " " not in t), n=2, cutoff=0.82
            )
            if len(near) == 1:
                return near[0]
        return None

    def find(
        self,
        question: str,
        memory: TurnMemory,
        refine: bool,
        translated: str | None = None,
    ) -> Match:
        tokens = words(question)
        phrase = " " + " ".join(tokens) + " "
        titles = [name for name in self.names if " " + name + " " in phrase]
        named = {
            dish_id
            for name in titles
            if not any(
                name != other and " " + name + " " in " " + other + " "
                for other in titles
            )
            for dish_id in self.names[name]
        }
        terms: list[str] = []
        declined = False
        for i, word in enumerate(tokens):
            term = self.token(word)
            if not term:
                continue
            if re.search(
                r"(?:\bnot|except|don t want|do not want)$", " ".join(tokens[:i])
            ) or re.match(
                r"(?:नहीं|नही|नको|नाही|छोड़|के अलावा|nahi|nako|mat\b)",
                " ".join(tokens[i + 1 :]),
            ):
                declined = True
            if key(term) not in terms:
                terms.append(key(term))
        source = phrase
        inherited = False
        if not named and not terms:
            if refine and memory.menuFocus:
                terms = list(memory.menuFocus)
                inherited = True
            elif translated:
                # A model can translate an explicit request. It cannot create a menu fact.
                translated_words = words(translated)
                source = " " + " ".join(translated_words) + " "
                if (
                    question.isascii()
                    and memory.replyStyle == "en"
                    and source not in phrase
                ):
                    return Match(set(), [], set(), declined=True)
                terms = [key(t) for t in translated_words if t in self.terms]
                if not terms or len(terms) != len(translated_words):
                    return Match(set(), [], set(), declined=True)
        # "Wheat bun, gram flour" is not evidence for "wheat flour".
        if terms and not inherited:
            for ingredient in sorted(self.ingredients):
                if " " + ingredient + " " in source:
                    terms.append(key(ingredient))
        ids = set(self.dishes)
        for term_key in terms:
            ids.intersection_update(self.by_key.get(term_key, set()))
        return Match(named, terms, ids, declined)

    def shortlist(self, match: Match, memory: TurnMemory) -> list[Candidate]:
        ids = match.named or (match.ids if match.terms else set(self.dishes))
        # Include referents before the model context bound, even on large menus.
        ordered = dict.fromkeys([*memory.lastShownDishIds, *self.dishes])
        return [self.dishes[i] for i in ordered if i in ids and i in self.dishes][:40]
