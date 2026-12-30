"""Hindi and Marathi menu vocabulary and rendering using only checked menu values."""

import re
from collections.abc import Iterable
from text_turn_models import (
    Candidates,
    Checked,
    Dish,
    FactRule,
    Interpretation,
    MenuCard,
    TurnMemory,
)
from waiter_plan import WaiterPlan
from text_waiter import spoken_offer

NAME = {
    "Paneer Tikka": "पनीर टिक्का",
    "Dhokla": "ढोकळा",
    "Samosa": "समोसा",
    "Vada Pav": "वडापाव",
    "Pav Bhaji": "पावभाजी",
    "Idli": "इडली",
    "Uttapam": "उत्तप्पा",
    "Palak Paneer": "पालक पनीर",
    "Shahi Paneer": "शाही पनीर",
    "Paneer Butter Masala": "पनीर बटर मसाला",
    "Aloo Gobi": "आलू गोबी",
    "Chana Masala": "चना मसाला",
    "Dal Makhani": "डाळ मखनी",
    "Rajma": "राजमा",
    "Khichdi": "खिचडी",
    "Naan": "नान",
    "Gulab Jamun": "गुलाबजाम",
    "Jalebi": "जिलेबी",
    "Rice Kheer": "तांदळाची खीर",
    "Rasgulla": "रसगुल्ला",
}
TEXTURE = {
    "firm outside and soft inside": "बाहेरून घट्ट आणि आतून मऊ",
    "airy and springy": "हलका आणि स्पंजासारखा",
    "a crisp, flaky shell with a soft potato and pea filling": "बाहेरून खुसखुशीत, आत बटाटा आणि मटारचं मऊ सारण",
    "a crunchy coating on the potato fritter inside a soft bun": "वड्याचं आवरण कुरकुरीत आणि पाव मऊ",
    "thick and buttery": "दाट आणि लोण्यामुळे मऊसर",
    "soft and porous": "मऊ आणि जाळीदार",
    "spongy with crisp edges": "मधला भाग मऊ आणि कडा कुरकुरीत",
    "silky spinach with tender cubes": "मऊ पनीर आणि रेशमी पालक",
    "velvety with soft cubes": "मखमली रस्सा आणि मऊ पनीर",
    "smooth with soft paneer": "गुळगुळीत रस्सा आणि मऊ पनीर",
    "tender with browned edges": "मऊ आणि कडा खरपूस",
    "firm chickpeas with creamy centres": "चणे बाहेरून घट्ट आणि आतून मऊ",
    "thick and creamy": "दाट आणि मलईदार",
    "soft beans in thick gravy": "दाट रस्स्यात मऊ राजमा",
    "soft and spoonable": "मऊ आणि सरसरीत",
    "chewy with puffy edges": "चिवट आणि कडा फुगलेल्या",
    "soft and syrup soaked": "मऊ आणि पाकात मुरलेले",
    "crisp with a juicy centre": "बाहेरून कुरकुरीत आणि आत रसाळ",
    "creamy with soft rice grains": "मलईदार आणि तांदळाचे दाणे मऊ",
    "spongy and juicy": "स्पंजासारखा मऊ आणि रसाळ",
}
COLOUR = {
    "golden cubes with charred edges": "कडा भाजलेले सोनेरी तुकडे",
    "pale yellow squares with mustard seeds": "वर मोहरी असलेल्या फिकट पिवळ्या वड्या",
    "golden triangles": "सोनेरी त्रिकोणी आकार",
    "golden fritter in a split bun": "पावात सोनेरी वडा",
    "orange red mash beside toasted buns": "केशरी लाल भाजी आणि शेजारी भाजलेले पाव",
    "white round domes": "पांढरी आणि गोलसर",
    "white pancake dotted with red and green": "पांढऱ्या उत्तप्प्यावर लाल आणि हिरवे ठिपके",
    "ivory cubes in deep green sauce": "गडद हिरव्या रस्स्यात पांढरट तुकडे",
    "pale orange sauce with cream swirls": "फिकट केशरी रस्स्यावर सायीची नक्षी",
    "bright orange gravy with ivory cubes": "केशरी रस्स्यात पांढरट तुकडे",
    "turmeric yellow florets and potato chunks": "हळदीने पिवळे झालेले फ्लॉवर आणि बटाट्याचे तुकडे",
    "brown chickpeas in red sauce": "लाल रस्स्यात तपकिरी चणे",
    "dark brown lentils streaked with cream": "गडद तपकिरी डाळीवर सायीच्या रेघा",
    "red beans in rust coloured gravy": "तांबूस रस्स्यात लाल राजमा",
    "yellow rice with visible lentils": "पिवळ्या भातात दिसणारी डाळ",
    "cream oval with toasted brown spots": "फिकट अंडाकृती नानवर भाजलेले तपकिरी ठिपके",
    "dark brown balls in amber syrup": "सोनेरी पाकात गडद तपकिरी गोळे",
    "glossy orange coils": "चमकदार केशरी वेटोळी",
    "ivory pudding with green pistachios": "पांढरट खिरीत हिरवे पिस्ते",
    "white balls in clear syrup": "पारदर्शक पाकात पांढरे गोळे",
}
PORTION = {
    "6 cubes": "६ तुकडे",
    "4 squares": "४ वड्या",
    "2 pieces": "२ नग",
    "1 bun": "१ पाव",
    "250 g mash and 2 buns": "२५० ग्रॅम भाजी आणि २ पाव",
    "3 cakes": "३ इडल्या",
    "1 large pancake": "१ मोठा उत्तप्पा",
    "250 g bowl": "२५० ग्रॅमची वाटी",
    "220 g plate": "२२० ग्रॅमची प्लेट",
    "250 ml bowl": "२५० मिलीची वाटी",
    "300 g bowl": "३०० ग्रॅमची वाटी",
    "1 flatbread": "१ नान",
    "3 spirals": "३ जिलेब्या",
    "150 ml bowl": "१५० मिलीची वाटी",
}

