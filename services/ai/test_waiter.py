"""Compiled graph tests with fake outlet and model adapters only."""

import json
import pytest
from pydantic import ValidationError
from test_text_turn import turn
from text_turn import MenuTools, run_text_turn, local_interpret
from text_turn_models import (
    Candidate,
    Candidates,
    CandidatesGroup,
    Checked,
    CheckedLine,
    Intent,
    Selection,
    TurnMemory,
    Locale,
)
from text_waiter import style_for

MENU = [
    ("dosa", "Masala Dosa", 13500, "मसाला डोसा"),
    ("idli", "Idli Sambar", 9000, "इडली"),
    ("upma", "Vegetable Upma", 11000, "उपमा"),
    ("soup", "Tomato Soup", 9500, "सूप"),
]


def fetch(intent: Intent, _timeout: float) -> Candidates:
    dishes = [
        Candidate(
            id=key,
            name=name,
            pricePaise=price,
            profile={
                "occasion": "Light meal",
                "heat": 3,
                "recommendation": {"aliases": [alias]},
            },
            suggestedQuantity=intent.groups[0].size,
            coversGroup=True,
            approvedPairing=key == "soup" and intent.pairWithDishId == "dosa",
        )
        for key, name, price, alias in MENU
        if key not in intent.excludeDishIds
    ]
    return Candidates(
        menuVersion=1,
        availabilityRevision="a" * 64,
        status="ready" if dishes else "no_match",
        groups=[CandidatesGroup(groupId=intent.groups[0].id, dishes=dishes)],
    )


def verify(
    intent: Intent, batch: Candidates, choices: list[Selection], _timeout: float
) -> Checked:
    assert len(choices) == 1
    choice = choices[0]
    dish = next(d for d in batch.groups[0].dishes if choice.dishId == d.id)
    total = dish.pricePaise * choice.quantity
    assert intent.budgetPaise is None or total <= intent.budgetPaise
    line = CheckedLine(
        **choice.model_dump(),
        dish=dish,
        subtotalPaise=total,
        lightPreferenceBasis="light_meal" if intent.preferLight else None,
    )
    return Checked(
        status="verified", lines=[line], subtotalPaise=total, coversParty=True
    )


TOOLS = MenuTools(fetch, verify)


def provider(task: str, prompt: dict[str, object], timeout: float) -> str:
    if task == "Interpretation":
        assert "menu" in prompt and "memory" in prompt
        return json.dumps(
            {"action": "recommend", "intent": {"groups": [{"id": "party", "size": 1}]}}
        )
    if task == "Composition":
        eligible = prompt["eligible"]
        assert isinstance(eligible, list)
        return json.dumps(
            {
                "picks": [
                    {"dishId": item["id"], "reason": "occasion"}
                    for item in eligible[:2]
                ]
            }
        )
    assert task == "Phrase"
    return '{"template":"suggest"}'


@pytest.mark.parametrize("enabled", [False, True])
def test_replay(enabled: bool) -> None:
    memory = TurnMemory()
    for index, q in enumerate(
        [
            "kya ain kahne main light chahiye kuch",
            "aur kuch hain kya ye khane ka man nahi",
            "somehing else lite",
        ]
    ):
        result = run_text_turn(
            turn(q).model_copy(update={"memory": memory}),
            TOOLS,
            provider if enabled else None,
        )
        print(result.reply)
        assert [c.dishId for c in result.cards] == [
            row[0] for row in MENU[index * 2 : index * 2 + 2]
        ]
        assert result.memory.preferLight
        assert not any(c.dishId in memory.rejectedDishIds for c in result.cards)
        assert q not in result.memory.model_dump_json()
        memory = result.memory
        if index == 0:
            assert ("Aap" in result.reply) == enabled
        if index < 2:
            assert memory.replyStyle == "hi-Latn"
            assert "₹" in result.reply and ".00" not in result.reply
        else:
            assert "all the light options" in result.reply
            assert memory.rejectedDishIds == ["dosa", "idli"]


