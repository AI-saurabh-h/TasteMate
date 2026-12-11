"""Transcribe one short audio file with Sarvam's synchronous speech API."""

import argparse
import os
from pathlib import Path

from sarvamai import SarvamAI
from sarvamai.core.api_error import ApiError


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio", type=Path, help="Audio file under 30 seconds")
    args = parser.parse_args()

    key = os.environ.get("SARVAM_API_KEY")
    if not key:
        raise SystemExit("Set SARVAM_API_KEY before running this script.")

    client = SarvamAI(api_subscription_key=key, timeout=20)
    try:
        with args.audio.open("rb") as audio:
            result = client.speech_to_text.transcribe(
                file=audio,
                model="saaras:v4",
                mode="transcribe",
                request_options={"max_retries": 0},
            )
    except ApiError as error:
        raise SystemExit(
            f"Sarvam transcription failed (HTTP {error.status_code})."
        ) from None
    except OSError:
        raise SystemExit("Unable to read the input audio file.") from None

    print(result.transcript)


if __name__ == "__main__":
    main()
