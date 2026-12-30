import pytest
from fastapi.testclient import TestClient
from app import app
from test_text_turn import turn
from test_waiter import fetch, verify
from text_turn import run_text_turn, MenuTools
from text_turn_models import Candidates, Intent, Locale


@pytest.mark.parametrize(
    ("question", "locale", "message"),
    [
        ("मला पनीरमध्ये काहीतरी गोड खायला पाहिजे", "mr", "पनीरमध्ये सध्या गोड पदार्थ नाही"),
        ("paneer madhi kahi god khayla aahe ka", "mr", "पनीरमध्ये सध्या गोड पदार्थ नाही"),
        ("मुझे पनीर में कुछ मीठा चाहिए", "hi", "पनीर में अभी कोई मीठा व्यंजन नहीं"),
        ("I want something sweet in paneer", "en", "no sweet dish with paneer"),
    ],
)
def test_missing_sweet_paneer_gives_honest_alternative(
    question: str, locale: Locale, message: str
) -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = fetch(intent, timeout)
        dishes = batch.groups[0].dishes[:3]
        for dish, name, key, ingredient, sweet, heat in zip(
            dishes,
            ["Paneer Tikka", "Shahi Paneer", "Jalebi"],
            ["paneer-tikka", "shahi-paneer", "jalebi"],
            ["paneer", "paneer", "wheat, sugar"],
            [2, 5, 10],
            [6, 2, 1],
            strict=True,
        ):
            dish.name, dish.id = name, key
            dish.profile.update(
                ingredients=ingredient,
                sweetness=sweet,
                heat=heat,
                recommendation={"demo": {"tags": []}},
            )
        batch.groups[0].dishes = [
            dish
            for dish in dishes
            if all(
                isinstance(score := dish.profile[rule.field], int)
                and rule.min <= score <= rule.max
                for rule in intent.tastes
            )
        ]
        return batch

    reply = run_text_turn(turn(question, locale), MenuTools(menu, verify))
    assert reply.outcome == "clarification" and not reply.cards
    assert message in reply.reply
    assert ("शाही पनीर" if locale != "en" else "Shahi Paneer") in reply.reply
    assert "Jalebi" not in reply.reply and "5" in reply.reply


@pytest.mark.parametrize(
    "question",
    [
        "तर तुम्ही याच्यामध्ये मला सांगा की काय काय असतं पनीर टिक्क्यामध्ये इंग्रेडिएंट?",
        "पनीर टिक्क्याचे घटक सांगा",
        "पनीर टिक्का ingredients काय आहेत?",
    ],
)
def test_marathi_inflected_dish_ingredient_question(question: str) -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = fetch(intent, timeout)
        dishes = batch.groups[0].dishes[:2]
        for dish, name, key, ingredients in zip(
            dishes,
            ["Paneer Tikka", "Palak Paneer"],
            ["paneer-tikka", "palak-paneer"],
            ["paneer, yogurt, peppers, chilli", "spinach, paneer, garlic, cumin"],
            strict=True,
        ):
            dish.name, dish.id = name, key
            dish.profile.update(
                ingredients=ingredients,
                recommendation={"demo": {"tags": []}},
            )
        batch.groups[0].dishes = dishes
        return batch

    reply = run_text_turn(turn(question, "mr"), MenuTools(menu, verify))
    assert [card.dishId for card in reply.cards] == ["paneer-tikka"]
    assert "paneer, yogurt, peppers, chilli" in reply.reply
    follow = turn("किती तुकडे मिळतील?", "mr")
    follow.memory = reply.memory
    result = run_text_turn(follow, MenuTools(menu, verify))
    assert [card.dishId for card in result.cards] == ["paneer-tikka"]


