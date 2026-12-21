import pytest
from fastapi.testclient import TestClient
from app import app
from test_text_turn import turn
from test_waiter import fetch, verify
from text_turn import run_text_turn, MenuTools
from text_turn_models import Candidates, Intent, Locale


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
