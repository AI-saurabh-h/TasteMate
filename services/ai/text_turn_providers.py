"""Project-owned, bounded adapters for structured model output."""

import json
import os
import re
from collections.abc import Callable
from typing import TypeVar
from urllib.request import Request, urlopen

from pydantic import BaseModel
from token_meter import TokenMeter, reported_usage

Model = TypeVar("Model", bound=BaseModel)
StructuredAdapter = Callable[[str, dict[str, object], float], str]


def read_json(request: Request, timeout: float) -> object:
    with urlopen(request, timeout=timeout) as response:
        return json.loads(response.read(3_000_000))


def decode(
    adapter: StructuredAdapter,
    model: type[Model],
    prompt: dict[str, object],
    timeout: float,
) -> Model:
    envelope = {"response_schema": model.model_json_schema(), **prompt}
    return model.model_validate_json(adapter(model.__name__, envelope, timeout))


def gemini_adapter(meter: TokenMeter) -> StructuredAdapter | None:
    key = os.environ.get("GEMINI_API_KEY")
    model = os.environ.get("TEXT_GEMINI_MODEL")
    if not key or not model or not re.fullmatch(r"[A-Za-z0-9._-]+", model):
        return None

    def invoke(_task: str, prompt: dict[str, object], timeout: float) -> str:
        input_text = json.dumps(prompt, ensure_ascii=False)
        output_limit = 1024
        request = Request(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            data=json.dumps(
                {
                    "contents": [{"parts": [{"text": input_text}]}],
                    "generationConfig": {
                        "responseMimeType": "application/json",
                        "maxOutputTokens": output_limit,
                    },
                }
            ).encode(),
            headers={"Content-Type": "application/json", "x-goog-api-key": key},
        )
        response = meter.invoke(
            "gemini",
            input_text,
            output_limit,
            timeout,
            lambda remaining: read_json(request, remaining),
            lambda data: reported_usage(data, "usageMetadata", "totalTokenCount"),
        )
        return _gemini_text(response)

    return invoke


def _gemini_text(response: object) -> str:
    # Provider responses are untrusted and never go into graph state or logs.
    if not isinstance(response, dict):
        raise ValueError("Invalid Gemini response")
    text: object = response["candidates"][0]["content"]["parts"][0]["text"]
    if not isinstance(text, str):
        raise ValueError("Invalid Gemini output")
    return text


def openai_adapter(meter: TokenMeter) -> StructuredAdapter | None:
    key = os.environ.get("OPENAI_API_KEY")
    model = os.environ.get("TEXT_OPENAI_MODEL")
    if not key or not model:
        return None

    def invoke(_task: str, prompt: dict[str, object], timeout: float) -> str:
        input_text = "Return a single JSON object. " + json.dumps(
            prompt, ensure_ascii=False
        )
        output_limit = 500
        request = Request(
            "https://api.openai.com/v1/responses",
            data=json.dumps(
                {
                    "model": model,
                    "input": input_text,
                    "text": {"format": {"type": "json_object"}},
                    "max_output_tokens": output_limit,
                    "store": False,
                }
            ).encode(),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {key}",
            },
        )
        response = meter.invoke(
            "openai",
            input_text,
            output_limit,
            timeout,
            lambda remaining: read_json(request, remaining),
            lambda data: reported_usage(data, "usage", "total_tokens"),
        )
        if isinstance(response, dict):
            for item in response.get("output", []):
                for part in item.get("content", []):
                    text = part.get("text")
                    if part.get("type") == "output_text" and isinstance(text, str):
                        return text
        raise ValueError("Invalid OpenAI output")

    return invoke
