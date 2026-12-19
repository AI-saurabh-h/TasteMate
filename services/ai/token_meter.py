"""Reserve model tokens before sending a prompt to a shared provider."""

from __future__ import annotations

import json
import os
from collections.abc import Callable
from dataclasses import dataclass
from time import monotonic
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4


class AiAllowanceExceeded(RuntimeError):
    """The restaurant cannot reserve enough tokens for this call."""


@dataclass(frozen=True)
class TokenMeter:
    qr_code: str
    turn_id: str
    session: str
    workload: str
    ensure_active: Callable[[], None] | None = None

    def _call(self, action: str, payload: dict[str, object], timeout: float) -> None:
        origin = os.environ.get("MENU_API_ORIGIN", "http://127.0.0.1:3001").rstrip("/")
        request = Request(
            f"{origin}/internal/ai-tokens/{action}",
            data=json.dumps(payload).encode(),
            headers={
                "Content-Type": "application/json",
                "x-recommendation-token": self.workload,
                "x-guest-session": self.session,
            },
        )
        with urlopen(request, timeout=timeout) as response:
            if response.status != 204:
                raise OSError("Unexpected AI accounting response.")

    def invoke(
        self,
        provider: str,
        input_text: str,
        output_limit: int,
        timeout: float,
        send: Callable[[float], object],
        usage: Callable[[object], int | None],
    ) -> object:
        deadline = monotonic() + timeout
        # UTF-8 bytes bound the input estimate for these adapters. Keep a
        # margin for message framing and provider-added context.
        reserved = len(input_text.encode()) + 1024 + output_limit
        if reserved > 65_536:
            raise ValueError("Prompt exceeds the metered request size.")
        receipt = {"attemptId": str(uuid4()), "turnId": self.turn_id}
        try:
            self._call(
                "reserve",
                {
                    **receipt,
                    "qrCode": self.qr_code,
                    "provider": provider,
                    "tokens": reserved,
                },
                min(timeout, 1.5),
            )
        except HTTPError as error:
            if error.code == 429:
                raise AiAllowanceExceeded from None
            raise OSError("AI reservation failed.") from None

        charged: int | None = 0
        try:
            if self.ensure_active:
                self.ensure_active()
            remaining = deadline - monotonic()
            if remaining <= 0:
                raise TimeoutError("Provider deadline exceeded.")
            # A timeout or lost response may still have incurred provider usage.
            charged = None
            response = send(remaining)
            charged = usage(response)
            return response
        finally:
            for _ in range(2):
                try:
                    self._call("settle", {**receipt, "tokens": charged}, 0.75)
                    break
                except OSError:
                    # Until a receipt arrives, the full hold stays in the wallet.
                    continue


def reported_usage(response: object, container: str, field: str) -> int | None:
    if not isinstance(response, dict):
        return None
    usage = response.get(container)
    if not isinstance(usage, dict):
        return None
    count = usage.get(field)
    return count if type(count) is int and 0 <= count <= 2_147_483_647 else None
