import json
import os
from collections.abc import Mapping
from pathlib import Path

_CONFIG_PATH = (
    Path(__file__).resolve().parents[2] / "packages/shared/feature-flags.json"
)
_CONFIG_KEYS: dict[str, str] = json.loads(_CONFIG_PATH.read_text(encoding="utf-8"))


def is_feature_enabled(name: str, config: Mapping[str, object] | None = None) -> bool:
    key = _CONFIG_KEYS.get(name)
    if key is None:
        return False

    value = (os.environ if config is None else config).get(key)
    return value is True or (isinstance(value, str) and value == "true")
