import pytest

from sarvam_voice_smoke import validated_reply


def test_reply_uses_approved_fixture_price() -> None:
    assert (
        validated_reply("vegetable-biryani")
        == "Vegetable biryani is on the sample menu for 240 rupees."
    )


def test_unapproved_id_is_rejected_before_synthesis() -> None:
    with pytest.raises(ValueError, match="approved sample menu"):
        validated_reply("unapproved-dish")