HI_PORTION = {
    "6 cubes": "६ टुकड़े",
    "4 squares": "४ टुकड़े",
    "2 pieces": "२ पीस",
    "1 bun": "१ पाव",
    "250 g mash and 2 buns": "२५० ग्राम भाजी और २ पाव",
    "3 cakes": "३ इडलियाँ",
    "1 large pancake": "१ बड़ा उत्तपम",
    "250 g bowl": "२५० ग्राम की कटोरी",
    "220 g plate": "२२० ग्राम की प्लेट",
    "250 ml bowl": "२५० मिली की कटोरी",
    "300 g bowl": "३०० ग्राम की कटोरी",
    "1 flatbread": "१ नान",
    "3 spirals": "३ जलेबियाँ",
    "150 ml bowl": "१५० मिली की कटोरी",
}
HI_COLOUR = {
    "golden cubes with charred edges": "सुनहरे टुकड़े और भुने हुए किनारे",
    "pale yellow squares with mustard seeds": "हल्के पीले टुकड़ों पर राई",
    "golden triangles": "सुनहरा और तिकोना",
    "golden fritter in a split bun": "पाव के बीच सुनहरा वड़ा",
    "orange red mash beside toasted buns": "नारंगी लाल भाजी के साथ सिके हुए पाव",
    "white round domes": "सफेद और गोल",
    "white pancake dotted with red and green": "सफेद उत्तपम पर लाल और हरे बिंदु",
    "ivory cubes in deep green sauce": "गहरे हरे पालक में सफेद टुकड़े",
    "pale orange sauce with cream swirls": "हल्की नारंगी ग्रेवी पर मलाई की लकीरें",
    "bright orange gravy with ivory cubes": "नारंगी ग्रेवी में सफेद टुकड़े",
    "turmeric yellow florets and potato chunks": "हल्दी से पीले गोभी और आलू के टुकड़े",
    "brown chickpeas in red sauce": "लाल ग्रेवी में भूरे चने",
    "dark brown lentils streaked with cream": "गहरी भूरी दाल पर मलाई की लकीरें",
    "red beans in rust coloured gravy": "लाल भूरी ग्रेवी में लाल राजमा",
    "yellow rice with visible lentils": "पीले चावल में दाल के दाने",
    "cream oval with toasted brown spots": "अंडाकार नान पर भूरे धब्बे",
    "dark brown balls in amber syrup": "सुनहरी चाशनी में गहरे भूरे गोले",
    "glossy orange coils": "चमकदार नारंगी छल्ले",
    "ivory pudding with green pistachios": "सफेद खीर में हरे पिस्ते",
    "white balls in clear syrup": "साफ चाशनी में सफेद गोले",
}
HI_TEXTURE = {
    "firm outside and soft inside": "बाहर से थोड़ा सख्त और अंदर से मुलायम",
    "airy and springy": "हल्का और स्पंजी",
    "a crisp, flaky shell with a soft potato and pea filling": "बाहर से खस्ता और अंदर आलू मटर की नरम भरावन",
    "a crunchy coating on the potato fritter inside a soft bun": "वड़े की परत कुरकुरी है और पाव मुलायम",
    "thick and buttery": "गाढ़ी और मक्खन जैसी मुलायम",
    "soft and porous": "मुलायम और जालीदार",
    "spongy with crisp edges": "बीच में स्पंजी और किनारे कुरकुरे",
    "silky spinach with tender cubes": "पालक की मखमली ग्रेवी में नरम पनीर",
    "velvety with soft cubes": "मखमली ग्रेवी और नरम पनीर",
    "smooth with soft paneer": "मुलायम पनीर और एकदम स्मूद ग्रेवी",
    "tender with browned edges": "नरम और किनारों पर सिके हुए",
    "firm chickpeas with creamy centres": "चने बाहर से सख्त और अंदर से नरम",
    "thick and creamy": "गाढ़ी और मलाईदार",
    "soft beans in thick gravy": "गाढ़ी ग्रेवी में नरम राजमा",
    "soft and spoonable": "मुलायम और चम्मच से आसानी से खा सकते हैं",
    "chewy with puffy edges": "चबाने में थोड़ा सख्त और किनारे फूले हुए",
    "soft and syrup soaked": "मुलायम और चाशनी में भीगे हुए",
    "crisp with a juicy centre": "बाहर से कुरकुरी और अंदर रसीली",
    "creamy with soft rice grains": "मलाईदार खीर में चावल के मुलायम दाने",
    "spongy and juicy": "स्पंजी और रस से भरा हुआ",
}
HI_NAME = {
    "Paneer Tikka": "पनीर टिक्का",
    "Dhokla": "ढोकला",
    "Samosa": "समोसा",
    "Vada Pav": "वड़ा पाव",
    "Pav Bhaji": "पाव भाजी",
    "Idli": "इडली",
    "Uttapam": "उत्तपम",
    "Palak Paneer": "पालक पनीर",
    "Shahi Paneer": "शाही पनीर",
    "Paneer Butter Masala": "पनीर बटर मसाला",
    "Aloo Gobi": "आलू गोभी",
    "Chana Masala": "चना मसाला",
    "Dal Makhani": "दाल मखनी",
    "Rajma": "राजमा",
    "Khichdi": "खिचड़ी",
    "Naan": "नान",
    "Gulab Jamun": "गुलाब जामुन",
    "Jalebi": "जलेबी",
    "Rice Kheer": "चावल की खीर",
    "Rasgulla": "रसगुल्ला",
}
SWEET = r"मीठ|मिठास|meeth|mithai|गोड|मिठाई|स्वीट|डेझर्ट|\b(sweet|dessert|god|goad)\b"
CRISP = (
    r"कुरकुर|खस्ता|करार|kurkur|कुरकुरीत|खुसखुशीत|क्रिस्पी|क्रिस्पि|क्रंची|crispy|crunchy|kurkurit"
)


