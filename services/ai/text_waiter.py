"""Localized, closed vocabulary for verified guest replies."""

import re
from text_turn_models import CheckedLine, ReplyStyle, TurnRequest


def style_for(turn: TurnRequest) -> ReplyStyle:
    text = turn.question.casefold()
    if re.search("[ऀ-ॿ]", text):
        if re.search(
            "नमस्कार|आणखी|अजून|काही|नको|काय|किती|किंमत|जण|सोबत|बद्दल|मला|पाहिजे|हव|आहे|सुचवा|हलके|हलकं|धन्यवाद मित्रा",
            text,
        ):
            return "mr"
        if re.search("क्या|कुछ|नहीं|और|चाहिए|साथ|हल्क|कितने|है|दाम|शुक्रिया|बताओ", text):
            return "hi"
        return "mr" if turn.locale == "mr" else "hi"
    if re.search(
        r"\b(namaskar|dhanyavad|ajun|aankhi|aanakhi|anakhi|kahi|kaay|kay|mala|nako|kiti|sobat|pahije|aahe|ahe|hava|halka asa)\b",
        text,
    ):
        return "mr-Latn"
    if re.search(
        r"\b(kya|kuch|aur|yeh?|nahi|nahin|dusra|doosra|saath|sath|kitne|chahiye|hai[n]?|halka|halki|shukriya|batao|namaste|dhanyavaad)\b",
        text,
    ):
        return "hi-Latn"
    if re.search(
        r"\b(hello|hi|hey|thanks?|thank|what|how|tell|price|recommend|else|light|lite|not|this|please|popular|filling|for|with|more|another|something|under)\b",
        text,
    ):
        return "en"
    return turn.memory.replyStyle or turn.locale


# Limit generative wording to conversational phrases around a single checked
# dish. A provider cannot insert a second name, price, dietary or stock claim.
OFFER_PATTERNS = {
    "en": r"(?:(?:sure|absolutely|of course|in that case|all right|got it|okay|sounds good),? )?(?:try|you could (?:also )?try|i[’']d (?:try|go with)|how about|let[’']s try) DISH",
    "hi": r"(?:(?:अच्छा|जी|ठीक है|फिर|तो|तो फिर|चलिए|बिल्कुल|हाँ),? )?(?:आप )?DISH (?:लीजिए|ले सकते हैं|आज़मा कर देखिए|ट्राई कीजिए|कैसा रहेगा|भी अच्छा रहेगा)",
    "mr": r"(?:(?:हो|मग|हो मग|बरं|ठीक आहे|चालेल|नक्की|तर मग),? )?(?:तुम्ही )?DISH (?:घ्या|घेऊन बघा|घेऊन पाहा|ट्राय करा|छान लागेल|चालेल का|कसं वाटतं)",
}


def spoken_offer(opening: str, name: str, locale: str) -> str:
    phrase = opening.strip(" .।!,?")
    if "DISH" not in phrase or not re.fullmatch(OFFER_PATTERNS[locale], phrase, re.I):
        return ""
    return phrase.replace("DISH", name)


