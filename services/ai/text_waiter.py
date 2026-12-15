"""Localized, closed vocabulary for verified guest replies."""

import re
from text_turn_models import CheckedLine, ReplyStyle, TurnRequest


def style_for(turn: TurnRequest) -> ReplyStyle:
    text = turn.question.casefold()
    if re.search("[ऀ-ॿ]", text):
        if re.search(
            "खुसखुशीत|कुरकुरीत|तिखट|नमस्कार|आणखी|अजून|काही|नको|काय|किती|किंमत|जण|सोबत|बद्दल|मला|पाहिजे|हव|आहे|सुचवा|हलके|हलकं|धन्यवाद मित्रा",
            text,
        ):
            return "mr"
        if re.search(
            "कुरकुरा|खस्ता|क्या|कुछ|नहीं|और|चाहिए|साथ|हल्क|कितने|है|दाम|शुक्रिया|बताओ", text
        ):
            return "hi"
        return "mr" if turn.locale == "mr" else "hi"
    if re.search(
        r"\b(khuskhushit|kurkurit|tikhat|namaskar|dhanyavad|ajun|aankhi|aanakhi|anakhi|kahi|kaay|kay|mala|nako|kiti|sobat|pahije|aahe|ahe|hava|halka asa)\b",
        text,
    ):
        return "mr-Latn"
    if re.search(
        r"\b(kurkura|kurkuri|khasta|teekha|kitna|usme|isme|bhai|bhook|kya|kuch|aur|yeh?|nahi|nahin|dusra|doosra|saath|sath|kitne|chahiye|hai[n]?|halka|halki|shukriya|batao|namaste|dhanyavaad)\b",
        text,
    ):
        return "hi-Latn"
    if re.search(
        r"\b(hungry|crispy|crunchy|spicy|first|second|ingredients|hello|hi|hey|thanks?|thank|what|how|tell|price|recommend|else|light|lite|not|this|please|popular|filling|for|with|more|another|something|under)\b",
        text,
    ):
        return "en"
    return turn.memory.replyStyle or turn.locale


