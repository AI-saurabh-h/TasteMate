from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING

from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

if TYPE_CHECKING:
    from collections.abc import AsyncIterator

    from fastapi import FastAPI

_provider: TracerProvider | None = None


def text_tracer() -> trace.Tracer:
    if _provider:
        return _provider.get_tracer("tastemate.text", "1")
    return trace.get_tracer("tastemate.text", "1")


@asynccontextmanager
async def text_telemetry_lifespan(_app: FastAPI) -> AsyncIterator[None]:
    global _provider
    endpoint = os.environ.get("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT")
    if endpoint:
        _provider = TracerProvider()
        _provider.add_span_processor(
            BatchSpanProcessor(OTLPSpanExporter(endpoint=endpoint, timeout=2))
        )
    try:
        yield
    finally:
        if _provider:
            _provider.shutdown()
            _provider = None