@pytest.mark.parametrize(
    ("locale", "style", "questions"),
    [
        (
            "en",
            "en",
            [
                "something light",
                "something else",
                "not this one",
                "how much is Masala Dosa",
                "what goes with Masala Dosa",
                "hi",
                "thanks",
            ],
        ),
        (
            "en",
            "hi-Latn",
            [
                "kuch halka",
                "aur kuch",
                "ye nahi",
                "Masala Dosa kitne ka hai",
                "Masala Dosa ke saath kya",
                "namaste",
                "shukriya",
            ],
        ),
        (
            "hi",
            "hi",
            [
                "कुछ हल्का",
                "और कुछ",
                "ये नहीं",
                "मसाला डोसा कितने का है",
                "मसाला डोसा के साथ क्या",
                "नमस्ते",
                "शुक्रिया",
            ],
        ),
        (
            "mr",
            "mr",
            [
                "काही हलकं",
                "आणखी काही",
                "हे नको",
                "मसाला डोसा कितीला",
                "मसाला डोसासोबत काय",
                "नमस्कार",
                "धन्यवाद",
            ],
        ),
        (
            "en",
            "mr-Latn",
            [
                "kahi halka",
                "ajun kahi",
                "he nako",
                "Masala Dosa kiti la",
                "Masala Dosa sobat kay",
                "namaskar",
                "dhanyavad",
            ],
        ),
    ],
)
def test_styles(locale: Locale, style: str, questions: list[str]) -> None:
    for q, action in zip(
        questions,
        ["recommend", "more", "more", "lookup", "pairing", "hello", "thanks"],
        strict=True,
    ):
        request = turn(q, locale)
        assert style_for(request) == style, q
        assert local_interpret(q, request.memory).action == action, q
        result = run_text_turn(request, TOOLS)
        assert result.memory.replyStyle == style
        if action in {"lookup", "pairing"}:
            assert [c.dishId for c in result.cards] == (
                ["dosa"] if action == "lookup" else ["soup"]
            )
        elif action in {"hello", "thanks"}:
            assert not result.cards and result.reply.count("?") <= 1
        else:
            assert len(result.cards) == 2


@pytest.mark.parametrize(
    "bad",
    ["₹999", "Unlisted Biryani", "7", "allergy safe", "https://example.org", "x" * 301],
)
def test_phrase_closed_vocabulary(bad: str) -> None:
    calls = []

    def invalid(task: str, prompt: dict[str, object], timeout: float) -> str:
        calls.append(task)
        if task == "Phrase":
            return json.dumps({"template": bad})
        return provider(task, prompt, timeout)

    result = run_text_turn(turn("recommend a dish"), TOOLS, invalid)
    assert calls == ["Interpretation", "Composition", "Phrase"]
    assert result.reply.startswith("How about") and bad not in result.reply


@pytest.mark.parametrize("fail", ["timeout", "invalid"])
def test_fallback(fail: str) -> None:
    def broken(task: str, prompt: dict[str, object], timeout: float) -> str:
        if fail == "timeout":
            raise TimeoutError
        return "{"

    result = run_text_turn(turn("only veg but light under ₹150 for one"), TOOLS, broken)
    assert len(result.cards) == 2 and result.memory.diet == "veg"
    assert "recheck" in result.stageMs


@pytest.mark.parametrize(
    "question",
    [
        "gluten free",
        "is this safe?",
        "मुझे एलर्जी है",
        "food safety",
        "मला ॲलर्जी आहे",
        "allergy hai",
    ],
)
def test_safety(question: str) -> None:
    def unexpected(*args: object) -> str:
        pytest.fail("provider called")

    result = run_text_turn(turn(question), TOOLS, unexpected)
    assert result.outcome == "staff_handoff" and set(result.stageMs) == {
        "safety_gate",
        "handoff",
    }


