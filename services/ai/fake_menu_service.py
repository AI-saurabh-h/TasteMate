"""Offline test double for the NestJS ranking API over the published demo menu.

It mirrors apps/api/src/recommendations/ranking.ts for a single diner group.
Production code must not import it.
"""

import json
import re
from pathlib import Path
from typing import Any

from ingredient_vocabulary import identify, ingredient_id, with_families
from text_turn import MenuTools
from text_turn_models import (
    Candidate,
    Candidates,
    CandidatesGroup,
    Checked,
    CheckedLine,
    FactRule,
    Intent,
    Selection,
)

DISHES = json.loads(
    (Path(__file__).parent / "test_data" / "published_demo_menu.json").read_text(
        encoding="utf-8"
    )
)["dishes"]


def _label(value: object) -> str:
    return " ".join(str(value or "").casefold().split())


def _matches(profile: dict[str, object], rule: FactRule) -> bool:
    facts = profile["recommendation"]
    assert isinstance(facts, dict)
    expected, occasion = _label(rule.value), _label(profile.get("occasion"))
    if rule.field == "occasion":
        if expected == "main course":
            return occasion in {"main", "filling", "light meal"}
        if expected == "snack course":
            return occasion in {"snack", "light snack"}
        return occasion == expected
    if rule.field == "preference":
        return expected in facts["demo"]["tags"]
    if rule.field == "texture":
        crisp = {"crisp", "crispy", "कुरकुरीत", "क्रिस्पी"}
        accepted = crisp if expected in crisp else {expected}
        return any(
            _label(item["texture"]) in accepted
            and _label(item.get("component")) == _label(rule.component)
            for item in facts.get("textures", [])
        )
    if rule.field == "ingredient":
        return expected in map(_label, str(profile["ingredients"]).split(","))
    return _label(profile.get(rule.field)) == expected


def _score(profile: dict[str, object], intent: Intent) -> int | None:
    if intent.diet not in (None, "veg"):
        return None
    score = 0
    for taste in intent.tastes:
        value = profile[taste.field]
        assert isinstance(value, int)
        distance = max(0, taste.min - value, value - taste.max)
        if taste.mode == "required" and distance:
            return None
        if taste.mode == "preferred":
            score += max(-1, 4 - distance)
    for fact in intent.facts:
        matched = _matches(profile, fact)
        if fact.mode == "required" and not matched:
            return None
        if fact.mode == "preferred" and matched:
            score += 4
    facts = profile["recommendation"]
    assert isinstance(facts, dict)
    demo, tags = facts["demo"], facts["demo"]["tags"]
    focus = {rule.value for rule in intent.facts if rule.field == "preference"}
    if focus:
        score -= 30 * ("bread" in tags)
        score -= 15 * ("dessert" in tags and not focus & {"dessert", "sweet"})
        for tag, sign, field in (
            ("quick", -1, "minutes"),
            ("popular", 1, "ratingTenths"),
            ("protein", 1, "proteinGrams"),
            ("rich", 1, "richness"),
            ("low oil", -1, "oiliness"),
        ):
            score += sign * demo[field] * (tag in focus)
    if intent.preferFilling and _label(profile.get("occasion")) == "filling":
        score += 2
    return score


def _words(text: object) -> str:
    parts = re.split(r"[^\w\u0900-\u097f]+", _label(text))
    stems = [re.sub(r"(?<=o)es$|(?<!s)s$", "", w) if len(w) > 3 else w for w in parts]
    return " " + " ".join(filter(None, stems)) + " "


def _leaves_out(dish: dict[str, Any], terms: list[str]) -> bool:
    profile = dish["profile"]
    listed = [
        dish["name"],
        *dish.get("names", {}).values(),
        *profile["recommendation"].get("aliases", []),
        *re.split(r"[,;\n]", profile["ingredients"]),
        profile["allergens"],
    ]
    links = profile["recommendation"].get("ingredientLinks", [])
    contained = with_families(
        [i for text in listed for i in identify(text)]
        + [link["ingredientId"] for link in links]
    )
    return not any(
        known in contained
        if (known := ingredient_id(term))
        else any(_words(term) in _words(text) for text in listed)
        for term in terms
    )


def candidates(intent: Intent, _timeout: float) -> Candidates:
    assert len(intent.groups) == 1
    assert len(intent.excludeDishIds) <= 40, "The API rejects longer lists"
    size = intent.groups[0].size
    anchor = next((d for d in DISHES if d["id"] == intent.pairWithDishId), None)
    pairs = anchor["profile"]["recommendation"]["pairingDishIds"] if anchor else []
    ranked = []
    for dish in DISHES:
        profile, price = dish["profile"], dish["pricePaise"]
        score = _score(profile, intent)
        if (
            dish["id"] in intent.excludeDishIds
            or not _leaves_out(dish, intent.excludedIngredients or [])
            or score is None
            or (intent.budgetPaise is not None and price > intent.budgetPaise)
            or price < (intent.minPricePaise or 0)
        ):
            continue
        serves = profile["recommendation"]["serves"]
        quantity = -(-size // serves)
        if intent.budgetPaise is not None:
            quantity = min(quantity, intent.budgetPaise // price)
        covers = serves * quantity >= size
        score += 2 * (dish["id"] in pairs) + (2 if covers else 1)
        light = intent.preferLight and _label(profile["occasion"]) not in {
            "light meal",
            "light snack",
        }
        order = (
            -score,
            light,
            profile["calories"] if light else 0,
            price * quantity,
            dish["id"],
        )
        ranked.append(
            (
                order,
                Candidate(
                    **json.loads(json.dumps(dish)),
                    suggestedQuantity=quantity,
                    coversGroup=covers,
                    approvedPairing=dish["id"] in pairs,
                ),
            )
        )
    ranked.sort(key=lambda item: item[0])
    return Candidates(
        menuVersion=1,
        availabilityRevision="a" * 64,
        status="ready" if ranked else "no_match",
        groups=[
            CandidatesGroup(
                groupId=intent.groups[0].id, dishes=[dish for _, dish in ranked]
            )
        ],
    )


def check(
    intent: Intent, _batch: Candidates, choices: list[Selection], timeout: float
) -> Checked:
    eligible = {d.id: d for d in candidates(intent, timeout).groups[0].dishes}
    if any(choice.dishId not in eligible for choice in choices):
        return Checked(
            status="ineligible", lines=[], subtotalPaise=None, coversParty=False
        )
    lines = [
        CheckedLine(
            **choice.model_dump(),
            dish=eligible[choice.dishId],
            subtotalPaise=eligible[choice.dishId].pricePaise * choice.quantity,
            lightPreferenceBasis=(
                "light_meal"
                if _label(eligible[choice.dishId].profile["occasion"]).startswith(
                    "light"
                )
                else "listed_calories"
            )
            if intent.preferLight
            else None,
        )
        for choice in choices
    ]
    return Checked(
        status="verified",
        lines=lines,
        subtotalPaise=sum(line.subtotalPaise for line in lines),
        coversParty=True,
    )


TOOLS = MenuTools(candidates, check)
