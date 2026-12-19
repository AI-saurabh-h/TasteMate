"""Deliver the outlet's monthly voice allowance email once."""

import logging
import os
from contextlib import closing
from datetime import date
from typing import Protocol, cast
from uuid import UUID

import boto3
import psycopg
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

logger = logging.getLogger("uvicorn.error")


class EmailClient(Protocol):
    def send_email(self, **kwargs: object) -> object: ...
    def close(self) -> None: ...


def send_notice(sender: str, recipient: str, percent: int) -> None:
    config = Config(
        connect_timeout=3, read_timeout=5, retries={"total_max_attempts": 1}
    )
    with closing(cast(EmailClient, boto3.client("ses", config=config))) as client:
        client.send_email(
            Source=sender,
            Destination={"ToAddresses": [recipient]},
            Message={
                "Subject": {"Data": "TasteMate voice allowance"},
                "Body": {
                    "Text": {
                        "Data": (
                            f"Your restaurant has used {percent}% of this month's voice allowance. "
                            "Open Restaurant admin and review the Pilot dashboard for usage and voice settings."
                        )
                    }
                },
            },
        )


def deliver_voice_alert() -> None:
    mode = os.environ.get("VOICE_ALERT_EMAIL_MODE", "off")
    if mode not in ("mock", "ses"):
        return
    connection = os.environ.get("WORKER_DATABASE_URL")
    outlet = os.environ.get("VOICE_ALERT_EMAIL_OUTLET_ID")
    sender = os.environ.get("VOICE_ALERT_EMAIL_FROM", "")
    recipient = os.environ.get("VOICE_ALERT_EMAIL_TO", "")
    if not connection or not outlet or (mode == "ses" and not (sender and recipient)):
        return
    outlet_id = UUID(outlet)
    with psycopg.connect(connection, connect_timeout=2) as db:
        row = db.execute(
            "SELECT allowance_month, percent FROM reporting.claim_voice_alert(%s)",
            (outlet_id,),
        ).fetchone()
    if row is None:
        return
    month, percent = row
    if not isinstance(month, date) or not isinstance(percent, int):
        raise ValueError("Invalid voice alert")

    status = "simulated"
    if mode == "ses":
        try:
            send_notice(sender, recipient, percent)
            status = "sent"
        except (BotoCoreError, ClientError, OSError):
            # A timeout may mean SES accepted it. Leave one attempt per month.
            status = "unconfirmed"
            logger.warning("voice_alert_delivery_unconfirmed")
    with psycopg.connect(connection, connect_timeout=2) as db:
        db.execute(
            "SELECT reporting.finish_voice_alert(%s, %s, %s)",
            (outlet_id, month, status),
        )