# The model may choose a lead-in. All interpolated content comes from recheck.
COPY = {
    "en": dict(
        exclude="I can’t tell which dishes leave that out, so I won’t guess. The staff can help, or tell me what you’d like instead.",
        substitution="I can’t confirm ingredients, substitutions or cross-contact. Please check with the kitchen before ordering.",
        unlisted="I’ve only picked from dishes that don’t list {items}.",
        confirmed="The kitchen has confirmed the full ingredient list, and it doesn’t include {items}.",
        none_without="I couldn’t find anything that fits and doesn’t list {items}. You can say “{first} is fine” to include it, or change another preference.",
        price="What’s the most you’d like to spend on a dish? For example, “under ₹150”.",
        similar="They’re close to {name} in taste and texture.",
        which="Which dish did you have in mind?",
        interim="For now, here are single-portion prices — {items}.",
        light_offer="For something light, how about {items}?",
        light_suggest="I’d go with {items} for a light bite.",
        light_more="For a different light bite, how about {items}?",
        hello="Welcome! What are you in the mood for?",
        thanks="You’re welcome!",
        clarify="Would you like something light or something filling?",
        crisp_offer="For a crispy option, how about {items}?",
        sweet_offer="For something sweet, how about {items}?",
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
        exclude="Aap kya nahi khana chahte, yeh mujhe theek se samajh nahi aaya. Aap kya khana chahenge?",
        substitution="Ingredients mein badlav ke liye order se pehle kitchen se pakka kar lein.",
        unlisted="Menu mein inki ingredients mein {items} nahi likha hai.",
        confirmed="Kitchen ne poori ingredients list confirm ki hai, usmein {items} nahi hai.",
        none_without="{items} ke bina aapki pasand ka kuch nahi mila. Koi aur pasand badlein?",
        price="Ek dish par kitna kharch karna chahenge? Jaise “₹150 tak”.",
        similar="Swaad aur texture mein {name} ke kareeb.",
        which="Kaunsi dish ki baat kar rahe hain?",
        interim="Tab tak ek portion ke daam dekhiye — {items}.",
        light_offer="Light mein {items} kaisa rahega?",
        light_suggest="Aap light mein {items} le sakte hain.",
        light_more="Koi baat nahi! Light mein {items} bhi hai.",
        hello="Namaste! Aaj kya khane ka mann hai?",
        thanks="Khushi hui!",
        clarify="Kuch halka chahiye ya pet bhar ke khana hai?",
        crisp_offer="Kurkuray mein {items} kaisa rahega?",
        sweet_offer="Meethe mein {items} kaisa rahega?",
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
        exclude="आप क्या नहीं खाना चाहते, यह मुझे ठीक से समझ नहीं आया। आप क्या खाना चाहेंगे?",
        substitution="सामग्री में बदलाव के बारे में ऑर्डर से पहले किचन से पक्का कर लें।",
        unlisted="मेन्यू में इनकी सामग्री में {items} नहीं लिखा है।",
        confirmed="किचन ने सामग्री की पूरी सूची की पुष्टि की है, उसमें {items} नहीं है।",
        none_without="{items} के बिना आपकी पसंद से मेल खाता कुछ नहीं मिला। कोई और पसंद बदलें?",
        price="एक डिश पर कितना खर्च करना चाहेंगे? जैसे “₹150 तक”।",
        similar="स्वाद और बनावट में {name} के करीब।",
        which="आप किस व्यंजन की बात कर रहे हैं?",
        interim="फ़िलहाल एक सर्विंग के दाम देखिए — {items}।",
        light_offer="कुछ हल्का लेना हो तो {items} कैसा रहेगा?",
        light_suggest="हल्के में आप {items} ले सकते हैं।",
        light_more="कोई बात नहीं! हल्के में {items} भी है।",
        hello="नमस्ते! आज क्या खाने का मन है?",
        thanks="खुशी हुई!",
        clarify="कुछ हल्का लेंगे या पेट भरकर खाना चाहेंगे?",
        crisp_offer="कुरकुरे विकल्प में {items} कैसा रहेगा?",
        sweet_offer="कुछ मीठा लेना हो तो {items} कैसा रहेगा?",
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
        exclude="तुम्हाला नक्की काय नको आहे ते मला नीट कळलं नाही. त्याऐवजी काय खायला आवडेल?",
        substitution="घटकांमध्ये बदल हवा असेल तर ऑर्डरआधी किचनकडून खात्री करून घ्या.",
        unlisted="मेनूत यांच्या घटकांमध्ये {items} लिहिलेलं नाही.",
        confirmed="किचनने घटकांची पूर्ण यादी निश्चित केली आहे, त्यात {items} नाही.",
        none_without="{items} नसलेलं आणि तुमच्या आवडीत बसणारं काही सापडलं नाही. दुसरी आवड बदलूया का?",
        price="एका पदार्थावर किती खर्च करायचा आहे? जसं “₹150 पर्यंत”.",
        similar="चव आणि पोत {name} च्या जवळचं.",
        which="कोणता पदार्थ म्हणताय?",
        interim="तोपर्यंत एका सर्व्हिंगचे दर पाहा — {items}.",
        light_offer="हलकं हवं असेल तर {items} कसं वाटतं?",
        light_suggest="हलकं म्हणून तुम्ही {items} घेऊ शकता.",
        light_more="हरकत नाही! हलकं म्हणून {items} पण आहे.",
        hello="नमस्कार! आज काय खावंसं वाटतंय?",
        thanks="आनंद झाला!",
        clarify="काही हलकं हवं की पोटभर?",
        recommendation_preference="तिखट, कमी तिखट की कोणताही पदार्थ चालेल?",
        crisp_offer="कुरकुरीत पर्याय म्हणून {items} कसा वाटतो?",
        sweet_offer="गोड काही हवं असेल तर {items} घेऊ शकता.",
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
        exclude="Tumhala nakki kay nako aahe te mala neet kalala nahi. Tyaaivaji kay khayla aavdel?",
        substitution="Ingredients badalaychya astil tar order aadhi kitchen kadun khatri karun ghya.",
        unlisted="Menu madhye yanchya ingredients madhye {items} lihilela nahi.",
        confirmed="Kitchen ne ingredients chi purna yaadi confirm keli aahe, tyat {items} nahi.",
        none_without="{items} naslela ani tumchya aavdicha kahi sapadla nahi. Dusri aavad badluya ka?",
        price="Eka padarthavar kiti kharch karaycha aahe? Jasa “₹150 paryant”.",
        similar="Chav aani texture {name} chya javalcha.",
        which="Konta padarth mhantay?",
        interim="Toparyant eka serving che dar paha — {items}.",
        light_offer="Halka hava asel tar {items} kasa vatata?",
        light_suggest="Halka mhanun tumhi {items} gheu shakta.",
        light_more="Harkat nahi! Halka mhanun {items} pan aahe.",
        hello="Namaskar! Aaj kay khavasa vatatay?",
        thanks="Anand zala!",
        clarify="Kahi halka hava ki potbhar?",
        crisp_offer="Kurkurit paryay mhanun {items} kasa vatto?",
        sweet_offer="God kahi hava asel tar {items} gheu shakta.",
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


def detail(line: CheckedLine, style: ReplyStyle, reason: str | None) -> str | None:
    profile = line.dish.profile
    copy = COPY[style]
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
        if key == "heat" and isinstance(value, int):
            return f"{copy['heat']} {value}/10"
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
