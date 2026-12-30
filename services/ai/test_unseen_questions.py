"""200 machine-written questions. The rules alone may ask, but rarely mislead."""

from evaluate_understanding import score

# Both offer safe dishes that miss the mood or name the dish to move on from.
KNOWN_WRONG = {("mood-comfort", "mr-Latn"), ("similar-samosa", "en")}


def test_rules_alone_do_not_get_worse() -> None:
    results = score()
    assert len(results) == 200
    wrong = {(r["id"], r["language"]) for r, _, found in results if found == "wrong"}
    assert wrong <= KNOWN_WRONG
    assert sum(found == "right" for _, _, found in results) >= 107
