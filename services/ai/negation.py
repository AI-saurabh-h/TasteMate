"""Read what a guest does not want, and take it out of the question.

The rest of the engine then sees only what the guest does want, so a food that
was ruled out can never be mistaken for a request. Anything that cannot be
resolved against the published menu is reported as unclear, never dropped.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Protocol

# Patterns read a joined word form: apostrophes and hyphens are spaces, a comma
# is its own word, and words that are already dealt with are "#".
NT = r"(?:(?:do|does|did|is|are|was|has|have|should|would|could|wo|must)n ?t|can ?t|cannot|(?:do|does|did|is|are) not)"
ADV = r"(?: really| actually| ever| even)*"
FOOD_NOUN = r"(?:dish|dishes|food|foods|option|options|meal|meals|item|items|snack|snacks|starter|starters|main|mains|curry|curries|thing|things)"

# Rules elsewhere handle these, or they say nothing about food.
HANDLED = re.compile(
    r"(?<!\S)(?:"
    rf"why (?:not|{NT})|(?:don ?t|do not) (?:know|mind)|not sure|or not|"
    r"can ?t (?:decide|choose|pick|wait|remember)|"
    r"no (?:problem|worries|thanks|thank you|rush|hurry)|"
    r"(?:don ?t|do not) have (?:much |a lot of |enough |any )?(?:time|money|cash)|"
    r"not (?:this|that|these|those)(?: one| ones)?|"
    r"not (?:too )?(?:spicy|sweet)|not light|no non veg|"
    r"(?:ye|yeh|he) (?:nahi|nahin|nako)|(?:ये|यह|हे) (?:नहीं|नको)|"
    r"(?:आहे का|है या|hai ya|ahe ka) (?:नाही|नहीं|nahi)|"
    r"(?:(?:अजिबात|जास्त|कमी) )?(?:तिखट|गोड) नको|तीखा नहीं"
    r")(?!\S)"
)
PRONOUN = (
    r"(?! (?:this|that|these|those|it|them|anything else|to (?!eat|have|order))(?!\S))"
)
CONTAIN = (
    r"(?:have|has|having|contain|contains|containing|include|includes|including|use|"
    r"made (?:with|of|from)|come with|got)"
)
# The food follows these. The second group names a food for certain, so an
# unknown word there means the guest must be asked.
BEFORE = re.compile(
    r"(?<!\S)(?:"
    rf"(?P<strong>(?:{NT}|not|never){ADV} {CONTAIN}|"
    rf"(?:{NT}|never){ADV} (?:want|need|like|love|enjoy|eat|fancy|care for){PRONOUN}(?: to (?:eat|have|order))?|"
    r"(?:not in the mood|not feeling|no longer in the mood)(?: for)?|"
    r"(?:tired|bored|sick) of|fed up (?:with|of)|"
    rf"(?:hate|dislike|detest|exclude|excluding|except for|except|leave out|leaving out|skip|skips|avoid|avoids|avoiding|omit|omits|lack|lacks|lacking|sans|zero|(?:steer|steers|steering|stay|stays|staying|keep|keeps|keeping) (?:clear of|away from|off)|without|minus|other than|apart from|aside from|besides|instead of|rather than|free of|free from){PRONOUN}|"
    rf"(?:anything|everything|something|all) but{PRONOUN}|"
    r"(?<!के )बिना|(?<!ke )bina)|"
    rf"(?P<weak>{NT}|no|not|nor|never)"
    r")(?!\S)"
)
# The food comes before these: "paneer-free", "पनीर के बिना", "पनीर नको".
WANT_HI = r"(?: (?:चाहिए|चाहिये|होना चाहिए|होनी चाहिए|होने चाहिए|खाना|खाने|पाहिजे|chahiye|chaiye|hona chahiye|honi chahiye|khana|khani|pahije))?"
AFTER = re.compile(
    r"(?<!\S)(?:"
    rf"(?P<strong>freefrom|free(?= {FOOD_NOUN}(?!\S))|"
    r"ke (?:bina|bagair|alawa|siva)|na (?:pad[ai] |dal[ai] |mila )?ho|nahi (?:pad[ai] |dal[ai] |mila )?ho(?!n)|(?:mujhe )?(?:pasand nahi|nahi pasand)|chhod ?kar|"
    r"sodun|shivay|nasl\w*|nasel\w*|(?:aavdat|avadat|aavadat) nahi|"
    r"के (?:बिना|बग़ैर|बगैर|अलावा|सिवा|सिवाय)|(?:को )?छोड़कर|(?:ना|न|नहीं) (?:(?:पड़|डाल|डल|मिल)\S* )?हो|पसंद नहीं|नहीं पसंद|"
    r"शिवाय|सोडून|वगळून|विरहित|नसलेल\S*|नसेल\S*|नसणार\S*|आवडत नाही)|"
    rf"(?P<weak>(?:nahi|nahin){WANT_HI}|mat (?:do|dena|dalna)|nakoy?|नकोय?|नकोत|नका|"
    rf"(?:नहीं|नही)(?! है){WANT_HI}|मत (?:दो|देना|डालना)|नाही(?! का))"
    r")(?!\S)"
)
# Two negations make a request: "don't show me dishes without paneer".
DOUBLE = re.compile(
    rf"(?:{NT}|never)(?P<ask> (?:show|give|suggest|recommend|bring|want)(?: me)?(?: \S+){{0,3}})$"
)
# "Nothing spicy" means "not spicy", which the taste rules already understand.
AVOID_TASTE = re.compile(
    rf"(?<!\S)(?:{NT}|no|not|never|nothing)(?: (?:want|like|eat|have|need|anything|something|too|very|so|really|any|be))* (?P<taste>spicy|hot|sweet)(?! (?:or|and|nor|with|but)(?!\S))(?!\S)"
)
WEAK = re.compile(
    rf"(?<!\S)(?:{NT}|no|not|nor|neither|never|none|नहीं|नही|नकोय?|नकोत|नका|नाही|nahi|nahin|nakoy?)(?!\S)"
)
NEGATED_TASTE = re.compile(
    rf"(?<!\S)(?:{NT}|no|not|never) (?:[^\s#]+ ){{0,2}}?(?:spicy|hot|sweet|crispy|heavy|oily|rich)(?!\S)|"
    r"(?<!\S)(?:तीख|तिखट|मीठ|गोड|teekha|tikhat|meetha|mitha|spicy|sweet)\S* (?:नहीं|नही|नाही|nahi|nahin|nako)(?!\S)"
)

FILLER = set(
    "any anything a an the some of with containing that has have in much more my "
    "dishes dish food foods type kind kinds "
    "both either totally completely".split()
)
JOIN = set("and or nor aur ya ani aani kinva kiwa plus n और या आणि किंवा व & ,".split())
SOFTENER = set(
    "bilkul wala wali wale bhi me mein hi dono donhi ajibat ही दोनों दोनो दोन्ही पूरी पूरा बिलकुल बिल्कुल अजिबात वाला वाली वाले भी में".split()
)
# Words that add no requirement of their own once an exclusion is taken out.
GENERIC = (
    FILLER
    | JOIN
    | set(
        "please suggest show recommend give tell find get bring me i we us you your what "
        "which whats who is are do does can could would will shall there here it them "
        "these those this to eat order have had want like need looking for good nice "
        "something thing things else other option options item items menu on from but so then just "
        "really actually today now right at all anymore any more dont don t s m ve ll d "
        "am im hi hello ok okay well maybe up out be if one ones available take try "
        "cooked prepared show looking order time "
        "tyat tyamadhe usme usmein त्यात त्यामध्ये उसमें "
        "khayla khayala jevayla jevan khane ke liye जेवायला खाण्यासाठी "
        "milega milegi mil milel kay "
        "मिलेगा मिलेगी मिल सकता सकते मिळेल मिळतं "
        "kuch kya hai ho batao bataiye dikhao do dijiye mujhe muje aisa aise jisme jismein "
        "chahiye khana mein me se ka ki ke ko suggest karo mala kahi kahitari sanga "
        "sucva suchva dakhva kay aahe ahe pahije hava jyat jyamadhe asa "
        "कुछ क्या है हैं हो बताओ बताइए बताइये दिखाओ दिखाइए दो दीजिए मुझे मुझको ऐसा ऐसी ऐसे "
        "जिसमें जिसमे चाहिए खाना खाने का की के को से में सुझाओ सुझाइए मैं हम कोई डिश और भी "
        "मला काही काहीतरी सांगा सुचवा दाखवा काय आहे आहेत पाहिजे हवं हवंय ज्यात ज्यामध्ये "
        "असा असं असे पदार्थ मी आम्हाला द्या खायला कोणते कोणता कोणती मेनू मेनूमध्ये मेन्यू".split()
    )
)


# Never read these as a misspelt food: "price" is not rice, "madhe" is not honey.
ORDINARY = GENERIC | set("price prices priced madhe madhye mast rate".split())


# A new requirement may follow a comma or "and", but never "or".
LIMIT = set(
    "under below less within over above spicy mild sweet light filling crispy quick "
    "vegetarian veg vegan jain popular comforting rich main starter budget".split()
)


class Vocabulary(Protocol):
    """What the published menu can tell us about a word."""

    def ingredient(self, phrase: str) -> str | None: ...

    def dish_named(self, phrase: str) -> set[str]: ...

    def token(self, word: str) -> str | None: ...


@dataclass
class Word:
    text: str
    start: int
    end: int
    # Taken out of the question, or already handled by another rule.
    gone: bool = False
    handled: bool = False


@dataclass
class Reading:
    terms: list[str] = field(default_factory=list)
    dishes: set[str] = field(default_factory=set)
    rest: str = ""
    # Nothing but filler is left: the exclusion was the whole request.
    only: bool = False
    unclear: bool = False
    # The rest reads differently although no food was ruled out.
    reworded: bool = False
    # An unclear negation about taste, not about an ingredient.
    taste: bool = False
    mention: str | None = None

    @property
    def found(self) -> bool:
        return bool(self.terms or self.dishes)


def words(text: str) -> list[str]:
    return [w.text for w in split(text)[1] if w.text != ","]


def split(text: str) -> tuple[str, list[Word]]:
    """Normalized text and its words, with positions so text can be cut out."""
    text = unicodedata.normalize("NFKC", text).casefold()
    found: list[Word] = []
    start = None
    for i, ch in enumerate(text + " "):
        # Keep vowel signs with their letters in Devanagari and other scripts.
        if ch.isalnum() or unicodedata.category(ch).startswith("M"):
            start = i if start is None else start
            continue
        if start is not None:
            word = text[start:i]
            if word == "free" and start and text[start - 1] in "-\u2010\u2011":
                word = "freefrom"
            # Marathi can attach "without" to the food itself.
            for suffix in ("शिवाय", "विरहित"):
                if word.endswith(suffix) and word != suffix:
                    cut = i - len(suffix)
                    found.append(Word(text[start:cut], start, cut))
                    word, start = suffix, cut
            found.append(Word(word, start, i))
            start = None
        if ch == ",":
            found.append(Word(",", i, i + 1))
    return text, found


def prepare(text: str) -> tuple[str, list[Word]]:
    source, found = split(text)
    if re.match(r"\s*(?:no|nahi|nahin|नहीं|नाही)\s*[,.!।]", source):
        found[0].handled = True
    for match in HANDLED.finditer(joined(found)):
        for word in spanned(found, match):
            word.handled = True
    return source, found


def joined(found: list[Word]) -> str:
    return " ".join("#" if w.gone or w.handled else w.text for w in found)


def spanned(found: list[Word], match: re.Match[str]) -> list[Word]:
    first = match.string[: match.start()].count(" ")
    return found[first : first + len(match[0].split())]


def is_negated(question: str) -> bool:
    text = joined(prepare(question)[1])
    return any(p.search(text) for p in (BEFORE, AFTER, WEAK, NEGATED_TASTE))


@dataclass
class Item:
    terms: list[str]
    dishes: set[str]
    width: int


def item(
    found: list[Word], start: int, menu: Vocabulary, back: bool = False
) -> Item | None:
    """The longest menu food that starts, or with `back` ends, at a word."""
    for width in range(5, 0, -1):
        first = start - width + 1 if back else start
        part = found[first : first + width] if first >= 0 else []
        if len(part) < width or any(w.gone or w.handled for w in part):
            continue
        phrase = " ".join(w.text for w in part)
        if term := menu.ingredient(phrase):
            return Item([term], set(), width)
        if dishes := menu.dish_named(phrase):
            return Item([], dishes, width)
    return None


def items_after(
    found: list[Word], start: int, menu: Vocabulary
) -> tuple[list[Item], int, bool]:
    """Read "any A, B or C". The flag is False if a listed food is unknown."""
    items: list[Item] = []
    i = end = start
    listed = True
    while i < len(found):
        if found[i].text in FILLER and listed:
            i += 1
        elif not (found[i].gone or found[i].handled) and (food := item(found, i, menu)):
            items.append(food)
            i += food.width
            end, listed = i, False
        elif items and not listed and found[i].text in JOIN:
            i += 1
            listed = True
        else:
            break
    # "A or <unknown>" must not lose the unknown food.
    known = bool(items) and (
        not listed
        or i == len(found)
        or found[i].text in GENERIC
        or found[i].text == "not"
        or (found[i - 1].text != "or" and found[i].text in LIMIT)
        or (found[i - 1].text != "or" and found[i].handled)
    )
    return items, end, known


def items_before(
    found: list[Word], last: int, menu: Vocabulary
) -> tuple[list[Item], int, bool]:
    items: list[Item] = []
    i = last
    while i >= 0 and found[i].text in SOFTENER:
        i -= 1
    start = i + 1
    joined_by = ""
    while i >= 0:
        food = item(found, i, menu, back=True)
        if food:
            items.append(food)
            i -= food.width
            start, joined_by = i + 1, ""
        elif items and not joined_by and found[i].text in JOIN:
            joined_by = found[i].text
            i -= 1
        else:
            break
    known = bool(items) and (not joined_by or i < 0 or found[i].text in GENERIC)
    return items, start, known


def read(question: str, menu: Vocabulary) -> Reading:
    source, found = prepare(question)
    result = Reading()

    def unclear() -> Reading:
        foods = {t for w in found if (t := menu.token(w.text))}
        named = {menu.ingredient(t) for t in foods}
        # Name an ingredient only when there is no doubt which one was meant.
        mention = next(iter(named)) if len(named) == 1 else None
        return Reading(rest=source, unclear=True, mention=mention)

    if match := AVOID_TASTE.search(joined(found)):
        *cue, taste = spanned(found, match)
        for word in cue:
            word.gone = True
        taste.handled = True
        taste.text = "not sweet" if match["taste"] == "sweet" else "not spicy"
        result.reworded = True
    skipped: set[int] = set()
    for pattern in (BEFORE, AFTER):
        position = 0
        while match := pattern.search(joined(found), position):
            position = match.end()
            cue = spanned(found, match)
            first = next(i for i, w in enumerate(found) if w is cue[0])
            after = first + len(cue)
            if pattern is BEFORE:
                items, end, known = items_after(found, after, menu)
                cut = range(first, end)
            else:
                items, start, known = items_before(found, first - 1, menu)
                cut = range(start, after)
            if not known:
                if match["strong"] or items:
                    return unclear()
                skipped.add(first)
                continue
            lead = joined(found[:first]) if pattern is BEFORE else ""
            double = DOUBLE.search(lead)
            if double:
                # Keep the food as something the guest wants.
                result.reworded = True
                for word in cue:
                    word.gone = True
                count = len(double[0].split()) - len(double["ask"].split())
                begin = len(lead[: double.start()].split())
                for word in found[begin : begin + count]:
                    word.gone = True
            else:
                for food in items:
                    result.terms += [t for t in food.terms if t not in result.terms]
                    result.dishes |= food.dishes
                for i in cut:
                    found[i].gone = True
            position = 0
            if skipped:
                # Earlier unresolved cues keep their place; do not revisit them.
                position = len(joined(found[: max(skipped) + 1]))

    left = joined(found)
    if NEGATED_TASTE.search(left):
        return Reading(rest=source, unclear=True, taste=True)
    if WEAK.search(left) and any(
        menu.token(w.text) for w in found if not (w.gone or w.handled)
    ):
        return unclear()
    text = list(source)
    for i, word in enumerate(found):
        if word.gone:
            # Also clear an apostrophe or hyphen between two removed words.
            end = found[i + 1].start if found[i + 1 :] and found[i + 1].gone else 0
            for at in range(word.start, max(word.end, end)):
                text[at] = " "
        elif word.text.startswith("not "):
            text[word.start] = word.text + " "
            for at in range(word.start + 1, word.end):
                text[at] = ""
    result.rest = re.sub(r"\s+([,.?!।])", r"\1", " ".join("".join(text).split()))
    # "something quick that [doesn't contain X]" leaves a dangling joiner.
    result.rest = re.sub(
        r"(?:[\s,]+(?:that|which|with|and|but|or|i|is|are|jisme|जिसमें|ज्यात))+$",
        "",
        result.rest.strip(" ,.?!।"),
    )
    # A handled "not spicy" is still a requirement, so it is not filler.
    result.only = all(
        w.gone or w.text in GENERIC or w.text in SOFTENER or WEAK.fullmatch(w.text)
        for w in found
    )
    return result