def active_preferences(question: str) -> str:
    """Drop a waived crispy requirement when the diner asks for just sweets."""
    if not re.search(r"(?:फक्त|सिर्फ़?|केवल|only|just)\s+(?:" + SWEET + ")", question):
        return question
    return re.sub(
        r"(?:" + CRISP + r")\s+(?:नसेल(?:\s+पाहिजे)?|नको|नाही|नहीं(?:\s+चाहिए)?)",
        " ",
        question,
    )


DETAILS = {
    "price": "कीमत|दाम|कितने का|कितने की|कितने रुपए|कितने रुपये|किंमत|कितीला|केवढ्याला|price|kiti la|how much",
    "portion": "कितने पीस|कितना मिलेगा|किती नग|किती मिळ|किती तुकडे|प्रमाण|प्लेट|portion",
    "minutes": "कितनी देर|कितना समय|किती वेळ|मिनिट",
    "colour": "रंग|दिख|दिसत",
    "sweetness": SWEET,
    "heat": "तीख|मिर्च|teekha|तिखट|tikhat|spicy",
    "texture": CRISP + "|पोत|मऊ",
    "ingredients": "क्या होता|क्या डाल|सामग्री|काय असत|काय घाल|घटक|इंग्रेडिएंट|इन्ग्रेडिएंट|इंग्रीडियंट|ingredients?|kay aste|kay asta",
    "aroma": "स्वाद कैसा|चव कशी|सुगंध|खुशबू",
}


