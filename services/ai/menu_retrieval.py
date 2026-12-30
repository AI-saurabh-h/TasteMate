"""Per-turn retrieval over the outlet's eligible, published menu."""

from __future__ import annotations

import hashlib
import re
from collections import defaultdict
from dataclasses import dataclass
from difflib import get_close_matches

import ingredient_vocabulary as vocabulary
import local_menu
from negation import ORDINARY, words
from text_turn_models import Candidate, Candidates, Dish, TurnMemory


def key(term: str) -> str:
    # Persist only keys derived from the published vocabulary, never guest text.
    return hashlib.sha256(term.encode()).hexdigest()[:32]


def labels(dish: Dish) -> list[str]:
    facts = dish.profile.get("recommendation")
    aliases = facts.get("aliases") if isinstance(facts, dict) else None
    names = [dish.name, *dish.names.values()]
    if isinstance(aliases, list):
        names += [x for x in aliases if isinstance(x, str)]
    return list(dict.fromkeys(names))


def linked(dish: Dish) -> list[str]:
    """Shared ingredients the manager matched to this dish's own wording."""
    facts = dish.profile.get("recommendation")
    links = facts.get("ingredientLinks") if isinstance(facts, dict) else None
    return [
        link["ingredientId"]
        for link in (links if isinstance(links, list) else [])
        if isinstance(link, dict) and link.get("ingredientId") in vocabulary.INGREDIENTS
    ]


def confirmed_without(dish: Dish, term: str) -> bool:
    facts = dish.profile.get("recommendation")
    left_out = facts.get("excludedIngredients") if isinstance(facts, dict) else None
    return isinstance(left_out, list) and term in {
        " ".join(words(str(item))) for item in left_out
    }


def covered(term: str, ruled_out: list[str]) -> bool:
    """Whether a food, or a family it belongs to, has been ruled out."""
    known = vocabulary.ingredient_id(term)
    has = vocabulary.with_families([known]) if known else set()
    return term in ruled_out or any(
        vocabulary.ingredient_id(r) in has for r in ruled_out
    )


