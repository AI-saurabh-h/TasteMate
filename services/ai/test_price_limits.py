import pytest

from price_limits import read
from text_turn import normalize


@pytest.mark.parametrize(
    ("question", "least", "most"),
    [
        ("something for less than 150", None, 150),
        ("show dishes below 100 rupees", None, 100),
        ("what can i eat under ₹200", None, 200),
        ("a snack within rs. 1,200", None, 1200),
        ("my budget is 100, what can i get", None, 100),
        ("i only have 80 rupees on me", None, 80),
        ("i don't want to spend more than 200", None, 200),
        ("nothing above, max 250", None, 250),
        ("not more than 90 please", None, 90),
        ("show dishes above 200 rupees", 200, None),
        ("at least ₹150", 150, None),
        ("not less than 150", 150, None),
        ("something between 100 and 200", 100, 200),
        ("anything from ₹100 to ₹200", 100, 200),
        ("100-200 rupees", 100, 200),
        ("₹100 से कम में क्या मिलेगा", None, 100),
        ("100 रुपये से ज्यादा नहीं", None, 100),
        ("200 रुपये से ऊपर का कुछ", 200, None),
        ("100 से 200 रुपये के बीच", 100, 200),
        ("मेरा बजट 150 है", None, 150),
        ("१०० रुपयांपर्यंत काय मिळेल", None, 100),
        ("150 पेक्षा कमी", None, 150),
        ("200 पेक्षा जास्त नको", None, 200),
        ("200 पेक्षा जास्त किमतीचं", 200, None),
        ("100 ते 200 रुपये", 100, 200),
        ("100 rupaye se kam mein kuch", None, 100),
        ("150 tak kuch batao", None, 150),
        ("200 se zyada nahi", None, 200),
        ("150 peksha kami", None, 150),
        ("150 chya aat kahi", None, 150),
    ],
)
def test_reads_limits(question: str, least: int | None, most: int | None) -> None:
    prices = read(question)
    assert (prices.least, prices.most) == (
        least and least * 100,
        most and most * 100,
    ), prices
    assert not any(ch.isdigit() for ch in prices.rest), prices


@pytest.mark.parametrize(
    "question",
    [
        "something ready in under 10 minutes",
        "a table for 4 people",
        "we are more than 5 people",
        "less than 300 calories",
        "2 to 3 people",
        "which is cheaper, rajma or khichdi",
        "is that cheaper",
        "more than 2 pieces",
        "tell me about dhokla",
        "कौन सा सस्ता है",
    ],
)
def test_leaves_other_numbers_and_comparisons(question: str) -> None:
    prices = read(question)
    assert not prices.found and not prices.lower and not prices.higher
    assert prices.rest == question


@pytest.mark.parametrize(
    ("question", "rest"),
    [
        ("show me cheaper alternatives to those", "show me"),
        ("something cheaper than that", ""),
        ("any less expensive options", "any"),
        ("इससे सस्ता कुछ है", "कुछ है"),
        ("यापेक्षा स्वस्त काही आहे का", "काही आहे का"),
        ("kuch sasta batao", "kuch batao"),
    ],
)
def test_reads_a_request_for_lower_prices(question: str, rest: str) -> None:
    prices = read(question)
    assert prices.lower and prices.rest == rest


def test_a_limit_can_be_waived() -> None:
    assert read("budget is no issue, something rich").waived


@pytest.mark.parametrize(
    ("question", "most", "least"),
    [
        ("something under fifty rupees", 5000, None),
        ("पन्नास रुपयांच्या आत गोड काय मिळेल?", 5000, None),
        ("दो सौ रुपये से कम में कुछ", 20000, None),
        ("200 rs chya varchi dish", None, 20000),
        ("dish 200 peksha jast nasli pahije", 20000, None),
        ("don't want to go above 200 rs for a dish", 20000, None),
    ],
)
def test_written_amounts_and_negated_limits(
    question: str, most: int | None, least: int | None
) -> None:
    prices = read(normalize(question))
    assert (prices.most, prices.least) == (most, least)