def detail_follow_up(question: str) -> list[str]:
    """Recognize short attribute questions with an implicit or explicit referent."""
    if not re.search(
        r"^(?:किती|कितना|कितने|इसका|इसकी|इसमें|उसका|उसकी|उसमें|त्याचा|त्याची|त्यात|यात|tyat|kitna|kitni|kiti|how much)(?:\s|$)",
        question,
    ):
        return []
    if re.search(
        r"सुचव|सुझा|चाहिए|पाहिजे|हवं|recommend|suggest|want|something|under", question
    ):
        return []
    return [key for key, pattern in DETAILS.items() if re.search(pattern, question)]


# Translate only matching, verified menu notes. A changed recipe falls back to
# the checked texture instead of relying on the dish name.
HI_SPECIAL = {
    "The charred edges give the paneer a smoky bite.": "किनारों पर हल्का सा स्मोकी स्वाद आता है",
    "The spinach is blended smooth around tender cubes of paneer.": "पालक की मखमली ग्रेवी में पनीर के नरम टुकड़े हैं",
    "Cashews and cream give the gravy a mild, almost sweet finish.": "काजू और क्रीम से ग्रेवी में हल्की सी मिठास आती है",
    "A little tomato tang balances the buttery sauce.": "मक्खन की ग्रेवी में टमाटर की हल्की खटास है",
}


def compact_name(text: str) -> str:
    return (
        text.lower()
        .replace(" ", "")
        .replace("़", "")
        .replace("पावभाजि", "पावभाजी")
        .replace("जलेबी", "जिलेबी")
        .replace("वडापांव", "वडापाव")
    )


def dish_name(dish: Dish, lang: str) -> str:
    """The restaurant's approved name, or the demo menu's own translation."""
    titles = HI_NAME if lang == "hi" else NAME if lang == "mr" else {}
    return dish.names.get(lang) or titles.get(dish.name, dish.name)


def named_dishes(question: str, dishes: Iterable[Dish]) -> set[str]:
    compact = compact_name(question)
    return {
        dish.id
        for dish in dishes
        if any(
            compact_name(label) in compact
            for label in (
                dish.name,
                *dish.names.values(),
                dish_name(dish, "mr"),
                dish_name(dish, "hi"),
            )
        )
    }


def refine_search(question: str, parsed: Interpretation) -> None:
    intent = parsed.intent
    assert intent
    parsed.action = "more" if parsed.action == "more" else "recommend"
    parsed.requestedDish = parsed.secondDish = None
    if re.search(CRISP, question) and not any(
        r.field == "texture" for r in intent.facts
    ):
        intent.facts.append(FactRule(field="texture", mode="required", value="crispy"))
    if not any(r.field == "gravy" for r in intent.facts):
        if re.search(r"\bdry\b|ड्राय|सूखा|कोरड", question):
            intent.facts.append(
                FactRule(field="gravy", mode="required", value="no gravy")
            )
        elif re.search(r"ग्रेवी|ग्रेव्ही|रस्सा|\bgravy\b", question):
            intent.facts.append(FactRule(field="gravy", mode="required", value="thick"))


