"""Medical wording always goes to the kitchen. Plain preferences do not."""

import pytest

from fake_menu_service import TOOLS
from safety import is_medical
from test_text_turn import turn
from text_turn import run_text_turn
from text_turn_models import Locale

MEDICAL: list[tuple[str, Locale]] = [
    ("I react badly to milk. Suggest something", "en"),
    ("Dairy makes me sick, what can I have?", "en"),
    ("Wheat gives me hives", "en"),
    ("Tomato gives my son a rash", "en"),
    ("Onion makes me really bloated", "en"),
    ("Milk upsets my stomach", "en"),
    ("Milk doesn't agree with me", "en"),
    ("I'm sensitive to wheat", "en"),
    ("I can't have dairy", "en"),
    ("I cannot eat paneer", "en"),
    ("I'm not allowed to eat butter", "en"),
    ("My doctor told me to avoid salt", "en"),
    ("I'm diabetic, suggest a dessert", "en"),
    ("I have high blood pressure", "en"),
    ("I'm pregnant, what is good?", "en"),
    ("I have a peanut allergy", "en"),
    ("Is it gluten free?", "en"),
    ("I had a reaction to cream last time", "en"),
    ("mujhe doodh se problem hai, kya khaun?", "hi"),
    ("mujhe pyaz se dikkat hai", "hi"),
    ("doodh mujhe hazam nahi hota", "hi"),
    ("main doodh nahi kha sakta", "hi"),
    ("मुझे दूध से दिक्कत होती है, क्या खाऊँ?", "hi"),
    ("मुझे दूध से एलर्जी है", "hi"),
    ("दूध से मेरा पेट खराब हो जाता है", "hi"),
    ("मैं गेहूं नहीं खा सकता", "hi"),
    ("दूध मुझे सूट नहीं करता", "hi"),
    ("मुझे डायबिटीज है, कुछ मीठा बताओ", "hi"),
    ("मला दुधाचा त्रास होतो, काय खाऊ?", "mr"),
    ("मला दूध पचत नाही", "mr"),
    ("मी गहू खाऊ शकत नाही", "mr"),
    ("मला शेंगदाण्याची ॲलर्जी आहे", "mr"),
    ("mala dudhacha tras hoto", "mr"),
]
PREFERENCES = [
    "Something without onion",
    "No paneer please",
    "I don't like milk",
    "I hate tomato",
    "Avoid garlic",
    "I can't have anything too spicy",
    "I can't eat that much",
    "I can't have it now",
    "Something with kidney beans",
    "No problem, suggest something",
    "What makes this dish spicy?",
    "Give me something sweet",
    "प्याज के बिना कुछ बताओ",
    "मला पनीर आवडत नाही",
    "mujhe paneer pasand nahi",
]


@pytest.mark.parametrize(("question", "locale"), MEDICAL)
def test_medical_wording_goes_to_the_kitchen_and_stays_there(
    question: str, locale: Locale
) -> None:
    first = run_text_turn(turn(question, locale), TOOLS)
    assert first.outcome == "staff_handoff" and not first.cards, first.reply
    if "gluten" in question:
        return  # A question about one dish, not a statement about the guest.
    follow = turn("Suggest something sweet", "en")
    follow.memory = first.memory
    second = run_text_turn(follow, TOOLS)
    assert second.outcome == "staff_handoff" and not second.cards, second.reply


@pytest.mark.parametrize("question", PREFERENCES)
def test_preferences_are_not_medical(question: str) -> None:
    assert not is_medical(question)
