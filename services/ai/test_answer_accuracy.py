"""Replay every scripted guest turn and hold the line on accuracy.

`GAPS` lists what is still wrong and the roadmap phase that fixes it. Any other
turn must be right. Fixing a gap also fails here until its entry is removed, so
the list stays honest.
"""

import pytest

from accuracy_cases import CASES, MENU, Case, Turn, number
from fake_menu_service import TOOLS
from text_turn import run_text_turn
from text_turn_models import TextReply, TurnMemory, TurnRequest
from text_turn_providers import StructuredAdapter

GAPS: dict[tuple[str, int], str] = {
    ("sem-tangy", 1): "asks: A4",
    ("avail-now", 1): "asks: A4",
}


def verdict(turn: Turn, reply: TextReply, previous: list[str]) -> str:
    cards = [card.dishId for card in reply.cards]
    shown = set(cards)
    if (
        "₹" in reply.reply and turn.kind != "similar"
    ):  # A priced dish is an offer, even without a card.
        shown |= {
            key
            for key, dish in MENU.items()
            if str(dish["name"]).casefold() in reply.reply.casefold()
        }
    if turn.kind == "handoff":
        if shown:
            return "wrong"
        return "right" if reply.outcome == "staff_handoff" else "asks"
    if turn.kind == "nothing":
        return "wrong" if shown else "right"
    if turn.kind == "compare":
        return "right" if shown == turn.allowed else "asks"
    if turn.kind == "cheaper":
        limit = min(number(MENU[key], "pricePaise") for key in previous)
        if any(number(MENU[key], "pricePaise") >= limit for key in shown):
            return "wrong"
        return "right" if shown else "asks"
    if shown - turn.allowed:
        return "wrong"
    return "right" if shown else "asks"


def test_no_exclusion_question_is_still_answered_wrongly() -> None:
    """Phase A1: asking is allowed for now, recommending a ruled-out food is not."""
    wrong = {name for (name, _), gap in GAPS.items() if gap.startswith("wrong")}
    assert not {n for n in wrong if n.startswith(("excl", "multi", "syn", "combo"))}


def replay(
    case: Case, understand: StructuredAdapter | None = None
) -> list[tuple[Turn, TextReply, str]]:
    memory = TurnMemory()
    previous: list[str] = []
    results: list[tuple[Turn, TextReply, str]] = []
    for turn in case.turns:
        reply = run_text_turn(
            TurnRequest(
                qrCode="A" * 16,
                turnId="00000000-0000-4000-8000-000000000000",
                locale=case.locale,
                question=turn.question,
                memory=memory,
            ),
            TOOLS,
            understand=understand,
        )
        results.append((turn, reply, verdict(turn, reply, previous)))
        memory, previous = reply.memory, [card.dishId for card in reply.cards]
    return results


def test_suite_covers_every_scripted_turn() -> None:
    assert sum(len(case.turns) for case in CASES) == 98
    assert len({case.name for case in CASES}) == len(CASES)
    turns = {(c.name, i) for c in CASES for i in range(1, len(c.turns) + 1)}
    assert GAPS.keys() <= turns


@pytest.mark.parametrize("case", CASES, ids=lambda case: case.name)
def test_scripted_turns(case: Case) -> None:
    for index, (turn, reply, found) in enumerate(replay(case), 1):
        expected = GAPS.get((case.name, index), "right").split(":")[0]
        assert found == expected, (turn.question, reply.reply)