@pytest.mark.parametrize(
    "locale,crispy,sweet,detail,score",
    [
        (
            "hi",
            "मुझे कुछ क्रिस्पी खाना है",
            "अब कुछ मीठा चाहिए",
            "क्या वड़ा पाव थोड़ा मीठा होता है?",
            "दस में से 2",
        ),
        (
            "mr",
            "मला काहीतरी कुरकुरीत खायचं आहे",
            "अजून काहीतरी गोड खायचं आहे",
            "वडापाव थोडा गोड असतो का?",
            "दहापैकी 2",
        ),
    ],
)
def test_change_craving_then_named_dish(
    locale: Locale, crispy: str, sweet: str, detail: str, score: str
) -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = fetch(intent, timeout)
        dishes = batch.groups[0].dishes[:2]
        for dish, name, key in zip(
            dishes,
            ["Vada Pav", "Gulab Jamun"],
            ["vada-pav", "gulab-jamun"],
            strict=True,
        ):
            dish.name = name
            dish.id = key
            dish.profile.update(
                recommendation={"demo": {"tags": []}},
                sweetness=2 if key == "vada-pav" else 9,
            )
        filters = [r.value for r in intent.facts]
        assert not ("crispy" in filters and "sweet" in filters)
        batch.groups[0].dishes = (
            dishes[:1]
            if "crispy" in filters
            else dishes[1:]
            if "sweet" in filters
            else dishes
        )
        return batch

    tools = MenuTools(menu, verify)
    current = turn(crispy, locale)
    for question, expected in (
        (crispy, "vada-pav"),
        (sweet, "gulab-jamun"),
        (detail, "vada-pav"),
    ):
        current.question = question
        reply = run_text_turn(current, tools)
        assert [c.dishId for c in reply.cards] == [expected]
        current.memory = reply.memory
    assert score in reply.reply