def test_comparison_typo_and_history() -> None:
    result = run_text_turn(turn("Masala Dosa vs Tomato Sop"), TOOLS)
    assert [c.dishId for c in result.cards] == ["dosa", "soup"]
    result = run_text_turn(turn("tell me about Masala Dsa"), TOOLS)
    assert len(result.cards) == 1
    follow = run_text_turn(
        turn("how much is this").model_copy(update={"memory": result.memory}), TOOLS
    )
    assert "₹135" in follow.reply
    assert "figures" in run_text_turn(turn("what's popular"), TOOLS).reply
    assert (
        run_text_turn(turn("something spicy"), TOOLS).cards[0].approvedDetail
        == "Heat 3/10"
    )
    with pytest.raises(ValidationError):
        TurnMemory(shownDishIds=["raw question"])
    with pytest.raises(ValidationError):
        TurnMemory(rejectedDishIds=["id"] * 21)


def test_party_clarification_gives_provisional_prices_and_keeps_preferences() -> None:
    first = run_text_turn(turn("only veg under ₹300"), TOOLS)
    assert (
        first.reply.count("?") == 1
        and first.cards
        and first.memory.awaiting == "party_size"
    )
    second = run_text_turn(turn("2").model_copy(update={"memory": first.memory}), TOOLS)
    assert second.memory.partySize == 2 and second.memory.budgetPaise == 30000
    assert second.memory.diet == "veg" and second.memory.awaiting is None
    assert [c.subtotalPaise for c in second.cards] == [27000, 18000]
    assert "tax" not in second.reply


def test_stale_second_option_stops_render() -> None:
    def check(
        intent: Intent, batch: Candidates, choices: list[Selection], timeout: float
    ) -> Checked:
        verified = verify(intent, batch, choices, timeout)
        if choices[0].dishId == "idli":
            verified.status = "availability_changed"
        return verified

    result = run_text_turn(turn("recommend a dish"), MenuTools(fetch, check), provider)
    assert (
        not result.cards and "₹" not in result.reply and "phrase" not in result.stageMs
    )


def test_texture_request_and_challenge() -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = fetch(intent, timeout)
        group = batch.groups[0]
        group.dishes = group.dishes[:2]
        group.dishes[0].profile.update(
            texture="crisp edges",
            recommendation={
                "textures": [
                    {"texture": "crispy"},
                    {"component": "edge", "texture": "crispy"},
                    {"component": "centre", "texture": "soft"},
                ]
            },
        )
        group.dishes[1].profile["texture"] = "soft and airy"
        if intent.facts:
            assert (
                intent.facts[0].value == "crispy" and intent.facts[0].mode == "required"
            )
            group.dishes = group.dishes[:1]
        return batch

    tools = MenuTools(menu, verify)
    for text in [
        "I want something crispy to eat.",
        "Something crispy. Please recommend me something crispy.",
        "Anything crunchy?",
    ]:
        result = run_text_turn(turn(text), tools)
        assert result.memory.texture == "crispy"
        assert "crisp edges" in result.reply and "Idli" not in result.reply
        follow = local_interpret("What else?", result.memory).intent
        assert follow and follow.facts[0].value == "crispy"
    challenge = turn("Is this really crispy? I don't think so. It's crispy.")
    challenge.memory.lastShownDishIds = ["idli", "dosa"]
    reply = run_text_turn(challenge, tools).reply
    assert "edge is crispy" in reply and "centre is soft" in reply
    assert "wouldn’t count on Idli" in reply


def test_texture_constraints() -> None:
    intent = local_interpret(
        "Something crispy and sweet under 100", TurnMemory()
    ).intent
    assert intent and intent.budgetPaise == 10000 and intent.facts[0].value == "crispy"
    assert intent.tastes[0].field == "sweetness" and intent.tastes[0].min == 7
    assert local_interpret("something not crispy", TurnMemory()).action == "clarify"
