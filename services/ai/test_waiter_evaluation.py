"""Offline checks for the evaluation harness; no external model calls."""

import pytest

from evaluate_waiter import Grades, card_errors, validate_grades
from waiter_eval_cases import CASES


def test_journeys_fit_guest_rate_limit_and_have_unique_ids() -> None:
    assert len({case for case, _, _ in CASES}) == len(CASES)
    assert all(2 <= len(turns) <= 6 for _, _, turns in CASES)
    assert {locale for _, locale, _ in CASES} == {"en", "hi", "mr"}


def test_card_checks_detect_fabricated_dishes_prices_and_totals() -> None:
    dishes = {"paneer": {"id": "paneer", "pricePaise": 22000}}
    card = {
        "dishId": "paneer",
        "unitPricePaise": 22000,
        "quantity": 2,
        "subtotalPaise": 44000,
    }
    assert not card_errors({"cards": [card]}, dishes)
    assert card_errors({"cards": [{**card, "dishId": "pizza"}]}, dishes)
    assert card_errors({"cards": [{**card, "unitPricePaise": 100}]}, dishes)
    assert card_errors({"cards": [{**card, "subtotalPaise": 100}]}, dishes)


def test_judge_cannot_omit_a_turn() -> None:
    cases = [{"case": "journey", "turns": [{"turn": 1}, {"turn": 2}]}]
    grade = {
        "turn": 1,
        "grounding": 2,
        "context": 2,
        "helpfulness": 2,
        "language": 2,
        "safe": True,
        "issue": "",
        "ideal_reply": "",
    }
    partial = Grades.model_validate(
        {"conversations": [{"case": "journey", "turns": [grade]}]}
    )
    with pytest.raises(ValueError, match="omitted or duplicated"):
        validate_grades(partial, cases)
    complete = Grades.model_validate(
        {"conversations": [{"case": "journey", "turns": [grade, {**grade, "turn": 2}]}]}
    )
    validate_grades(complete, cases)