def test_voice_requires_token_and_explicit_language(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("RECOMMENDATION_WORKLOAD_TOKEN", "test")
    monkeypatch.setenv("VOICE_ENABLED", "true")
    monkeypatch.setenv("WAITER_TRANSCRIPTION_MODE", "openai")
    monkeypatch.setattr("waiter_audio.transcribe", lambda audio, kind, locale: locale)
    client = TestClient(app)
    url = "/internal/waiter-transcript?kind=webm&locale="
    audio = b"\x1aE\xdf\xa3" + bytes(510)
    headers = {"content-type": "application/octet-stream"}
    assert client.post(url + "hi", content=audio, headers=headers).status_code == 404
    headers["x-recommendation-token"] = "test"
    for language in ("hi", "mr"):
        res = client.post(url + language, content=audio, headers=headers)
        assert res.json() == {"text": language}
        assert res.headers["cache-control"] == "no-store"
    assert client.post(url + "bad", content=audio, headers=headers).status_code == 422


def test_marathi_crispy_refines_spicy_main_and_snack_changes_course() -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = fetch(intent, timeout)
        eligible = []
        for dish, (name, key, heat, course, crispy) in zip(
            batch.groups[0].dishes,
            [
                ("Chana Masala", "chana-masala", 7, "main course", False),
                ("Vada Pav", "vada-pav", 8, "snack course", True),
                ("Samosa", "samosa", 4, "snack course", True),
                ("Jalebi", "jalebi", 1, "dessert", True),
            ],
            strict=True,
        ):
            dish.id, dish.name = key, name
            dish.profile.update(heat=heat, recommendation={"demo": {"tags": []}})
            if any(
                rule.mode == "required" and not rule.min <= heat <= rule.max
                for rule in intent.tastes
                if rule.field == "heat"
            ):
                continue
            if any(
                rule.field == "occasion"
                and rule.value != course
                or rule.field == "texture"
                and not crispy
                for rule in intent.facts
            ):
                continue
            eligible.append(dish)
        batch.groups[0].dishes = eligible
        return batch

    request = turn("मला काहीतरी स्पायसी खायचं आहे, काही आहे का तुमच्याकडे मेन कोर्स मध्ये?", "mr")
    tools = MenuTools(menu, verify)
    mains = run_text_turn(request, tools)
    assert [card.dishId for card in mains.cards] == ["chana-masala"]
    assert mains.memory.heat == "spicy"
    assert mains.memory.course == "main"
    request.memory = mains.memory
    request.question = "काहीतरी क्रिस्पी पाहिजे, क्रिस्पी."
    no_match = run_text_turn(request, tools)
    assert not no_match.cards
    assert "तिखट आणि कुरकुरीत स्नॅक चालेल का" in no_match.reply
    request.memory = no_match.memory
    request.question = "चालेल"
    snack = run_text_turn(request, tools)
    assert [card.dishId for card in snack.cards] == ["vada-pav"]
    assert snack.memory.heat == "spicy"


def test_only_sweet_drops_crispy_and_skips_previous_jalebi() -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = fetch(intent, timeout)
        available = []
        crispy = any(r.field == "texture" and r.value == "crispy" for r in intent.facts)
        for dish, (key, name) in zip(
            batch.groups[0].dishes,
            [
                ("jalebi", "Jalebi"),
                ("rasgulla", "Rasgulla"),
                ("gulab-jamun", "Gulab Jamun"),
            ],
        ):
            dish.id, dish.name = key, name
            dish.profile.update(
                sweetness=9, recommendation={"demo": {"tags": ["sweet"]}}
            )
            if key not in intent.excludeDishIds and (not crispy or key == "jalebi"):
                available.append(dish)
        batch.groups[0].dishes = available
        return batch

    tools = MenuTools(menu, verify)
    request = turn("तर काहीतरी क्रिस्पी गोड आहे का खायला?", "mr")
    first = run_text_turn(request, tools)
    assert [card.dishId for card in first.cards] == ["jalebi"]
    request.memory = first.memory
    request.question = "आणि अजून काही मला जर क्रिस्पी नसेल पाहिजे फक्त गोड पाहिजे असेल तर?"
    second = run_text_turn(request, tools)
    assert {card.dishId for card in second.cards} == {"rasgulla", "gulab-jamun"}
    assert second.memory.texture is None


def paneer_menu(intent: Intent, timeout: float) -> Candidates:
    batch = fetch(intent, timeout)
    group = batch.groups[0]
    template = group.dishes[0]
    group.dishes = []
    for name, price, tags, gravy in (
        ("Naan", 55, [], "no gravy"),
        ("Vada Pav", 65, [], "no gravy"),
        ("Jalebi", 90, ["sweet"], "no gravy"),
        ("Paneer Tikka", 220, ["paneer"], "no gravy"),
        ("Palak Paneer", 250, ["paneer"], "thick"),
        ("Paneer Butter Masala", 270, ["paneer"], "thick"),
        ("Shahi Paneer", 285, ["paneer"], "thick"),
    ):
        key = name.lower().replace(" ", "-")
        if key in intent.excludeDishIds or any(
            rule.mode == "required"
            and (
                (rule.field == "preference" and rule.value not in tags)
                or (rule.field == "gravy" and rule.value != gravy)
                or rule.field == "texture"
            )
            for rule in intent.facts
        ):
            continue
        dish = template.model_copy(deep=True)
        dish.name, dish.id, dish.pricePaise = name, key, price * 100
        dish.profile.update(
            gravy=gravy,
            occasion="snack" if gravy == "no gravy" else "filling",
            texture="firm outside and soft inside",
            recommendation={
                "demo": {
                    "tags": tags,
                    "minutes": 10,
                    "proteinGrams": 8,
                    "richness": 5,
                    "oiliness": 4,
                    "ratingTenths": 40,
                    "special": "Served warm.",
                }
            },
        )
        group.dishes.append(dish)
    batch.status = "ready" if group.dishes else "no_match"
    return batch


@pytest.mark.parametrize(
    "locale,question,more",
    [
        ("hi", "पनीर में क्या खाने के लिए है?", "और कुछ?"),
        ("mr", "पनीरमध्ये काय आहे?", "आणखी काय?"),
        ("hi", "panner mein kya hai?", "aur kya hai?"),
        ("en", "What paneer dishes do you have?", "What else?"),
    ],
)
def test_paneer_category_persists_until_exhausted(
    locale: Locale, question: str, more: str
) -> None:
    tools = MenuTools(paneer_menu, verify)
    current = turn(question, locale)
    for expected in (
        ["paneer-tikka", "palak-paneer"],
        ["paneer-butter-masala", "shahi-paneer"],
        [],
    ):
        reply = run_text_turn(current, tools)
        assert [c.dishId for c in reply.cards] == expected
        assert reply.memory.menuFocus
        current.question, current.memory = more, reply.memory
    assert reply.outcome == "menu_fallback"


def test_paneer_overrides_bad_plan_and_supports_details_and_switches(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("TEXT_PROVIDER_MODE", "gemini")

    def wrong_plan(task: str, prompt: dict[str, object], timeout: float) -> str:
        assert task == "WaiterPlan"
        return '{"preferences":[],"texture":null,"subject":[],"suggestions":["naan","vada-pav"],"detail":null,"caution":false}'

    tools = MenuTools(paneer_menu, verify)
    current = turn("पनीर में क्या खाने के लिए है?", "hi")
    reply = run_text_turn(current, tools, wrong_plan)
    assert [c.name for c in reply.cards] == ["पनीर टिक्का", "पालक पनीर"]
    assert "स्टार्टर" in reply.reply and "ग्रेवी" in reply.reply
    current.memory = reply.memory
    current.question = "ग्रेवी वाली दिखाओ"
    gravy = run_text_turn(current, tools, wrong_plan)
    assert [c.dishId for c in gravy.cards] == ["palak-paneer", "paneer-butter-masala"]
    current.question = "पालक पनीर की कीमत क्या है?"
    price = run_text_turn(current, tools, wrong_plan)
    assert [c.dishId for c in price.cards] == ["palak-paneer"]
    assert "250 रुपये" in price.reply
    current.memory = price.memory
    current.question = "और क्या है?"
    assert [c.dishId for c in run_text_turn(current, tools, wrong_plan).cards] == [
        "paneer-butter-masala",
        "shahi-paneer",
    ]
    current.question = "अब कुछ मीठा चाहिए"
    assert [c.dishId for c in run_text_turn(current, tools, wrong_plan).cards] == [
        "jalebi"
    ]


def test_paneer_does_not_relax_unsatisfied_filters_or_reverse_negation() -> None:
    tools = MenuTools(paneer_menu, verify)
    for question in ("कुछ क्रिस्पी पनीर चाहिए", "पनीर नहीं चाहिए"):
        reply = run_text_turn(turn(question, "hi"), tools)
        assert not reply.cards


def test_course_question_and_subject_clarification(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("TEXT_PROVIDER_MODE", "gemini")

    def wrong_plan(task: str, prompt: dict[str, object], timeout: float) -> str:
        return '{"preferences":[],"texture":null,"subject":[],"suggestions":[],"detail":"ingredients","caution":false}'

    tools = MenuTools(paneer_menu, verify)
    current = turn("पनीर में क्या है खाने के लिए?", "hi")
    current.memory = run_text_turn(current, tools).memory
    for question in [
        "तो यह स्टार्टर में आएगा या फिर मेन कोर्स में?",
        "जो अभी आपने ऊपर दो बताए उनके बारे में।",
    ]:
        current.question = question
        reply = run_text_turn(current, tools, wrong_plan)
        assert reply.reply == "पनीर टिक्का स्टार्टर है और पालक पनीर मेन कोर्स में है।"
        assert [c.dishId for c in reply.cards] == ["paneer-tikka", "palak-paneer"]
        assert reply.memory.lastDetail == "course"
        assert reply.memory.course is None
        current.memory = reply.memory
    current.question = "और कुछ?"
    assert [c.dishId for c in run_text_turn(current, tools).cards] == [
        "paneer-butter-masala",
        "shahi-paneer",
    ]


@pytest.mark.parametrize(
    "locale,question,expected",
    [
        ("mr", "हे स्टार्टर आहे की मेन कोर्स?", "मेन कोर्समध्ये"),
        ("en", "Is that a starter or main course?", "a main course"),
    ],
)
def test_course_from_other_menu(locale: Locale, question: str, expected: str) -> None:
    def menu(intent: Intent, timeout: float) -> Candidates:
        batch = fetch(intent, timeout)
        batch.groups[0].dishes[0].profile["occasion"] = "starter"
        batch.groups[0].dishes[1].profile["occasion"] = "main course"
        return batch

    current = turn(question, locale)
    current.memory.lastShownDishIds = ["idli", "dosa"]
    response = run_text_turn(current, MenuTools(menu, verify))
    assert [c.dishId for c in response.cards] == ["idli", "dosa"]
    assert expected in response.reply


def test_explicit_price_overrides_course_then_both_keeps_price() -> None:
    tools = MenuTools(paneer_menu, verify)
    current = turn("पहले वाले की कीमत क्या है?", "hi")
    current.memory.lastOfferIds = ["paneer-tikka", "palak-paneer"]
    current.memory.lastShownDishIds = current.memory.lastOfferIds
    current.memory.lastDetail = "course"
    result = run_text_turn(current, tools)
    assert "220" in result.reply and "250" not in result.reply
    assert result.memory.lastDetail == "price"
    current.question = "दोनों के बारे में।"
    current.memory = result.memory
    result = run_text_turn(current, tools)
    assert "220" in result.reply and "250" in result.reply
    assert "स्टार्टर" not in result.reply


def test_unknown_course_is_not_guessed() -> None:
    current = turn("Is it a starter or a main course?")
    current.memory.lastShownDishIds = ["idli"]
    reply = run_text_turn(current, MenuTools(fetch, verify))
    assert "doesn’t specify" in reply.reply
