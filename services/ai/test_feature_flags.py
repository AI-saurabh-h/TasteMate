import pytest

from feature_flags import is_feature_enabled


def test_flags_default_to_off(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("VOICE_ENABLED", raising=False)
    monkeypatch.delenv("TEXT_CHAT_ENABLED", raising=False)

    assert not is_feature_enabled("voice_enabled")
    assert not is_feature_enabled("text_chat_enabled")


def test_only_explicit_true_enables_a_flag(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VOICE_ENABLED", "true")
    monkeypatch.setenv("TEXT_CHAT_ENABLED", "1")

    assert is_feature_enabled("voice_enabled")
    assert not is_feature_enabled("text_chat_enabled")
    assert is_feature_enabled("text_chat_enabled", {"TEXT_CHAT_ENABLED": True})
    assert not is_feature_enabled("voice_enabled", {})


def test_unknown_flags_stay_off(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UNKNOWN", "true")

    assert not is_feature_enabled("unknown")
    assert not is_feature_enabled("unknown", {"UNKNOWN": True})
