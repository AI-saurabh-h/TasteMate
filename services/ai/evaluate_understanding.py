"""Score the machine-written guest questions with the rules, and optionally a model.

    python evaluate_understanding.py          # rules only, offline
    python evaluate_understanding.py --model  # also calls Gemini, which costs money

`--model` needs TEXT_UNDERSTANDING_MODE=gemini and GEMINI_API_KEY. Only the
made-up questions and the test menu's dish names are sent.
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import cast

from accuracy_cases import Kind, Turn
from fake_menu_service import TOOLS
from test_answer_accuracy import verdict
from text_turn import run_text_turn, understanding_adapter
from text_turn_models import TextReply, TurnRequest
from text_turn_providers import StructuredAdapter
from token_meter import TokenMeter

QUESTIONS = Path(__file__).parent / "test_data" / "unseen_questions.json"


class Unmetered(TokenMeter):
    """No restaurant pays for an evaluation."""

    def _call(self, action: str, payload: dict[str, object], timeout: float) -> None:
        return None


def score(
    understand: StructuredAdapter | None = None,
) -> list[tuple[dict[str, str], TextReply, str]]:
    def one(row: dict[str, str]) -> tuple[dict[str, str], TextReply, str]:
        request = TurnRequest.model_validate(
            {
                "qrCode": "A" * 16,
                "turnId": "00000000-0000-4000-8000-000000000000",
                "locale": row["locale"],
                "question": row["question"],
            }
        )
        reply = run_text_turn(request, TOOLS, understand=understand)
        turn = Turn(row["question"], cast(Kind, row["kind"]), frozenset(row["allowed"]))
        return row, reply, verdict(turn, reply, [])

    rows = json.loads(QUESTIONS.read_text(encoding="utf-8"))
    with ThreadPoolExecutor(6) as pool:
        return list(pool.map(one, rows))


def main(write: Callable[[str], object] = sys.stdout.write) -> None:
    adapter = None
    if "--model" in sys.argv:
        adapter = understanding_adapter(Unmetered("A" * 16, "evaluation", "", ""))
        if adapter is None:
            raise SystemExit("Set TEXT_UNDERSTANDING_MODE=gemini and GEMINI_API_KEY.")
    results = score(adapter)
    for row, reply, found in results:
        if found != "right":
            write(f"{found} {row['id']} {row['language']} | {row['question']}\n")
            write(f"    {reply.reply[:160]}\n")
    write(f"{dict(Counter(found for _, _, found in results))}\n")


if __name__ == "__main__":
    main()
