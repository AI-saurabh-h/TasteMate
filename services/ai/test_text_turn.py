import json

import pytest

from text_turn import MenuTools, local_interpret, run_text_turn, spoken_reply
from text_turn_models import (
    Candidate,
    Candidates,
    CandidatesGroup,
    Checked,
    CheckedLine,
    FactRule,
    Intent,
    Locale,
    Selection,
    TasteRule,
    TurnMemory,
    TurnRequest,
)


def turn(question: str, locale: Locale = "en") -> TurnRequest:
    return TurnRequest(
        question=question,
        locale=locale,
        qrCode="exampleMenuQr123",
        turnId="76d383ff-9ee4-4fee-9569-c64b0405dc05",
    )


def candidates(intent: Intent, _timeout: float) -> Candidates:
    return Candidates(
        menuVersion=3,
        availabilityRevision="a" * 64,
        status="ready",
        groups=[
            CandidatesGroup(
                groupId=intent.groups[0].id,
                dishes=[
                    Candidate(
                        id="paneer",
                        name="Paneer",
                        pricePaise=12550,
                        coversGroup=True,
                        suggestedQuantity=intent.groups[0].size,
                        approvedPairing=False,
                        profile={
                            "portion": "One plate",
                            "recommendation": {"aliases": ["पनीर"]},
                        },
                    )
                ],
            )
        ],
    )


def checked(
    intent: Intent, batch: Candidates, choices: list[Selection], _timeout: float
) -> Checked:
    offered = batch.groups[0].dishes[0]
    assert len(choices) == 1 and choices[0].dishId == offered.id
    line = CheckedLine(
        **choices[0].model_dump(),
        dish=offered,
        subtotalPaise=offered.pricePaise * choices[0].quantity,
    )
    assert intent.budgetPaise is None or line.subtotalPaise <= intent.budgetPaise
    return Checked(
        status="verified",
        lines=[line],
        subtotalPaise=line.subtotalPaise,
        coversParty=True,
    )


@pytest.mark.parametrize(
    ("question", "locale"),
    [
        ("Veg under ₹300 for two", "en"),
        ("शाकाहारी ₹३०० दो लोगों के लिए", "hi"),
        ("शाकाहारी ₹३०० दोन जणांसाठी", "mr"),
    ],
)
def test_render_uses_checked_paise(question: str, locale: Locale) -> None:
    result = run_text_turn(turn(question, locale), MenuTools(candidates, checked))
    assert result.outcome == "recommendation"
    assert result.cards[0].quantity == 2
    assert result.cards[0].subtotalPaise == 25100
    assert "₹251" in result.reply and "₹251.00" not in result.reply


def test_marathi_recommendation_distinguishes_spicy_and_unclear_requests() -> None:
    tools = MenuTools(candidates, checked)
    generic = run_text_turn(turn("कोणतीतरी डिश रेकमेंड करा.", "mr"), tools)
    unclear = run_text_turn(turn("कोणतीतरी स्पीडिश रेकमेंड करा.", "mr"), tools)
    spicy = local_interpret("तिखट पदार्थ सुचवा.", TurnMemory())
    assert generic.outcome == "recommendation"
    assert unclear.outcome == "clarification"
    assert "तिखट, कमी तिखट" in unclear.reply and not unclear.cards
    assert spicy.action == "recommend" and spicy.intent is not None
    assert spicy.intent.tastes == [
        TasteRule(field="heat", mode="required", min=7, max=10)
    ]


def test_crispy_spoken_preference_reaches_the_checked_menu_query() -> None:
    texture = FactRule(field="texture", value="crispy", mode="required")

    def crispy_candidates(intent: Intent, timeout: float) -> Candidates:
        assert intent.facts == [texture]
        return candidates(intent, timeout)

    result = run_text_turn(
        turn("मला काहीतरी क्रिस्पी खायचं आहे.", "mr"),
        MenuTools(crispy_candidates, checked),
    )
    assert result.outcome == "recommendation"
    assert "कुरकुरीत पर्याय" in result.reply
    assert local_interpret("मला क्रिस्पी नको.", TurnMemory()).action == "clarify"


@pytest.mark.parametrize(
    "question", ["मला काहीतरी गोड खायचं आहे.", "काहीतरी गोड रिकमेंड करा."]
)
def test_natural_sweet_requests_apply_published_sweetness(question: str) -> None:
    def sweet_candidates(intent: Intent, timeout: float) -> Candidates:
        assert intent.tastes == [
            TasteRule(field="sweetness", mode="required", min=7, max=10)
        ]
        return candidates(intent, timeout)

    result = run_text_turn(turn(question, "mr"), MenuTools(sweet_candidates, checked))
    assert result.outcome == "recommendation"
    assert "गोड काही हवं असेल तर" in result.reply
    assert result.reply.count("₹125.50") == 1
    assert "125 रुपये आणि 50 पैसे" in spoken_reply(result.reply, "mr")
    assert "125.50" not in spoken_reply(result.reply, "mr")


