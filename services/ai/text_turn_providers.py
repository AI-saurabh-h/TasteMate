"""Project-owned, bounded adapters for structured model output."""

import json
import os
import logging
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
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    model = os.environ.get("TEXT_GEMINI_MODEL") or "gemini-3.1-flash-lite"
    if not key or not model or not re.fullmatch(r"[A-Za-z0-9._-]+", model):
        return None

    def invoke(_task: str, prompt: dict[str, object], timeout: float) -> str:
        prompt = prompt.copy()
        config: dict[str, object] = {"responseMimeType": "application/json"}
        if _task == "Understanding":
            config["responseJsonSchema"] = prompt.pop("response_schema")
        instructions = prompt.pop("instructions", "Respond using the provided schema.")
        content = json.dumps(prompt, ensure_ascii=False)
        input_text = str(instructions) + content
        if "responseJsonSchema" in config:
            input_text += json.dumps(config["responseJsonSchema"])
        output_limit = 1024
        config["maxOutputTokens"] = output_limit
        request = Request(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            data=json.dumps(
                {
                    "systemInstruction": {"parts": [{"text": instructions}]},
                    "contents": [{"parts": [{"text": content}]}],
                    "generationConfig": config,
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
    key = os.environ.get("OPENAI_API_KEY", "").strip()
    model = os.environ.get("TEXT_OPENAI_MODEL") or "gpt-4.1-mini"
    if not key or not model:
        return None

    def invoke(_task: str, prompt: dict[str, object], timeout: float) -> str:
        prompt = prompt.copy()
        output_format: dict[str, object] = {"type": "json_object"}
        if _task == "WaiterPlan":
            prompt = prompt.copy()
            output_format = {
                "type": "json_schema",
                "name": "waiter_plan",
                "strict": True,
                "schema": prompt.pop("response_schema"),
            }
            schema = output_format["schema"]
            if not isinstance(schema, dict):
                raise ValueError("Invalid waiter schema")
            schema["required"] = list(schema["properties"])
            for prop in schema["properties"].values():
                prop.pop("default", None)
        instructions = prompt.pop("instructions", "Respond using the provided schema.")
        content = "Return a single JSON object. " + json.dumps(
            prompt, ensure_ascii=False
        )
        input_text = (
            str(instructions) + content + json.dumps(output_format, ensure_ascii=False)
        )
        output_limit = 500
        request = Request(
            "https://api.openai.com/v1/responses",
            data=json.dumps(
                {
                    "model": model,
                    "instructions": instructions,
                    "input": content,
                    "text": {"format": output_format},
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
                        logging.getLogger("uvicorn.error").info(
                            "OpenAI completed task=%s", _task
                        )
                        return text
        raise ValueError("Invalid OpenAI output")

    return invoke
