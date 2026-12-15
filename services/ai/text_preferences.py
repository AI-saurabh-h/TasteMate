"""Map guest words to the closed vocabulary of NestJS recommendation rules."""

import re

from text_turn_models import FactRule, Taste, TasteField, TasteRule, Texture

TEXTURES: dict[Texture, str] = {
    "crisp": r"\b(?:crisps?|crispy|crispier|crispyy|crsipy|crispi|crspy|cripsy|crispie|krispy|crunchy|crunch|kurkur[aei]|kurkurit|khasta|khuskhushit)\b|कुरकुर|खस्ता|खुसखुशीत|क्रिस्प|क्रंची",
    "soft": r"\b(?:soft|softer|naram|mulayam|mau)\b|मऊ|नरम|मुलायम",
    "creamy": r"\bcreamy\b|क्रीमी",
    "fluffy": r"\bfluffy\b",
    "chewy": r"\bchewy\b",
    "flaky": r"\bflaky\b",
    "smooth": r"\bsmooth\b",
}


def texture_request(text: str) -> Texture | None:
    if (
        re.search(TEXTURES["crisp"], text)
        and re.search(TEXTURES["soft"], text)
        and re.search(
            r"outside|exterior|inside|cent(?:er|re)|filling|andar|bahar|बाहर|अंदर|आतून|बाहेर",
            text,
        )
    ):
        return "crisp_soft"
    return next(
        (tag for tag, pattern in TEXTURES.items() if re.search(pattern, text)), None
    )


def texture_rules(texture: Texture | None, text: str) -> list[FactRule]:
    if not texture:
        return []
    if texture == "crisp_soft":
        return [
            FactRule(
                field="texture", mode="required", value="crisp", component="exterior"
            ),
            FactRule(
                field="texture", mode="required", value="soft", component="inside"
            ),
        ]
    component = None
    if re.search(r"soft paneer|मऊ पनीर|नरम पनीर", text):
        component = "paneer"
    elif re.search(r"\b(?:outside|exterior|crust)\b", text):
        component = "exterior"
    elif re.search(r"\b(?:inside|centre|center)\b", text):
        component = "inside"
    return [
        FactRule(field="texture", mode="required", value=texture, component=component)
    ]


def taste_request(text: str) -> Taste | None:
    if re.search(
        r"\b(?:mild(?:ly)?|less spicy|not (?:too |very )?spicy|low spice|kam teekha|kam tikhat)\b|कम तीखा|कमी तिखट",
        text,
    ):
        return "mild"
    if re.search(r"\b(?:spicy|spicier|spice|teekha|tikha|tikhat)\b|तीखा|तिखट", text):
        return "spicy"
    if re.search(r"\b(?:sweet|desserts?|meetha|mitha|goad)\b|मीठा|गोड", text):
        return "sweet"
    if re.search(r"\b(?:tangy|sour|khatta)\b|खट्टा|आंबट", text):
        return "tangy"
    return None


def taste_rules(taste: Taste | None) -> list[TasteRule]:
    if not taste:
        return []
    if taste == "mild":
        return [TasteRule(field="heat", mode="required", min=1, max=3)]
    field: TasteField = (
        "heat" if taste == "spicy" else "sweetness" if taste == "sweet" else "sourness"
    )
    return [TasteRule(field=field, mode="required", min=6, max=10)]
