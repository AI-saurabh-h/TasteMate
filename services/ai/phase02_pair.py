"""Compare identical fixture stages with and without LangGraph orchestration."""

from collections.abc import Callable
from dataclasses import dataclass
from time import perf_counter_ns
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context


class TurnState(TypedDict):
    transcript: str
    reply: str
    audio: bytes


@dataclass(frozen=True)
class TurnResult:
    reply: str
    audio: bytes
    stage_ms: dict[str, float]
    total_ms: float


@dataclass(frozen=True)
class FixtureStages:
    capture: Callable[[], str]
    resolve: Callable[[str], str]
    speak: Callable[[str], bytes]


def run_turn(stages: FixtureStages, *, graph: bool = False) -> TurnResult:
    stage_ms: dict[str, float] = {}

    def capture(state: TurnState) -> dict[str, str]:
        started = perf_counter_ns()
        transcript = stages.capture()
        stage_ms["capture"] = (perf_counter_ns() - started) / 1_000_000
        return {"transcript": transcript}

    def resolve(state: TurnState) -> dict[str, str]:
        started = perf_counter_ns()
        reply = stages.resolve(state["transcript"])
        stage_ms["resolve_and_validate"] = (perf_counter_ns() - started) / 1_000_000
        return {"reply": reply}

    def speak(state: TurnState) -> dict[str, bytes]:
        started = perf_counter_ns()
        audio = stages.speak(state["reply"])
        stage_ms["release"] = (perf_counter_ns() - started) / 1_000_000
        return {"audio": audio}

    state: TurnState = {"transcript": "", "reply": "", "audio": b""}
    if graph:
        builder = StateGraph(TurnState, input_schema=TurnState, output_schema=TurnState)
        builder.add_node("capture", capture)
        builder.add_node("resolve", resolve)
        builder.add_node("release", speak)
        builder.add_edge(START, "capture")
        builder.add_edge("capture", "resolve")
        builder.add_edge("resolve", "release")
        builder.add_edge("release", END)
        compiled = builder.compile()

        with tracing_context(enabled=False):
            started = perf_counter_ns()
            result = compiled.invoke(state)
        reply: str = result["reply"]
        audio: bytes = result["audio"]
    else:
        started = perf_counter_ns()
        state["transcript"] = capture(state)["transcript"]
        state["reply"] = resolve(state)["reply"]
        state["audio"] = speak(state)["audio"]
        reply = state["reply"]
        audio = state["audio"]

    elapsed = (perf_counter_ns() - started) / 1_000_000
    return TurnResult(reply, audio, stage_ms, elapsed)
