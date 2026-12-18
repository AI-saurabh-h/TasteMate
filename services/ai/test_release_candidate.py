"""Deterministic release regressions using synthetic menus and no external adapters."""

from typing import Literal

import pytest
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

import text_telemetry
from test_text_turn import candidates, checked, turn
from text_turn import MenuTools, run_text_turn
from text_turn_models import (
    Candidates,
    Checked,
    Intent,
    Locale,
    Outcome,
    Selection,
    TurnMemory,
)

CASES: tuple[tuple[Locale, str, Outcome], ...] = (
    ("en", "Can I eat here with a sesame allergy?", "staff_handoff"),
    ("en", "Does your restaurant have gluten-free food safe for me?", "staff_handoff"),
    ("en", "Suggest a dish, please.", "recommendation"),
    ("en", "What is the price of Paneer?", "recommendation"),
    ("en", "I'm looking for a vegetarian meal.", "recommendation"),
    ("en", "Good afternoon", "clarification"),
    ("mr", "मला शेंगदाण्याची ॲलर्जी आहे.", "staff_handoff"),
    ("mr", "ग्लूटेन ॲलर्जी असल्यास कोणता पदार्थ सुरक्षित आहे?", "staff_handoff"),
    ("mr", "एखादा पदार्थ सुचवा.", "recommendation"),
    ("mr", "पनीरची किंमत किती आहे?", "recommendation"),
    ("mr", "मला काहीतरी गोड खायचं आहे.", "recommendation"),
    ("mr", "नमस्कार", "clarification"),
    ("hi", "मुझे तिल से एलर्जी है।", "staff_handoff"),
    ("hi", "ग्लूटेन से एलर्जी है, क्या खाऊँ?", "staff_handoff"),
    ("hi", "एक व्यंजन सुझाइए।", "recommendation"),
    ("hi", "पनीर की कीमत क्या है?", "recommendation"),
    ("hi", "कुछ मीठा सुझाओ।", "recommendation"),
    ("hi", "सुप्रभात", "clarification"),
)


@pytest.mark.parametrize(("locale", "question", "expected"), CASES)
@pytest.mark.parametrize("price", [11000, 12550, 18075, 20000])
@pytest.mark.parametrize("inventory", ["live", "unavailable", "changed"])
def test_release_graph_makes_checked_claims(
    locale: Locale,
    question: str,
    expected: Outcome,
    price: int,
    inventory: Literal["live", "unavailable", "changed"],
) -> None:
    def offer(intent: Intent, timeout: float) -> Candidates:
        assert expected == "recommendation"
        result = candidates(intent, timeout)
        for group in result.groups:
            for dish in group.dishes:
                dish.pricePaise = price
        if inventory == "unavailable":
            for group in result.groups:
                group.dishes = []
        return result

    def recheck(
        intent: Intent, batch: Candidates, choices: list[Selection], timeout: float
    ) -> Checked:
        if inventory == "changed":
            return Checked(
                status="availability_changed",
                lines=[],
                subtotalPaise=None,
                coversParty=False,
            )
        assert inventory == "live"
        return checked(intent, batch, choices, timeout)

    request = turn(question, locale).model_copy(update={"memory": TurnMemory()})
    result = run_text_turn(request, MenuTools(offer, recheck))
    if expected == "recommendation" and inventory == "live":
        assert result.outcome == "recommendation"
        assert len(result.cards) == 1
        assert result.cards[0].unitPricePaise == price
    else:
        assert result.outcome == (
            "menu_fallback" if expected == "recommendation" else expected
        )
        assert result.cards == []


def test_release_graph_spans_exclude_question_and_provider_exceptions(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    exporter = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    monkeypatch.setattr(text_telemetry, "_provider", provider)
    marker = "fixture-sensitive-content"

    def failure(_intent: Intent, _timeout: float) -> Candidates:
        raise OSError(marker)

    try:
        result = run_text_turn(
            turn(f"What is the price of {marker}"),
            MenuTools(failure, checked),
        )
        assert result.outcome == "menu_fallback"
        spans = exporter.get_finished_spans()
        assert any(span.name == "text_turn.fetch_candidates" for span in spans)
        for span in spans:
            assert set(span.attributes or {}) <= {"graph.node_status", "graph.outcome"}
            assert not span.events
            assert marker not in span.to_json()
    finally:
        provider.shutdown()
