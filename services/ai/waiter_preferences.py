"""Bounded guest preferences. Models cannot provide dish facts or prices."""

import os
import re
import json
from urllib.request import Request
from typing import get_args

from text_turn_models import PreferenceTag, Interpretation, FactRule, TurnMemory
from text_turn_providers import read_json

TAGS = set(get_args(PreferenceTag))
DETAILS = {
    "time": "minutes",
    "calories": "calories",
    "customization": "adjustment",
    "appearance": "colour",
    "preparation": "prepStyle",
    "portion": "portion",
    "ingredients": "ingredients",
    "price": "price",
    "texture": "texture",
    "taste": "aroma",
}
KEYWORDS = {
    "quick": r"quick|fast|hurry|rushed|short on time",
    "comfort": r"comfort(?:ing)?|home[- ]style|homemade|homesick",
    "light": r"light|small appetite|not (?:too )?heavy",
    "filling": r"hearty|filling|hungry|starving",
    "popular": r"popular|best seller|bestseller|crowd favourite",
    "low oil": r"low oil|less oil|not (?:too )?(?:oily|greasy)",
    "rich": r"rich|indulgent|luxurious",
    "protein": r"protein",
    "savoury": r"savou?ry",
    "dessert": r"desserts?|sweet tooth",
    "snack": r"snacks?|starter",
    "mild": r"not (?:too )?spicy|mild|less spicy",
    "spicy": r"spicy|fiery",
}


def infer(question: str) -> str:
    mode = os.environ.get("TEXT_PROVIDER_MODE")
    try:
        if mode == "local":
            token = os.environ.get("RECOMMENDATION_WORKLOAD_TOKEN")
            if not token:
                return ""
            result = read_json(
                Request(
                    "http://127.0.0.1:3012/preference",
                    data=json.dumps({"question": question}).encode(),
                    headers={
                        "Authorization": "Bearer " + token,
                        "Content-Type": "application/json",
                    },
                ),
                5.5,
            )
        else:
            return ""
        label = result.get("label") if isinstance(result, dict) else None
        return (
            label
            if isinstance(label, str)
            and label in TAGS | DETAILS.keys() | {"crispy", "soft", "creamy"}
            else ""
        )
    except (OSError, ValueError, TypeError, KeyError, IndexError):
        return ""


def enrich_request(
    parsed: Interpretation,
    text: str,
    memory: TurnMemory,
    fields: list[str],
) -> bool:
    intent = parsed.intent
    if not intent or parsed.action not in {"describe", "recommend", "more", "popular"}:
        return False
    if (
        fields
        and memory.lastShownDishIds
        and re.search(r"\b(?:it|that|they|those|these|this|both|one)\b", text)
        and not re.search(
            r"\b(?:want|recommend|suggest|something|another|else)\b", text
        )
    ):
        return False
    if parsed.action == "describe" and (
        re.search(r"\b(it|this|those|these|that|they|one|both|why)\b", text)
        or (
            fields
            and not re.search(
                r"\b(want|recommend|something|suggest|craving|looking|any|need)\b", text
            )
        )
    ):
        return False
    tags = [
        tag
        for tag, pattern in KEYWORDS.items()
        if re.search(rf"\b(?:{pattern})\b", text)
    ]
    if "mild" in tags and "spicy" in tags:
        tags.remove("spicy")
    if "light" in tags and "filling" in tags:
        tags.remove("filling")
    if parsed.action == "more" and not tags and memory.preference:
        tags.append(memory.preference)
    if not tags and not intent.facts and not intent.tastes and parsed.action != "more":
        label = infer(text)
        if label in TAGS:
            tags.append(label)
        elif label in {"crispy", "soft", "creamy"}:
            intent.facts.append(FactRule(field="texture", value=label, mode="required"))
        elif label in DETAILS and memory.lastShownDishIds and not fields:
            fields.append(DETAILS[label])
            parsed.requestedDish = "it"
            parsed.action = "describe"
            return False
        else:
            return False
    for tag in tags:
        if any(
            rule.field == "preference" and rule.value == tag for rule in intent.facts
        ):
            continue
        if len(intent.facts) >= 18:
            break
        intent.facts.append(FactRule(field="preference", value=tag, mode="required"))
    if not tags and not intent.facts:
        return False
    if parsed.action != "more":
        parsed.action = "recommend"
    parsed.requestedDish = None
    return True


def recommendation_reason(profile: dict[str, object], tag: str) -> str:
    facts = profile.get("recommendation")
    demo = facts.get("demo") if isinstance(facts, dict) else None
    if not isinstance(demo, dict) or not all(
        k in demo
        for k in (
            "minutes",
            "proteinGrams",
            "ratingTenths",
            "richness",
            "oiliness",
            "special",
        )
    ):
        return ""
    lead = {
        "quick": f"Allow about {demo['minutes']} minutes.",
        "protein": f"The estimate is {demo['proteinGrams']} grams of protein per serving.",
        "popular": f"Its simulated rating is {demo['ratingTenths'] / 10} out of 5.",
        "rich": f"Richness is {demo['richness']} out of 10.",
        "low oil": f"Oiliness is {demo['oiliness']} out of 10.",
        "mild": f"Heat is {profile.get('heat')} out of 10.",
        "spicy": f"Heat is {profile.get('heat')} out of 10.",
    }.get(tag, "")
    return f"{lead} {demo['special']}".strip()