# The model may choose a lead-in. All interpolated content comes from recheck.
COPY = {
    "en": dict(
        with_side="with {side}",
        unknown_texture="Texture isn’t listed",
        crisp="For a bit of crunch, I’d go with {items}.",
        crisp_more="For something else with a crunch, try {items}.",
        texture_gap="I couldn’t find a confirmed match for that texture. Shall I look at other textures?",
        texture_end="That’s all I found with that texture. Want to try a different texture?",
        budget_gap="I couldn’t find another option within that budget. What total would work for you?",
        missing="I couldn’t find that on the available menu. Would you like a suggestion instead?",
        unknown_heat="Heat isn’t listed",
        unknown_ingredients="Ingredients aren’t listed",
        sweetness="Sweetness",
        sourness="Sourness",
        which="Which dish did you have in mind?",
        interim="For now, here are single-portion prices — {items}.",
        light_offer="For something light, how about {items}?",
        light_suggest="I’d go with {items} for a light bite.",
        light_more="For a different light bite, how about {items}?",
        hello="Welcome! What are you in the mood for?",
        thanks="You’re welcome!",
        clarify="Would you like something light or something filling?",
        party="How many people are sharing?",
        gap="I couldn’t confirm a match right now. Would you like to check with the staff?",
        empty="That’s all I could find for those preferences. Would you like to try a different budget or ask the staff?",
        light_end="That’s all the light options I could find. Would something more filling work?",
        offer="How about {items}?",
        suggest="I’d suggest {items}.",
        more="Let’s try something different — {items}.",
        popular="I don’t have popularity figures, but I’d suggest {items}.",
        compare="Here’s the comparison — {items}.",
        join=" or ",
        light="light option",
        heat="Heat",
        total="Menu subtotal {price} before taxes and charges.",
        estimate="Please confirm serving sizes with staff.",
    ),
    "hi-Latn": dict(
        with_side="{side} ke saath",
        unknown_texture="Texture nahi likha hai",
        crisp="Kuch kurkura khana hai toh {items} try kijiye.",
        crisp_more="Kurkure mein {items} bhi try kar sakte hain.",
        texture_gap="Is texture ka koi match nahi mila. Kuch alag dikhaun?",
        texture_end="Is texture mein abhi itna hi hai. Kuch alag dikhaun?",
        budget_gap="Is budget mein aur kuch nahi mila. Total kitne tak chalega?",
        missing="Abhi menu mein yeh nahi mila. Kuch aur suggest karun?",
        unknown_heat="Teekhaapan nahi likha hai",
        unknown_ingredients="Ingredients nahi likhe hain",
        sweetness="Mithaas",
        sourness="Khattapan",
        which="Kaunsi dish ki baat kar rahe hain?",
        interim="Tab tak ek portion ke daam dekhiye — {items}.",
        light_offer="Light mein {items} kaisa rahega?",
        light_suggest="Aap light mein {items} le sakte hain.",
        light_more="Koi baat nahi! Light mein {items} bhi hai.",
        hello="Namaste! Aaj kya khane ka mann hai?",
        thanks="Khushi hui!",
        clarify="Kuch halka chahiye ya pet bhar ke khana hai?",
        party="Kitne log hain?",
        gap="Abhi koi match confirm nahi hua. Staff se poochhein?",
        empty="Is pasand mein abhi itna hi hai. Kuch badlein ya staff se poochhein?",
        light_end="Light mein abhi itna hi hai. Thoda filling chalega?",
        offer="{items} kaisa rahega?",
        suggest="Aap {items} le sakte hain.",
        more="Koi baat nahi! Phir {items} kaisa rahega?",
        popular="Popularity ka pata nahi, par aap {items} try kar sakte hain.",
        compare="Dono ka farq dekhiye — {items}.",
        join=" ya ",
        light="halka",
        heat="Teekhaapan",
        total="Menu ka total {price} hai, tax aur charges alag ho sakte hain.",
        estimate="Serving size staff se poochh lein.",
    ),
    "hi": dict(
        with_side="{side} के साथ",
        unknown_texture="बनावट दर्ज नहीं है",
        crisp="कुछ कुरकुरा पसंद है तो {items} लीजिए।",
        crisp_more="कुरकुरे में {items} भी ले सकते हैं।",
        texture_gap="इस बनावट का कोई विकल्प नहीं मिला। कुछ अलग दिखाऊँ?",
        texture_end="इस बनावट में अभी इतना ही है। कुछ अलग दिखाऊँ?",
        budget_gap="इस बजट में और कुछ नहीं मिला। कुल कितने तक चलेगा?",
        missing="अभी मेनू में यह नहीं मिला। कुछ और सुझाऊँ?",
        unknown_heat="तीखापन दर्ज नहीं है",
        unknown_ingredients="सामग्री दर्ज नहीं है",
        sweetness="मिठास",
        sourness="खट्टापन",
        which="आप किस व्यंजन की बात कर रहे हैं?",
        interim="फ़िलहाल एक सर्विंग के दाम देखिए — {items}।",
        light_offer="कुछ हल्का लेना हो तो {items} कैसा रहेगा?",
        light_suggest="हल्के में आप {items} ले सकते हैं।",
        light_more="कोई बात नहीं! हल्के में {items} भी है।",
        hello="नमस्ते! आज क्या खाने का मन है?",
        thanks="खुशी हुई!",
        clarify="कुछ हल्का लेंगे या पेट भरकर खाना चाहेंगे?",
        party="कितने लोग हैं?",
        gap="अभी कोई विकल्प पक्का नहीं कर पाया। स्टाफ से पूछें?",
        empty="इस पसंद में अभी इतना ही है। कुछ बदलें या स्टाफ से पूछें?",
        light_end="हल्के विकल्पों में अभी इतना ही है। कुछ पेट भरने वाला चलेगा?",
        offer="{items} कैसा रहेगा?",
        suggest="आप {items} ले सकते हैं।",
        more="कोई बात नहीं! फिर {items} कैसा रहेगा?",
        popular="लोकप्रियता की जानकारी नहीं है, पर आप {items} ले सकते हैं।",
        compare="दोनों का फ़र्क देखिए — {items}।",
        join=" या ",
        light="हल्का विकल्प",
        heat="तीखापन",
        total="मेनू का जोड़ {price} है, टैक्स और शुल्क अलग हो सकते हैं।",
        estimate="सर्विंग की मात्रा स्टाफ से पूछ लें।",
    ),
    "mr": dict(
        with_side="{side} सोबत",
        unknown_texture="पोताची नोंद नाही",
        crisp="काहीतरी कुरकुरीत हवं असेल तर {items} घ्या.",
        crisp_more="कुरकुरीत पदार्थांमध्ये {items} देखील आहे.",
        texture_gap="अशा पोताचा पदार्थ सापडला नाही. वेगळं काही दाखवू का?",
        texture_end="या पोताचे एवढेच पर्याय आहेत. वेगळं काही दाखवू का?",
        budget_gap="या बजेटमध्ये आणखी काही सापडलं नाही. एकूण कितीपर्यंत चालेल?",
        missing="सध्या मेनूमध्ये हा पदार्थ दिसत नाही. दुसरा काही सुचवू का?",
        unknown_heat="तिखटपणाची नोंद नाही",
        unknown_ingredients="साहित्याची नोंद नाही",
        sweetness="गोडवा",
        sourness="आंबटपणा",
        which="कोणता पदार्थ म्हणताय?",
        interim="तोपर्यंत एका सर्व्हिंगचे दर पाहा — {items}.",
        light_offer="हलकं हवं असेल तर {items} कसं वाटतं?",
        light_suggest="हलकं म्हणून तुम्ही {items} घेऊ शकता.",
        light_more="हरकत नाही! हलकं म्हणून {items} पण आहे.",
        hello="नमस्कार! आज काय खावंसं वाटतंय?",
        thanks="आनंद झाला!",
        clarify="काही हलकं हवं की पोटभर?",
        party="किती जण आहात?",
        gap="सध्या पर्यायाची खात्री करता आली नाही. स्टाफला विचारूया का?",
        empty="या आवडीनुसार एवढेच पर्याय आहेत. काही बदलूया की स्टाफला विचारूया?",
        light_end="हलके पर्याय एवढेच आहेत. पोटभर काही चालेल का?",
        offer="{items} कसं वाटतं?",
        suggest="तुम्ही {items} घेऊ शकता.",
        more="हरकत नाही! मग {items} कसं वाटतं?",
        popular="लोकप्रियतेची माहिती नाही, पण तुम्ही {items} घेऊ शकता.",
        compare="दोन्ही पाहूया — {items}.",
        join=" किंवा ",
        light="हलका पर्याय",
        heat="तिखटपणा",
        total="मेनूची बेरीज {price} आहे, कर आणि शुल्क वेगळे असू शकतात.",
        estimate="प्रमाण स्टाफला विचारून घ्या.",
    ),
    "mr-Latn": dict(
        with_side="{side} sobat",
        unknown_texture="Pot lihilela nahi",
        crisp="Kahi kurkurit hava asel tar {items} ghya.",
        crisp_more="Kurkurit padarthanmadhye {items} pan aahe.",
        texture_gap="Asa padarth sapadla nahi. Vegla kahi dakhavu ka?",
        texture_end="Ase evdhech paryay aahet. Vegla kahi dakhavu ka?",
        budget_gap="Ya budgetmadhe ajun kahi sapadla nahi. Ekun kiti paryant chalel?",
        missing="Ha padarth sadhya menu madhe disat nahi. Dusra kahi suchavu ka?",
        unknown_heat="Tikhatpana lihilela nahi",
        unknown_ingredients="Sahitya lihilela nahi",
        sweetness="Godva",
        sourness="Ambatpana",
        which="Konta padarth mhantay?",
        interim="Toparyant eka serving che dar paha — {items}.",
        light_offer="Halka hava asel tar {items} kasa vatata?",
        light_suggest="Halka mhanun tumhi {items} gheu shakta.",
        light_more="Harkat nahi! Halka mhanun {items} pan aahe.",
        hello="Namaskar! Aaj kay khavasa vatatay?",
        thanks="Anand zala!",
        clarify="Kahi halka hava ki potbhar?",
        party="Kiti jan aahat?",
        gap="Sadhya khatri karta aali nahi. Staff la vicharuya?",
        empty="Evdhech paryay aahet. Kahi badluya ki staff la vicharuya?",
        light_end="Halke paryay evdhech aahet. Potbhar kahi chalel ka?",
        offer="{items} kasa vatata?",
        suggest="Tumhi {items} gheu shakta.",
        more="Harkat nahi! Mag {items} kasa vatata?",
        popular="Popularity mahit nahi, pan tumhi {items} gheu shakta.",
        compare="Donhi pahuya — {items}.",
        join=" kinva ",
        light="halka paryay",
        heat="Tikhatpana",
        total="Menu chi berij {price} aahe, tax ani charges vegle asu shaktat.",
        estimate="Praman staff la vicharun ghya.",
    ),
}


