"""English detail requests use only fields from the rechecked dish."""

import re
from typing import get_args
from text_turn_models import Texture

TEXTURES = {word: word for word in get_args(Texture)}
TEXTURES.update(
    dict(
        crisp="crispy",
        crunch="crispy",
        crunchy="crispy",
        crispiness="crispy",
        crispier="crispy",
        crunchier="crispy",
        crunchiest="crispy",
        crispiest="crispy",
    )
)
TEXTURE_WORDS = "|".join(TEXTURES)


def texture_word(text: str) -> Texture | None:
    match = re.search(rf"\b({TEXTURE_WORDS})\b", text)
    return TEXTURES[match[1]] if match else None


def texture_search(text: str) -> bool:
    return bool(
        re.fullmatch(rf"(?:something )?(?:{TEXTURE_WORDS})(?: please)?", text)
        or re.search(
            r"\b(?:recommend|suggest|options?|something|anything|some|under|want|looking for|craving|prefer|which|show|give me|what.s|what is|any|snacks?|dishes|food|to eat|else)\b",
            text,
        )
    )


def texture_reference(text: str) -> bool:
    return bool(
        re.search(
            r"\b(?:it|this|that|these|those|they|both|really|actually|sure|why)\b", text
        )
    )


def has_texture(profile: dict[str, object], word: str) -> bool:
    facts = profile.get("recommendation")
    tags = facts.get("textures") if isinstance(facts, dict) else None
    return profile.get("texture") == word or (
        isinstance(tags, list)
        and any(
            isinstance(tag, dict)
            and tag.get("texture") == word
            and not tag.get("component")
            for tag in tags
        )
    )


FIELDS = {
    "minutes": r"minutes?|faster|quicker|how long|wait(?:ing)? time|prep(?:aration)? time|ready|time",
    "nutrition": r"calories?|kcal|protein|carbs?|nutrition|macros?|fat",
    "adjustment": r"customi[sz](?:e|able|ations?)|changes?|adjustments?|modify",
    "finish": r"aftertaste|finish",
    "holding": r"delivery|takeaway|takeout|stay crisp(?:y)?|keep crisp(?:y)?|after \d+ minutes",
    "special": r"special(?:ity)?|unique|different about",
    "ratingTenths": r"rating|stars?|reviews?",
    "richness": r"rich(?:ness|er)?",
    "oiliness": r"oily|greasy|oiliness",
    "moisture": r"moist(?:ure)?",
    "crunch": r"crunchiness",
    "umami": r"umami",
    "sourness": r"sour(?:ness)?|tangy",
    "bitterness": r"bitter(?:ness)?",
    "saltiness": r"salty|saltiness",
    "colour": r"colou?r|looks?|appearance|shape|visual",
    "texture": rf"texture|structure|feel|{TEXTURE_WORDS}|hard",
    "portion": r"portions?|servings?|size|big|large|pieces?|quantity|how many|serves?|enough",
    "ingredients": r"ingredients?|contain[s]?|made (?:of|with|from)|what[’']s in|what is in|have|has",
    "prepStyle": r"prepared|cooked|fried|grilled|steamed|made(?! of| with| from)",
    "temperature": r"temperature|hot|cold|warm|chilled",
    "gravy": r"gravy|dry|sauce",
    "aroma": r"smell|aroma|fragrance",
    "sweetness": r"sweet(?:ness|er)?|sugary",
    "heat": r"heat|spic(?:e|y|ier|iness)|mild(?:er)?|hot",
    "price": r"price|costs?|how much|expensive|cheaper|cheapest",
}


def requested_fields(text: str) -> list[str]:
    if re.fullmatch(r"what do you have[?!. ]*", text):
        return []
    fields = [
        key for key, pattern in FIELDS.items() if re.search(rf"\b(?:{pattern})\b", text)
    ]
    if re.search(r"\b(tastes?|flavou?rs?)\b", text):
        fields.extend(["aroma", "sweetness", "heat"])
    if "nutrition" in fields:
        fields = [
            key
            for key in fields
            if key not in {"portion", "ingredients"}
            or re.search(r"\b(?:portion|serving|ingredients)\b", text)
        ]
    if "holding" in fields and "minutes" in fields:
        fields.remove("minutes")
    if "nutrition" in fields and "price" in fields and "how much" in text:
        fields.remove("price")
    return list(dict.fromkeys(fields))