def resolve(
    question: str,
    parsed: Interpretation,
    memory: TurnMemory,
    batch: Candidates,
    plan: WaiterPlan | None,
    fields: list[str],
) -> bool:
    intent = parsed.intent
    assert intent
    dishes = {d.id: d.name for group in batch.groups for d in group.dishes}
    named = named_dishes(question, (d for group in batch.groups for d in group.dishes))
    subjects = [key for key in dishes if key in named]
    details = [key for key, pattern in DETAILS.items() if re.search(pattern, question)]
    if not details and plan and plan.detail:
        details = [plan.detail]
    sweet = bool(re.search(SWEET, question))
    crisp = bool(re.search(CRISP, question))
    craving = bool(
        re.search(
            "खाना|खाने|कुछ|चाहिए|बताइए|kuch|khana|खाय|खाऊ|काही|सुचव|हवं|हवी|हवा|पाहिजे|khay|want|recommend|something",
            question,
        )
    )
    if not subjects and not craving and details:
        previous = [key for key in memory.lastShownDishIds if key in dishes]
        if re.search("पहिल|पहल", question):
            subjects = previous[:1]
        elif re.search("दुसर|दूसर", question):
            subjects = previous[1:2]
        elif (
            re.search(
                "इसका|उसका|इसमें|उसमें|इनमें|दोनों|ये |वो |सच में|होता है|यात|त्यात|दोन्ही|हे |तो |ती |ते |त्याच|याच|खरंच|असतो का|आहे का",
                question,
            )
            or details[0] in ("price", "portion", "minutes", "colour")
            or (len(previous) == 1 and detail_follow_up(question))
        ):
            subjects = previous[:2]
        elif plan and plan.subject and set(plan.subject) <= set(previous):
            subjects = plan.subject
    if subjects:
        parsed.requestedDish = dishes[subjects[0]]
        parsed.secondDish = dishes[subjects[1]] if len(subjects) > 1 else None
        if parsed.action != "pairing":
            parsed.action = "compare" if parsed.secondDish else "describe"
            fields.extend(key for key in details if key not in fields)
        return True
    if re.search("नहीं|नको|नाही|nako|not ", question) and (sweet or crisp):
        return False
    more = parsed.action == "more"
    texture = "crispy" if crisp else None if sweet else plan.texture if plan else None
    tags = ["sweet"] if sweet else list(plan.preferences) if plan else []
    if more and not texture and not tags:
        texture = memory.texture
        if memory.preference:
            tags = [memory.preference]
    if texture or tags or (plan and plan.suggestions):
        if texture:
            intent.facts.append(
                FactRule(field="texture", mode="required", value=texture)
            )
        for tag in tags:
            intent.facts.append(
                FactRule(field="preference", mode="required", value=tag)
            )
        parsed.action = "more" if more else "recommend"
        parsed.requestedDish = None
        parsed.secondDish = None
    return True