def detail(
    line: CheckedLine,
    style: ReplyStyle,
    reason: str | None,
    *,
    include_texture: bool = True,
) -> str | None:
    profile = line.dish.profile
    copy = COPY[style]
    if line.matchedTextures and include_texture:
        return ", ".join(line.matchedTextures)
    if reason == "texture":
        if isinstance(profile.get("texture"), str):
            return str(profile["texture"])
        facts = profile.get("recommendation")
        tags = facts.get("textures") if isinstance(facts, dict) else None
        if isinstance(tags, list):
            parts = [
                " ".join(filter(None, [t.get("texture"), t.get("component")]))
                for t in tags[:2]
                if isinstance(t, dict)
                and isinstance(t.get("texture"), str)
                and isinstance(t.get("component", ""), str)
            ]
            if parts:
                return ", ".join(parts)
        return copy["unknown_texture"]
    if reason in {"heat", "sweetness", "sourness"}:
        value = profile.get(reason)
        if type(value) is int and 1 <= value <= 10:
            return f"{copy[reason]} {value}/10"
        if reason == "heat":
            return copy["unknown_heat"]
    if reason == "ingredients":
        ingredients = profile.get("ingredients")
        return (
            ingredients
            if isinstance(ingredients, str) and ingredients
            else copy["unknown_ingredients"]
        )
    if line.lightPreferenceBasis == "light_meal":
        return copy["light"]
    if line.lightPreferenceBasis == "listed_calories" and isinstance(
        profile.get("calories"), int
    ):
        return f"{profile['calories']} kcal / serving"
    facts = profile.get("recommendation")
    for key in (reason, "ingredients", "texture", "portion", "occasion", "gravy"):
        if not key:
            continue
        value = profile.get(key)
        if key == "includedSides" and isinstance(facts, dict):
            sides = facts.get(key)
            if isinstance(sides, list) and sides and isinstance(sides[0], str):
                return sides[0]
        if (
            isinstance(value, str)
            and value.strip()
            and len(value) <= 80
            and value != "na"
        ):
            return value.strip().rstrip(".।")
    return None
