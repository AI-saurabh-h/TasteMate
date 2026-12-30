"""Decide when a question belongs with the kitchen instead of the menu.

A plain "without onion" is a preference and is not handled here.
"""

import re
import unicodedata


def _pattern(*parts: str) -> re.Pattern[str]:
    # Guest text is NFKC-normalized, so nukta letters must be written the same way.
    return re.compile(unicodedata.normalize("NFKC", "|".join(parts)), re.IGNORECASE)


# A bodily reaction or medical limit, in any wording, whatever the food.
MEDICAL = _pattern(
    r"\b(?:makes?|made|making|gives?|gave|giving|got|get|gets|getting|causes?)\b[^.?!]{0,30}\b(?:sick|ill|unwell|hives|rash(?:es)?|itch\w*|bloat\w*|cramps?|migraines?|headaches?|vomit\w*|nause\w*|diarr\w*|swell\w*|swollen|heartburn|acidity|breathless)\b",
    r"\breact(?:s|ed|ing)?\b[^.?!]{0,20}\bto\b|\breactions?\b",
    r"\b(?:hives|anaphyl\w*|epi-?pen|throat (?:closes|swells|itches)|break out in)\b",
    r"\bupsets? (?:my|his|her|their|our) (?:stomach|tummy)\b|\bstomach (?:ache|pain|upset)\b",
    r"\b(?:stomach|tummy|pet|tabiyat|tabyet|health)\b[^.?!]{0,25}\b(?:upset|kharab|bigad\w*|bighad\w*|aches?|hurts?)\b",
    r"\b(?:coeliac|celiac|siliac|lactose intoleran\w*|gluten intoleran\w*)\b|सिलि[एय]क|सीलिएक|सेलिएक",
    r"\b(?:doesn['’]?t|does not|don['’]?t|do not) (?:agree|sit well) with\b|\bsensitiv\w* to\b",
    r"\b(?:can['’]?t|cannot|can not|unable to|not allowed to|not supposed to|shouldn['’]?t|must not|mustn['’]?t)\s+(?:eat|have|digest|tolerate|consume)\b(?!\s+(?:(?:anything|something|food|it|that|this|too|very|so|a|really|all)\s+)*(?:spicy|hot|sweet|oily|heavy|much|lot|many|else|crispy|rich|that|this|it|now)\b)",
    r"\bdiabet\w*|\bblood (?:pressure|sugar)\b|\bcholesterol\b|\bpregnan\w*|\bbreastfeed\w*|\b(?:kidney|heart|liver) (?:disease|problem|patient|condition|failure)\b",
    r"\bmy doctor\b|\bdoctor (?:said|told|advised)\b|\bmedical\b|\b(?:ulcers?|gastritis|ibs|gerd|crohn\w*)\b",
    # Roman-script Hindi and Marathi
    r"\bse (?:mujhe |mereko |hame )?(?:problem|dikkat|takleef|taklif|pareshani|reaction)\b",
    r"\b(?:suit|hazam|pach(?:ta|ti)|digest) nahi\w*|\bnahi (?:pach\w*|khaa? sak\w*)",
    r"\bpet (?:kharab|dard|dukh\w*)\b|\b(?:ulti|khujli|bimaa?r|beemaa?r|sujan)\b",
    r"\btras (?:hoto|hote|hoil|hotat)\b|\b(?:sahan|pachat|chalat) (?:hot )?nahi\b|\bkha(?:u|oo) shakat nahi\b|\baajari\b",
    # Hindi
    r"से (?:मुझे |हमें |उसे |इसे )?(?:बहुत )?(?:दिक्कत|परेशानी|तकलीफ|तकलीफ़|प्रॉब्लम|समस्या|रिएक्शन|एलर्ज)",
    r"सूट नहीं|(?:हजम|हज़म) नहीं|नहीं पच|पच(?:ता|ती|ते) नहीं|नहीं खा सक|खा नहीं सक",
    r"पेट (?:खराब|ख़राब|दर्द|दुख|दुखत|बिघड)|उल्टी|उलटी|खुजली|सूजन|बीमार|डॉक्टर|गर्भवती|प्रेग्नेंट|गरोदर|डायबिटीज|डायबेटीस|मधुमेह",
    # Hindi and Marathi: "it makes my health bad", in any word order
    r"(?:पेट|पोट|तबीयत|तबियत|तब्येत|सेहत)[^.?!।]{0,25}(?:खराब|ख़राब|बिगड़|बिघड|दुख)",
    # Marathi
    r"त्रास|सहन होत नाही|चालत नाही|खाऊ शकत नाही|पचत नाही|खाज|पुरळ|सूज|आजारी|रिअॅक्शन|रिॲक्शन",
)
DENIED = re.compile(
    r"\b(?:no|without|don['’]?t have) (?:any )?(?:known )?(?:medical|reactions?|stomach)\b"
)


def is_medical(question: str) -> bool:
    return bool(MEDICAL.search(DENIED.sub(" ", question)))