def named_forms(title: str) -> list[str]:
    # Marathi attaches postpositions to dish names and inflects final long "aa".
    stems = [title]
    if title.endswith("ा"):
        stems.append(title[:-1] + "्या")
    return [
        title,
        *(
            stem + suffix
            for stem in stems
            for suffix in ("मध्ये", "मध्येच", "त", "चे", "चा", "ची", "ला", "सोबत")
        ),
    ]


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
        # Words that say what a dish contains, unlike words in its name.
        self.contents: set[str] = set()
        # Other names for a listed ingredient, longer than one word.
        self.phrases: set[str] = set()
        # The shared ingredients, with their families, that each dish shows.
        self.contained: dict[str, set[str]] = {}
        self.dishes = {d.id: d for group in batch.groups for d in group.dishes}
        listed: dict[str, list[str]] = {}
        for dish in self.dishes.values():
            titles = [
                *labels(dish),
                local_menu.dish_name(dish, "mr"),
                local_menu.dish_name(dish, "hi"),
            ]
            for title in titles:
                tokens = words(title)
                if tokens:
                    self.names[" ".join(tokens)].add(dish.id)
                    self.add_terms(tokens, dish.id)
            ingredients = dish.profile.get("ingredients")
            parts = (
                re.split("[,;\n]", ingredients) if isinstance(ingredients, str) else []
            )
            for ingredient in parts:
                tokens = words(ingredient)
                self.add_terms(tokens, dish.id)
                self.contents.update(tokens)
                if len(tokens) > 1:
                    phrase = " ".join(tokens)
                    self.ingredients.add(phrase)
                    self.terms[phrase].add(dish.id)
            found = [i for part in parts for i in vocabulary.identify(part)]
            listed[dish.id] = found + linked(dish)
            texts = [*titles, str(dish.profile.get("allergens") or "")]
            named = [i for text in texts for i in vocabulary.identify(text)]
            self.contained[dish.id] = vocabulary.with_families(listed[dish.id] + named)
        # Only words printed on the menu may correct a guest's spelling.
        self.spellings = [term for term in self.terms if " " not in term]
        self.add_synonyms(listed)
        self.by_key = {key(term): ids for term, ids in self.terms.items()}

    def add_terms(self, tokens: list[str], dish_id: str) -> None:
        for token in tokens:
            if len(token) >= 2 and token not in STOP and not token.isnumeric():
                self.terms[token].add(dish_id)

    def add_synonyms(self, listed: dict[str, list[str]]) -> None:
        """Let a guest search for a listed ingredient by its other names."""
        printed = set(self.terms)
        categories = {
            tag
            for dish in self.dishes.values()
            if isinstance(facts := dish.profile.get("recommendation"), dict)
            and isinstance(demo := facts.get("demo"), dict)
            for tag in demo.get("tags", [])
        }
        for dish_id, found in listed.items():
            for item in vocabulary.with_families(found):
                for name in vocabulary.SPELLINGS[item]:
                    # "Dal" on the menu means those dishes, not all lentils, and
                    # "bread" is a course before it is an ingredient.
                    if name in categories or (item not in found and name in printed):
                        continue
                    if " " not in name:
                        self.add_terms([name], dish_id)
                    elif name not in self.ingredients:
                        self.phrases.add(name)
                        self.terms[name].add(dish_id)

    def token(self, word: str) -> str | None:
        if word in STOP or word.isnumeric():
            return None
        if word in self.terms:
            return word
        for suffix in ("मध्ये", "मध्येच", "चे", "चा", "ची", "s"):
            if word.endswith(suffix) and word.removesuffix(suffix) in self.terms:
                return word.removesuffix(suffix)
        if 5 <= len(word) <= 40 and word.isascii():
            near = get_close_matches(word, self.spellings, n=2, cutoff=0.82)
            if len(near) == 1:
                return near[0]
        return None

    def ingredient(self, phrase: str) -> str | None:
        """The ingredient a guest means. Other words in dish names are not one."""
        known = vocabulary.ingredient_id(phrase)
        if known is None and phrase in self.ingredients:
            return phrase
        if known is None and phrase in ORDINARY:
            return None
        term = None if known else self.token(phrase)
        if term:
            known = vocabulary.ingredient_id(term)
        elif not known:
            known = vocabulary.misspelled_id(phrase)
        if known:
            return vocabulary.label(known)
        return term if term in self.contents else None

    def foods(self, text: str) -> list[str]:
        """Every ingredient named in the text."""
        found = [vocabulary.label(i) for i in vocabulary.identify(text)]
        found += [
            food
            for word in words(text)
            if not vocabulary.ingredient_id(word) and (food := self.ingredient(word))
        ]
        return list(dict.fromkeys(found))

    def containing(self, term: str) -> set[str]:
        """Dishes that show this ingredient, or anything in its family."""
        known = vocabulary.ingredient_id(term)
        if known is None:
            return self.terms.get(term, set())
        return {dish_id for dish_id, has in self.contained.items() if known in has}

    def may_contain(self, term: str) -> set[str]:
        """Also the dishes that list nothing, unless the kitchen ruled it out."""
        silent = {
            dish_id
            for dish_id, dish in self.dishes.items()
            if not str(dish.profile.get("ingredients") or "").strip()
            and not confirmed_without(dish, term)
        }
        return self.containing(term) | silent

    def known_terms(self) -> set[str]:
        """Every term an exclusion can hold."""
        return (
            self.contents
            | self.ingredients
            | {vocabulary.label(i) for i in vocabulary.INGREDIENTS}
        )

    def dish_named(self, phrase: str) -> set[str]:
        return self.names.get(phrase, set())

    def local_name(self, term: str, style: str) -> str:
        """The ingredient as the guest would read it."""
        known = vocabulary.ingredient_id(term)
        return vocabulary.label(known, style) if known else term

    def find(
        self,
        question: str,
        memory: TurnMemory,
        refine: bool,
        translated: str | None = None,
    ) -> Match:
        tokens = words(question)
        phrase = " " + " ".join(tokens) + " "
        titles = [
            name
            for name in self.names
            if any(" " + form + " " in phrase for form in named_forms(name))
        ]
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
        terms += [
            key(name) for name in sorted(self.phrases) if " " + name + " " in phrase
        ]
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