def describe(profile: dict[str, object], fields: list[str]) -> str:
    parts = []
    for key in fields:
        if key == "price":
            continue
        details = profile.get("recommendation")
        demo = details.get("demo") if isinstance(details, dict) else None
        if isinstance(demo, dict):
            if key in {"nutrition", "calories"}:
                parts.append(
                    f"Per serving, the demo estimate is {profile.get('calories')} calories, {demo['proteinGrams']} g protein, {demo['carbGrams']} g carbs and {demo['fatGrams']} g fat"
                )
                continue
            if key in demo:
                value = demo[key]
                phrases = {
                    "minutes": f"Allow about {value} minutes",
                    "adjustment": f"You can ask for {value}. Please confirm with the kitchen",
                    "finish": f"It finishes with {value}",
                    "special": str(value),
                    "holding": str(value),
                }
                if key == "ratingTenths":
                    parts.append(f"The simulated rating is {value / 10} out of 5")
                else:
                    parts.append(
                        phrases.get(
                            key, f"{key.capitalize()} is {value} out of 10"
                        ).rstrip(".")
                    )
                continue
        value = profile.get(key)
        if key in {"umami", "saltiness", "sourness", "bitterness"} and isinstance(
            value, int
        ):
            parts.append(f"{key.capitalize()} is {value} out of 10")
            continue
        if isinstance(value, int) and key in ("heat", "sweetness"):
            if key == "heat":
                level = (
                    "mild"
                    if value <= 3
                    else "moderately spicy"
                    if value <= 6
                    else "spicy"
                )
            else:
                level = (
                    "low in sweetness"
                    if value <= 3
                    else "lightly sweet"
                    if value <= 6
                    else "very sweet"
                )
            parts.append(f"It's {level}, with a {key} rating of {value} out of 10")
        elif isinstance(value, str) and value.strip():
            templates = {
                "colour": "You'll see {}",
                "texture": "The texture is {}",
                "ingredients": "The listed ingredients are {}",
                "portion": "One order is {}",
                "prepStyle": "It's {}",
                "temperature": "It's served {}",
                "aroma": "The aroma is {}",
                "gravy": "The menu lists {}",
            }
            parts.append(templates[key].format(value))
        else:
            parts.append(f"The {key} isn't listed")
        if key == "portion":
            details = profile.get("recommendation")
            if isinstance(details, dict) and isinstance(details.get("serves"), int):
                count = details["serves"]
                parts.append(
                    "It serves one person"
                    if count == 1
                    else f"It serves {count} people"
                )
    return ". ".join(parts)


def is_follow_up(question: str) -> bool:
    remaining = re.sub(
        r"\b(?:" + "|".join(FIELDS.values()) + r"|tastes?|flavou?rs?)\b", " ", question
    )
    fillers = set(
        "it its that this one is the of a does do how what about and much many like please any tell me can you there people come in with are s per dish person i get".split()
    )
    return set(re.findall(r"\w+", remaining)) <= fillers


def explain_texture(name: str, profile: dict[str, object], word: str) -> str:
    facts = profile.get("recommendation")
    tags = facts.get("textures") if isinstance(facts, dict) else None
    parts = (
        [
            (tag["component"], tag["texture"])
            for tag in tags
            if isinstance(tag, dict) and tag.get("component") and tag.get("texture")
        ]
        if isinstance(tags, list)
        else []
    )
    match = next((part for part, value in parts if value == word), None)
    if match:
        contrast = next(
            (
                f", while the {part} is {value}"
                for part, value in parts
                if value != word
            ),
            "",
        )
        return f"In {name}, the {match} is {word}{contrast}."
    description = profile.get("texture")
    if not has_texture(profile, word):
        detail = f" The menu describes it as {description}." if description else ""
        return f"I wouldn’t count on {name} being {word}." + detail
    return f"The menu describes {name} as {description or word}."