def test_natural_marathi_taste_requests_keep_their_heat_constraints() -> None:
    spicy = local_interpret("मला काहीतरी तिखट खायचं आहे.", TurnMemory())
    mild = local_interpret("कमी तिखट आणि हलकं काही आहे का?", TurnMemory())
    assert spicy.action == "recommend" and spicy.intent is not None
    assert spicy.intent.tastes == [
        TasteRule(field="heat", mode="required", min=7, max=10)
    ]
    assert mild.action == "recommend" and mild.intent is not None
    assert mild.intent.tastes == [
        TasteRule(field="heat", mode="required", min=2, max=3)
    ]
    assert mild.intent.preferLight


def test_explicit_allergy_bypasses_menu_and_provider() -> None:
    def unexpected(*_args: object) -> bool:
        raise AssertionError("Safety handoff must come first")

    def no_candidates(*_args: object) -> Candidates:
        raise AssertionError("Safety handoff must not request candidates")

    result = run_text_turn(
        turn("I have a peanut allergy."),
        MenuTools(no_candidates, checked),
        lambda *_args: str(unexpected()),
    )
    assert result.outcome == "staff_handoff"
    assert not result.cards
    assert "peanut" not in result.model_dump_json()


def test_stale_check_never_renders_a_dish() -> None:
    def stale(
        _intent: Intent, _batch: Candidates, _lines: list[Selection], _timeout: float
    ) -> Checked:
        return Checked(
            status="availability_changed",
            lines=[],
            subtotalPaise=None,
            coversParty=False,
        )

    result = run_text_turn(turn("Price of Paneer"), MenuTools(candidates, stale))
    assert result.outcome == "menu_fallback"
    assert result.cards == []
    assert "₹" not in result.reply


def test_invalid_model_selection_falls_back_to_checked_candidate() -> None:
    def model(task: str, _prompt: dict[str, object], _timeout: float) -> str:
        if task == "Interpretation":
            return json.dumps(
                {
                    "action": "recommend",
                    "intent": {"groups": [{"id": "party", "size": 1}]},
                }
            )
        return json.dumps(
            {"selections": [{"dishId": "made-up", "quantity": 1, "groupId": "party"}]}
        )

    result = run_text_turn(
        turn("Recommend a dish"), MenuTools(candidates, checked), primary=model
    )
    assert [card.dishId for card in result.cards] == ["paneer"]


def test_approved_marathi_alias_can_be_checked() -> None:
    result = run_text_turn(turn("किंमत पनीर", "mr"), MenuTools(candidates, checked))
    assert result.outcome == "recommendation"
    assert [card.name for card in result.cards] == ["Paneer"]


def test_lite_preference_carries_into_party_size_without_inventing_portion_coverage() -> (
    None
):
    observed: list[Intent] = []

    def candidates_without_coverage(intent: Intent, timeout: float) -> Candidates:
        observed.append(intent)
        if intent.requireFullPortions:
            return Candidates(
                menuVersion=3,
                availabilityRevision="a" * 64,
                status="no_match",
                groups=[],
            )
        batch = candidates(intent, timeout)
        batch.groups[0].dishes[0].coversGroup = False
        batch.groups[0].dishes[0].suggestedQuantity = 1
        return batch

    def quote_portions(
        intent: Intent, batch: Candidates, choices: list[Selection], timeout: float
    ) -> Checked:
        result = checked(intent, batch, choices, timeout)
        result.coversParty = False
        result.lines[0].lightPreferenceBasis = "light_meal"
        return result

    tools = MenuTools(candidates_without_coverage, quote_portions)
    first = run_text_turn(turn("what is lite to eat"), tools)
    assert "For something light" in first.reply and "Paneer" in first.reply
    assert first.memory.preferLight is True
    follow_up = turn("i want somthing for 2").model_copy(
        update={"memory": first.memory}
    )
    second = run_text_turn(follow_up, tools)
    assert [intent.requireFullPortions for intent in observed] == [False, True, False]
    assert all(intent.preferLight for intent in observed)
    assert second.cards[0].quantity == 2
    assert second.cards[0].subtotalPaise == 25_100
    assert "confirm serving sizes" in second.reply


def test_explicit_portion_requirement_is_not_relaxed() -> None:
    def no_confirmed_portions(intent: Intent, _timeout: float) -> Candidates:
        assert intent.requireFullPortions
        return Candidates(
            menuVersion=3, availabilityRevision="a" * 64, status="no_match", groups=[]
        )

    result = run_text_turn(
        turn("Something light that feeds 2 people"),
        MenuTools(no_confirmed_portions, checked),
    )
    assert result.outcome == "menu_fallback"
    assert not result.cards


def test_detail_follow_up_uses_verified_profile_and_declines_unknowns() -> None:
    tools = MenuTools(candidates, checked)
    first = run_text_turn(turn("How big is Paneer?"), tools)
    assert "One plate" in first.reply
    follow = turn("How sweet is it?")
    follow.memory = first.memory
    assert "sweetness isn't listed" in run_text_turn(follow, tools).reply
    other = turn("How sweet is tiramisu?")
    other.memory = first.memory
    assert not run_text_turn(other, tools).cards
