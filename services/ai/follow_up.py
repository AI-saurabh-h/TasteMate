"""Resolve guest references to checked options, without storing transcripts."""

import re
from typing import get_args

import local_menu
from text_turn_models import DetailTopic, Dish, MenuCard, TurnMemory

REFERENCE = re.compile(
    r"\b(this|that|it|these|those|they|both|first|second|which one|yeh?|dono|pehla|dusra)\b"
    r"|(?:^|\s)(?:ये|यह|वो|वह|इनमें|इनका|उनका|इसका|उसका|इनकी|उनकी|इन्हें|उनके|इसमें|हे|हा|ही|ते|त्या|यात|त्यात)(?:\s|$)"
    r"|दोनों|दोन्ही|पहिल|दुसर|पहल|दूसर|वरचे|मागचे|अभी.*बता|ऊपर.*बता"
)
PAIR = re.compile(
    r"\b(both|those two|these two|the two|dono)\b|दोनों|दोन्ही|दो .*बत|दोन .*सांग"
)
MORE = re.compile(
    r"\b(recommend|suggest|show me|want|another|more options|instead)\b|चाहिए|और कुछ|सुचवा|पाहिजे|हवं"
)


def resolve(
    question: str,
    memory: TurnMemory,
    named: set[str],
    fields: list[str],
    course: bool,
    contrast: bool,
    model_detail: str | None,
) -> list[str]:
    """Return ordered IDs only for a detail request, never a fresh search."""
    if MORE.search(question):
        return []
    previous = memory.lastShownDishIds
    offered = memory.lastOfferIds or previous
    pair = PAIR.search(question)
    reference = REFERENCE.search(question)
    if named:
        if not course or len(named) > 2:
            return []
        ids = sorted(
            named, key=lambda i: previous.index(i) if i in previous else len(previous)
        )
    elif not previous or not (reference or contrast):
        return []
    elif pair:
        ids = offered
    elif re.search(r"\b(first|pehla)\b|पहल|पहिल", question):
        ids = offered[:1]
    elif re.search(r"\b(second|dusra)\b|दूसर|दुसर", question):
        ids = offered[1:2]
    else:
        ids = previous
    if not ids or len(ids) > 2:
        return []
    explicit = next(
        (
            k
            for k, pattern in local_menu.DETAILS.items()
            if re.search(pattern, question)
        ),
        None,
    )
    topic = "course" if course else (fields[0] if fields else explicit)
    if not topic and (
        pair or re.search(r"पहिल|पहल|दूसर|दुसर|\b(first|second)\b", question)
    ):
        topic = memory.lastDetail
    if not topic and model_detail == "course":
        topic = model_detail
    if topic is None or topic not in get_args(DetailTopic):
        return []
    if topic != "course" and not pair and len(ids) > 1:
        return []  # Keep comparative questions on the comparison path.
    fields[:] = [topic]
    return ids


def courses(cards: list[MenuCard], dishes: dict[str, Dish], style: str) -> str:
    lang = 1 if style.startswith("hi") else 2 if style.startswith("mr") else 0
    answers = []
    for card in cards:
        dish = dishes[card.dishId]
        card.name = (
            local_menu.HI_NAME if lang == 1 else local_menu.NAME if lang == 2 else {}
        ).get(dish.name, dish.name)
        raw = str(dish.profile.get("occasion", "")).strip().casefold()
        facts = dish.profile.get("recommendation")
        demo = isinstance(facts, dict) and facts.get("demo")
        # Use the same demo occasion groups as Nest's matchesFact.
        if raw in {"starter", "appetizer", "snack course"} or (
            demo and raw in {"snack", "light snack"}
        ):
            labels = ("a starter", "स्टार्टर", "स्टार्टर")
        elif raw in {"main", "main course", "main dish"} or (
            demo and raw in {"filling", "light meal"}
        ):
            labels = ("a main course", "मेन कोर्स में", "मेन कोर्समध्ये")
        elif raw == "dessert":
            labels = ("a dessert", "डेज़र्ट", "डेझर्ट")
        elif raw in {"snack", "light snack"}:
            labels = ("a snack", "स्नैक", "स्नॅक")
        else:
            card.approvedDetail = (
                "Course not listed",
                "कोर्स की जानकारी नहीं है",
                "कोर्सची माहिती नाही",
            )[lang]
            answers.append(
                (
                    f"The menu doesn’t specify a course for {card.name}",
                    f"{card.name} का कोर्स मेन्यू में नहीं लिखा है",
                    f"{card.name} चा कोर्स मेनूमध्ये दिलेला नाही",
                )[lang]
            )
            continue
        card.approvedDetail = labels[lang]
        answers.append(
            (
                f"{card.name} is {labels[0]}",
                f"{card.name} {labels[1]} है",
                f"{card.name} {labels[2]} आहे",
            )[lang]
        )
    return (" and ", " और ", " आणि ")[lang].join(answers) + ("।" if lang == 1 else ".")
