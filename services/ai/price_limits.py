"""Read price limits, and take them out of the question.

Later rules then see only what is left. A number that counts people, minutes or
pieces is not a price.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from decimal import Decimal

NUMBER = r"(\d[\d,]*(?:\.\d{1,2})?)"
RUPEES = r"(?:₹|rs\.?|inr|rupees?|bucks|rupaye|rupay[ae]?|रुपये|रुपए|रुपयां|रु\.?|/-)"
MONEY = rf"(?:{RUPEES}\s*)?{NUMBER}\s*(?:{RUPEES})?"
# After a bare number, these show that it was not a price.
OTHER_UNIT = r"(?!\s*(?:minutes?|mins?|people|persons?|guests?|of us|log\b|jan\b|calories|kcal|cal\b|grams?|g\b|ml\b|pieces?|pcs|plates?|servings?|out of|dishes|options|मिनट|मिनिट|लोग|जण|जन|कैलोरी|कॅलरी|पीस|नग|प्लेट|[\d,.]))"
SHOWN = r"(?:those|these|that|this|it|them)(?: (?:ones?|two|both|options?|dishes))?"

BETWEEN = [
    rf"(?:between|from)?\s*{MONEY}\s*(?:and|to|-|–)\s*{MONEY}{OTHER_UNIT}",
    rf"{MONEY}\s*(?:से|se|ते|te)\s*{MONEY}{OTHER_UNIT}(?:\s*(?:के बीच|ke beech|च्या दरम्यान|दरम्यान|chya darmyan))?",
    rf"{MONEY}\s*(?:और|आणि|aur|ani)\s*{MONEY}{OTHER_UNIT}\s*(?:के बीच|ke beech|च्या दरम्यान|दरम्यान|chya darmyan)(?:\s*(?:में|mein))?",
]
MOST = [
    rf"(?:not? more than|not (?:over|above|exceeding)|(?:(?:don|can|won|shouldn) ?.?t|do not|cannot|can not|not)(?: want)?(?: to)? (?:spend|pay|go|be|cost|exceed)(?: (?:any(?:thing)?))? ?(?:more than|over|above|beyond)?|at (?:the )?most|max(?:imum)?(?: of)?|up ?to|within|(?<!not )(?<!no )(?:under|below|beneath|less than)|lower than|cheaper than|no costlier than)\s*{MONEY}{OTHER_UNIT}",
    rf"(?:my |our )?budget(?: is| of| hai| ahe| आहे|:)?(?: only| about| around)?\s*{MONEY}{OTHER_UNIT}(?:\s*(?:hai|ahe|है|आहे))?",
    rf"(?:(?:only |just )?(?:have|got|spend)(?: only| just)?)\s*{MONEY}{OTHER_UNIT}(?:\s*(?:only|to spend|on me|with me|left|in my pocket))?",
    rf"{MONEY}\s*(?:या उससे कम|से (?:ज़?्?यादा|ज्यादा|ऊपर|अधिक) (?:नहीं|नही|न|ना)(?: हो)?|से कम|से नीचे|के (?:अंदर|अन्दर|भीतर|नीचे)|तक)(?:\s*(?:का|की|के|में|वाला|वाली))?",
    rf"{MONEY}\s*(?:पेक्षा (?:जास्त|अधिक)(?: (?:किंमत|किमतीचं|किमतीची))? (?:नकोय?|नाही|नसल\S*(?: पाहिजे)?|नसाव\S*)|(?:पेक्षा|हून) कमी|(?:च्या )?(?:आत|आतमध्ये|आतलं|आतला|खाली)|पर्यंत(?:चं|चा|चे)?)",
    rf"{MONEY}\s*(?:se (?:zyada|jyada|upar) (?:nahi|nahin|na)(?: ho)?|se kam|se neeche|ke (?:andar|under|neeche|niche|bheetar)|tak|(?:peksha|pexa) (?:jast|jasta|jaast)(?: (?:kimat|price))? (?:nakoy?|nahi|nasl\w*(?: pahije)?|nasav\w*)|(?:peksha|pexa) kami|(?:chya )?(?:aat|aatmadhe|khali)|pary?ant)(?!\w)(?:\s*(?:ka|ki|ke|mein|wala|wali))?",
    rf"(?:बजट|बजेट|budget)\s*(?:सिर्फ|फक्त|sirf|fakt|है|आहे)?\s*{MONEY}{OTHER_UNIT}(?:\s*(?:है|आहे|hai|ahe|का है|चं आहे))?",
]
LEAST = [
    rf"(?:not? less than|not (?:under|below)|at least|min(?:imum)?(?: of)?|above|over|more than|higher than|starting (?:at|from)|upwards of|costlier than)\s*{MONEY}{OTHER_UNIT}(?:\s*(?:or more|and up))?",
    rf"{MONEY}\s*(?:या उससे ज़?्?यादा|से (?:ज़?्?यादा|ज्यादा|ऊपर|अधिक|महंगा|महंगी)|(?:पेक्षा|हून) (?:जास्त|अधिक|महाग)|च्या वर(?:चं|चा|चे|ची|च्या)?)(?:\s*(?:का|की|के|वाला|वाली))?",
    rf"{MONEY}\s*(?:se (?:zyada|jyada|upar|mehnga|mehenga)|(?:peksha|pexa) (?:jast|jasta|jaast|mahag)|chya var(?:ch\w*)?)(?!\w)(?:\s*(?:ka|ki|ke|wala|wali))?",
]
WAIVED = r"(?:no (?:budget|price) (?:limit|issue|problem)?|(?:money|price|budget) (?:is )?(?:no|not an?) (?:bar|issue|problem|object)|any (?:price|budget)(?: is)?(?: fine| ok)?|forget (?:the |my )?budget)"
# "Which is cheaper, A or B?" compares. It is not a request for lower prices.
COMPARES = r"^(?:which|what|is|are|who)\b|\b(?:or|vs|versus)\b|(?<!\S)(?:या|की|कि)(?!\S)|कौन|कोणत"
LOWER = rf"(?:(?:something |anything |a )?(?:bit |little )?(?:cheaper|less expensive|less costly|more affordable|lower.priced)(?: (?:than|to|for)(?: {SHOWN})?)?(?: (?:ones?|alternatives?|options?|dishes)(?: (?:than|to|for) {SHOWN})?)?|(?:इससे|उससे|इनसे|उनसे|थोड़ा|और)?\s*सस्त[ाीे]|(?:यापेक्षा|त्यापेक्षा|ह्यापेक्षा|थोडं|अजून)?\s*स्वस्त(?:ातलं|ात)?|(?:(?:isse|usse|inse|unse|thoda|aur) )?sast[aie]|(?:(?:yapeksha|tyapeksha|thoda|ajun) )?swast(?:a|at)?)"
HIGHER = rf"(?:(?:more expensive|costlier|pricier|more premium)(?: than(?: {SHOWN})?)?(?: (?:ones?|options?|dishes))?|(?:इससे|उससे|इनसे|उनसे|थोड़ा)?\s*म[हं]ं?ग[ाीे]|(?:यापेक्षा|त्यापेक्षा|थोडं)?\s*महाग)"


@dataclass
class Prices:
    rest: str
    most: int | None = None
    least: int | None = None
    # A limit relative to the dishes that were just shown.
    lower: bool = False
    higher: bool = False
    waived: bool = False

    @property
    def found(self) -> bool:
        return self.most is not None or self.least is not None or self.waived


def _paise(amount: str) -> int:
    return int(Decimal(amount.replace(",", "")) * 100)


# Only before a rupee word: "sau" and "hundred" also occur in other senses.
NUMBER_WORDS = {
    word: amount
    for amount, spellings in {
        50: "fifty|पचास|पन्नास|pachas|pannas",
        100: "hundred|a hundred|one hundred|सौ|एक सौ|शंभर|sau|ek sau|shambhar|shambar",
        150: "hundred and fifty|one fifty|डेढ़ सौ|दीडशे|dedh sau|didshe",
        200: "two hundred|दो सौ|दोनशे|do sau|donshe",
        250: "two fifty|ढाई सौ|अडीचशे|dhai sau|adichshe",
        300: "three hundred|तीन सौ|तीनशे|teen sau|tinshe",
        500: "five hundred|पांच सौ|पाँच सौ|पाचशे|paanch sau|pachshe",
    }.items()
    for word in unicodedata.normalize("NFKC", spellings).split("|")
}
_WRITTEN = re.compile(
    rf"(?<!\w)({'|'.join(sorted(NUMBER_WORDS, key=len, reverse=True))})(?=\s*{RUPEES})"
)


def _start(pattern: str) -> re.Pattern[str]:
    return re.compile(rf"(?<![\w₹.]){pattern}")


_BETWEEN = [_start(p) for p in BETWEEN]
_MOST = [_start(p) for p in MOST]
_LEAST = [_start(p) for p in LEAST]
_WAIVED = _start(WAIVED + r"(?!\w)")
_LOWER = _start(LOWER + r"(?!\w)")
_HIGHER = _start(HIGHER + r"(?!\w)")


def read(question: str) -> Prices:
    """`question` is normalized text."""
    found = Prices(_WRITTEN.sub(lambda m: str(NUMBER_WORDS[m[1]]), question))

    def cut(match: re.Match[str]) -> None:
        text = found.rest[: match.start()] + " " + found.rest[match.end() :]
        text = " ".join(text.split())
        # "Show dishes that are [under ₹100]" leaves a loose end.
        found.rest = re.sub(
            r"(?:[\s,]+(?:for|in|at|that|which|with|and|but|is|are|costs?|priced|मेरा|माझं|मेरे पास))+$",
            "",
            text.strip(" ,.-"),
        )

    if match := _WAIVED.search(found.rest):
        found.waived = True
        cut(match)
    for pattern in _BETWEEN:
        if match := pattern.search(found.rest):
            low, high = sorted((_paise(match[1]), _paise(match[2])))
            # Small bare numbers are more likely people or pieces.
            if low >= 1000 or re.search(RUPEES, match[0]):
                found.least, found.most = low, high
                cut(match)
                return found
    for patterns, field in ((_MOST, "most"), (_LEAST, "least")):
        for pattern in patterns:
            if match := pattern.search(found.rest):
                amount = _paise(match[1])
                if amount < 1000 and not re.search(RUPEES, match[0]):
                    continue
                setattr(found, field, amount)
                cut(match)
                break
    if not found.found and not re.search(COMPARES, found.rest):
        if match := _LOWER.search(found.rest):
            found.lower = True
            cut(match)
        elif match := _HIGHER.search(found.rest):
            found.higher = True
            cut(match)
    return found


def rupees(paise: int) -> str:
    whole, fraction = divmod(paise, 100)
    digits = str(whole)
    if len(digits) > 3:
        digits, last = digits[:-3], digits[-3:]
        pairs = [
            digits[max(0, index - 2) : index] for index in range(len(digits), 0, -2)
        ]
        digits = ",".join([*reversed(pairs), last])
    return f"₹{digits}.{fraction:02d}" if fraction else f"₹{digits}"
