"""Say which limits left nothing to offer, in the guest's language."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from price_limits import rupees
from text_turn_models import Intent

# English, Hindi, Marathi, Hindi and Marathi in Roman script.
STYLES = ("en", "hi", "mr", "hi-Latn", "mr-Latn")
WORDS: dict[str, tuple[str, str, str, str, str]] = {
    "most": (
        "up to {}",
        "{} तक",
        "{} पर्यंत",
        "{} tak",
        "{} paryant",
    ),
    "below": (
        "under {}",
        "{} से कम",
        "{} पेक्षा कमी",
        "{} se kam",
        "{} peksha kami",
    ),
    "least": (
        "{} or more",
        "{} या ज़्यादा",
        "{} किंवा जास्त",
        "{} ya zyada",
        "{} kinva jast",
    ),
    "above": (
        "over {}",
        "{} से ज़्यादा",
        "{} पेक्षा जास्त",
        "{} se zyada",
        "{} peksha jast",
    ),
    "without": (
        "without {}",
        "{} के बिना",
        "{} नसलेलं",
        "{} ke bina",
        "{} naslela",
    ),
    "with": ("with {}", "{} वाला", "{} असलेलं", "{} wala", "{} aslela"),
    "spicy": ("spicy", "तीखा", "तिखट", "teekha", "tikhat"),
    "mild": ("mild", "कम तीखा", "कमी तिखट", "kam teekha", "kami tikhat"),
    "sweet": ("sweet", "मीठा", "गोड", "meetha", "god"),
    "not sweet": (
        "not sweet",
        "मीठा नहीं",
        "गोड नको",
        "meetha nahi",
        "god nako",
    ),
    "tangy": ("tangy", "खट्टा", "आंबट", "khatta", "ambat"),
    "crispy": ("crispy", "कुरकुरा", "कुरकुरीत", "kurkura", "kurkurit"),
    "main course": (
        "main course",
        "मेन कोर्स",
        "मेन कोर्स",
        "main course",
        "main course",
    ),
    "snack course": ("snack", "स्नैक", "स्नॅक", "snack", "snack"),
    "thick": (
        "thick gravy",
        "गाढ़ी ग्रेवी",
        "घट्ट रस्सा",
        "gaadhi gravy",
        "ghatta rassa",
    ),
    "veg": ("vegetarian", "शाकाहारी", "शाकाहारी", "shakahari", "shakahari"),
    "party": (
        "enough for everyone",
        "सबके लिए काफ़ी",
        "सगळ्यांना पुरेल असं",
        "sabke liye kaafi",
        "saglyanna purel asa",
    ),
}
REPLY = {
    "nothing": (
        "I couldn’t find a dish for all of this: {limits}.",
        "इन सबसे मेल खाता कुछ नहीं मिला: {limits}।",
        "या सगळ्यात बसणारं काही सापडलं नाही: {limits}.",
        "In sabse match karta kuch nahi mila: {limits}.",
        "Ya saglyat basnara kahi sapadla nahi: {limits}.",
    ),
    "price_most": (
        "Dishes that fit the rest start at {price}. Shall I show you those?",
        "बाकी पसंद के व्यंजन {price} से शुरू होते हैं। दिखाऊँ?",
        "बाकी आवडीचे पदार्थ {price} पासून आहेत. दाखवू का?",
        "Baaki pasand ki dishes {price} se shuru hoti hain. Dikhaun?",
        "Baaki aavdiche padarth {price} pasun aahet. Dakhvu ka?",
    ),
    "price_least": (
        "Dishes that fit the rest go up to {price}. Shall I show you those?",
        "बाकी पसंद के व्यंजन {price} तक के हैं। दिखाऊँ?",
        "बाकी आवडीचे पदार्थ {price} पर्यंतचे आहेत. दाखवू का?",
        "Baaki pasand ki dishes {price} tak ki hain. Dikhaun?",
        "Baaki aavdiche padarth {price} paryantche aahet. Dakhvu ka?",
    ),
    "other": (
        "There are dishes if “{limit}” isn’t a must. Shall I show you those?",
        "अगर “{limit}” ज़रूरी न हो तो और व्यंजन हैं। दिखाऊँ?",
        "“{limit}” गरजेचं नसेल तर इतर पदार्थ आहेत. दाखवू का?",
        "Agar “{limit}” zaroori na ho to aur dishes hain. Dikhaun?",
        "“{limit}” garjecha nasel tar itar padarth aahet. Dakhvu ka?",
    ),
    "change": (
        "Which of these could you change?",
        "इनमें से क्या बदल सकते हैं?",
        "यातलं काय बदलू शकता?",
        "Inmein se kya badal sakte hain?",
        "Yatla kay badlu shakta?",
    ),
    "single": (
        "Would you like to try something else?",
        "कुछ और देखें?",
        "दुसरं काही पाहूया का?",
        "Kuch aur dekhein?",
        "Dusra kahi pahuya ka?",
    ),
}


@dataclass
class Limit:
    key: str
    text: str
    # The same request without this limit. None if it must never be relaxed.
    relaxed: Intent | None


def say(table: tuple[str, str, str, str, str], style: str) -> str:
    return table[STYLES.index(style)]


def _word(value: str, style: str) -> str:
    known = {"crisp": "crispy", "dessert": "sweet"}.get(value, value)
    return say(WORDS[known], style) if known in WORDS else value


def _price(kind: str, paise: int, style: str) -> str:
    # "Cheaper than ₹160" is stored as one paisa less.
    if kind == "most" and paise % 100 == 99:
        kind, paise = "below", paise + 1
    if kind == "least" and paise % 100 == 1:
        kind, paise = "above", paise - 1
    return say(WORDS[kind], style).format(rupees(paise))


def limits(intent: Intent, style: str) -> list[Limit]:
    """Every limit in the request, with the ones to relax first in front."""

    def without(**change: object) -> Intent:
        return intent.model_copy(update=change, deep=True)

    found: list[Limit] = []
    if intent.budgetPaise is not None:
        text = _price("most", intent.budgetPaise, style)
        found.append(Limit("price_most", text, without(budgetPaise=None)))
    if intent.minPricePaise is not None:
        text = _price("least", intent.minPricePaise, style)
        found.append(Limit("price_least", text, without(minPricePaise=None)))
    if intent.requireFullPortions:
        text = _word("party", style)
        # Offering too little food for the group would be misleading.
        found.append(Limit("party", text, None))
    for fact in intent.facts:
        if fact.mode == "required" and fact.field != "excludedIngredient":
            rest = [other for other in intent.facts if other != fact]
            text = _word(fact.value.casefold(), style)
            found.append(Limit("other", text, without(facts=rest)))
    for taste in intent.tastes:
        if taste.mode == "required":
            name = {
                "heat": "spicy" if taste.min >= 5 else "mild",
                "sweetness": "sweet" if taste.min >= 5 else "not sweet",
                "sourness": "tangy",
            }.get(taste.field, taste.field)
            others = [other for other in intent.tastes if other != taste]
            text = _word(name, style)
            found.append(Limit("other", text, without(tastes=others)))
    if intent.diet:
        found.append(Limit("diet", _word(intent.diet, style), None))
    return list({limit.text: limit for limit in found}.values())


def explain(
    found: list[Limit],
    extra: list[str],
    style: str,
    prices: Callable[[Intent], list[int]],
) -> tuple[str, Limit | None]:
    """The reply, and the limit it offers to relax."""
    reply = say(REPLY["nothing"], style).format(
        limits=", ".join([limit.text for limit in found] + extra)
    )
    for limit in found:
        if limit.relaxed is None or not (matching := prices(limit.relaxed)):
            continue
        paise = min(matching) if limit.key == "price_most" else max(matching)
        offer = say(REPLY[limit.key], style)
        return f"{reply} {offer.format(price=rupees(paise), limit=limit.text)}", limit
    ending = "change" if len(found) + len(extra) > 1 else "single"
    return f"{reply} {say(REPLY[ending], style)}", None