def render(
    cards: list[MenuCard],
    results: list[Checked],
    fields: list[str],
    suggest: bool,
    hi: bool,
    question: str = "",
    opening: str = "",
) -> str | None:
    dishes = {line.dishId: line.dish for result in results for line in result.lines}
    parts = []
    for card in cards:
        dish = dishes[card.dishId]
        profile = dish.profile
        card.name = dish_name(dish, "hi" if hi else "mr")
        card.portion = (HI_PORTION if hi else PORTION).get(
            card.portion or "", card.portion
        )
        rec = profile.get("recommendation")
        demo = rec.get("demo") if isinstance(rec, dict) else None
        if not isinstance(demo, dict):
            demo = {}
        facts = []
        for field in fields or ["texture"]:
            value = profile.get(field, demo.get(field))
            if field == "price":
                facts.append(
                    f"{'कीमत' if hi else 'किंमत'} {card.unitPricePaise / 100:g} रुपये"
                )
            elif field == "portion" and card.portion:
                facts.append(("एक प्लेट में " if hi else "एका प्लेटमध्ये ") + card.portion)
            elif field == "texture" and str(value) in TEXTURE:
                facts.append((HI_TEXTURE if hi else TEXTURE)[str(value)])
            elif field == "colour" and str(value) in COLOUR:
                facts.append((HI_COLOUR if hi else COLOUR)[str(value)])
            elif field == "minutes" and isinstance(value, int):
                facts.append(
                    f"करीब {value} मिनट लगेंगे" if hi else f"अंदाजे {value} मिनिटं लागतील"
                )
            elif field in ("sweetness", "heat") and isinstance(value, int):
                if suggest and field == "heat":
                    facts.append(
                        ("काफ़ी तीखा" if hi else "चांगलं तिखट")
                        if value >= 6
                        else ("हल्का तीखा" if hi else "सौम्य तिखट")
                        if value <= 4
                        else ("मध्यम तीखा" if hi else "मध्यम तिखट")
                    )
                    continue
                if hi:
                    label = "मिठास" if field == "sweetness" else "तीखापन"
                    amount = (
                        "बहुत कम"
                        if value <= 3
                        else "काफी ज़्यादा"
                        if value >= 8
                        else "मध्यम"
                    )
                    facts.append(f"{label} {amount} है, दस में से {value}")
                    continue
                label = "गोडपणा" if field == "sweetness" else "तिखटपणा"
                quality = "गोड" if field == "sweetness" else "तिखट"
                amount = (
                    "फारसं " + quality + " नाही"
                    if value <= 3
                    else "खूप " + quality + " आहे"
                    if value >= 8
                    else "मध्यम " + quality + " आहे"
                )
                facts.append(f"{amount}. {label} दहापैकी {value} आहे")
            elif field == "ingredients" and value:
                facts.append(("सामग्री " if hi else "घटक ") + str(value))
            elif field == "aroma" and isinstance(value, str):
                facts.append(
                    ("मेन्यू के अनुसार स्वाद और सुगंध: " if hi else "मेनूनुसार चव आणि सुगंध: ")
                    + value
                )
            elif field in (
                "crunch",
                "oiliness",
                "richness",
                "sourness",
                "bitterness",
                "saltiness",
            ) and isinstance(value, int):
                label = {
                    "crunch": "कुरकुरीतपणा",
                    "oiliness": "तेलकटपणा",
                    "richness": "भरदारपणा",
                    "sourness": "आंबटपणा",
                    "bitterness": "कडूपणा",
                    "saltiness": "खारटपणा",
                }[field]
                if hi:
                    label = {
                        "crunch": "कुरकुरापन",
                        "oiliness": "तेल",
                        "richness": "गाढ़ापन",
                        "sourness": "खटास",
                        "bitterness": "कड़वाहट",
                        "saltiness": "नमक",
                    }[field]
                facts.append(
                    f"{label} दस में से {value}" if hi else f"{label} दहापैकी {value}"
                )
            elif field == "nutrition" and isinstance(profile.get("calories"), int):
                facts.append(
                    f"करीब {profile['calories']} कैलोरी"
                    if hi
                    else f"अंदाजे {profile['calories']} कॅलरी"
                )
        if not facts and suggest:
            detail = profile.get("texture") or profile.get("ingredients")
            facts.append(
                str(detail) if detail else f"{card.unitPricePaise / 100:g} रुपये"
            )
        separator = ", " if suggest else ". "
        card.approvedDetail = separator.join(facts) or (
            "यह जानकारी मेन्यू में नहीं है। कृपया स्टाफ़ से पूछें"
            if hi
            else "ही माहिती मेनूमध्ये नाही. कृपया कर्मचाऱ्यांना विचारा"
        )
        if not suggest:
            parts.append(f"{card.name} — {card.approvedDetail}।")
            continue
        if hi:
            if not fields:
                card.approvedDetail = HI_SPECIAL.get(
                    str(demo.get("special")), card.approvedDetail
                )
            if profile.get("occasion") == "snack":
                parts.append(f"स्टार्टर में {card.name} अच्छा रहेगा — {card.approvedDetail}।")
                continue
            if profile.get("gravy") == "thick" and any(
                dishes[other.dishId].profile.get("occasion") == "snack"
                for other in cards
            ):
                parts.append(
                    f"ग्रेवी पसंद है तो {card.name} लीजिए — {card.approvedDetail}।"
                )
                continue
        if parts:
            lead = "या फिर " if hi else "किंवा "
        elif re.search(r"फक्त|सिर्फ|केवल|only|just", question) and re.search(
            SWEET, question
        ):
            lead = "सिर्फ़ मीठा चाहिए तो " if hi else "फक्त गोड हवं असेल तर "
        elif re.search(CRISP, question) and re.search(SWEET, question):
            lead = "मीठा और कुरकुरा चाहिए तो " if hi else "गोड आणि कुरकुरीत हवंय तर "
        elif re.search(CRISP, question):
            crunchy = (
                "crispy" if "crispy" in question else ("कुरकुरा" if hi else "कुरकुरीत")
            )
            lead = f"कुछ {crunchy} चाहिए तो " if hi else f"{crunchy} हवंय तर "
        else:
            offer = spoken_offer(opening, card.name, "hi" if hi else "mr")
            if offer:
                parts.append(f"{offer} — {card.approvedDetail}।")
                continue
            lead = ""
        verb = (
            (" लीजिए" if hi else " घ्या")
            if not parts
            else (" भी ले सकते हैं" if hi else " पण घेऊ शकता")
        )
        parts.append(f"{lead}{card.name}{verb} — {card.approvedDetail}।")
    return " ".join(parts)
