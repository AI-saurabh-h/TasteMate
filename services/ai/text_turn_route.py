import os
from hmac import compare_digest
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Response

from feature_flags import is_feature_enabled
from text_turn import (
    configured_adapters,
    menu_tools,
    run_text_turn,
    understanding_adapter,
)
from text_turn_models import TextReply, TurnRequest
from token_meter import AiAllowanceExceeded, TokenMeter

router = APIRouter()


@router.post(
    "/internal/text-turn", response_model=TextReply, operation_id="runTextTurn"
)
def text_turn(
    turn: TurnRequest,
    response: Response,
    workload: Annotated[str, Header(alias="x-recommendation-token")] = "",
    session: Annotated[str, Header(alias="x-guest-session")] = "",
) -> TextReply:
    expected = os.environ.get("RECOMMENDATION_WORKLOAD_TOKEN", "")
    if (
        not is_feature_enabled("text_chat_enabled")
        or not expected
        or not session
        or not compare_digest(expected.encode(), workload.encode())
    ):
        raise HTTPException(status_code=404, detail="Text conversation is unavailable.")
    response.headers["Cache-Control"] = "no-store"
    meter = TokenMeter(turn.qrCode, turn.turnId, session, workload)
    primary, secondary = configured_adapters(meter)
    try:
        return run_text_turn(
            turn,
            menu_tools(turn, workload, session),
            primary,
            secondary,
            understand=understanding_adapter(meter),
        )
    except AiAllowanceExceeded:
        raise HTTPException(
            429, "AI allowance is unavailable for this request."
        ) from None
