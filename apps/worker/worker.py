from __future__ import annotations

import asyncio
import json
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING, Literal

import boto3
import uvicorn
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from botocore.session import Session
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, ValidationError

if TYPE_CHECKING:
    from mypy_boto3_sqs import SQSClient

logger = logging.getLogger("uvicorn.error")


class MessageEnvelope(BaseModel):
    tenant_id: str = Field(min_length=1, max_length=128)


def create_sqs_client() -> SQSClient:
    session = Session()
    config_store = session.get_component("config_store")
    # The emulator uses dummy keys and needs no workstation AWS profile.
    config_store.set_config_variable("profile", None)
    config_store.set_config_variable("config_file", os.devnull)
    config_store.set_config_variable("credentials_file", os.devnull)
    return boto3.Session(botocore_session=session).client(
        "sqs",
        endpoint_url=os.environ.get("SQS_ENDPOINT_URL", "http://127.0.0.1:4566"),
        region_name="us-east-1",
        aws_access_key_id="test",
        aws_secret_access_key="test",
        config=Config(
            connect_timeout=2,
            read_timeout=4,
            retries={"total_max_attempts": 1},
        ),
    )


def poll_once(sqs: SQSClient, queue_url: str) -> None:
    response = sqs.receive_message(
        QueueUrl=queue_url, MaxNumberOfMessages=1, WaitTimeSeconds=2
    )
    for message in response.get("Messages", []):
        try:
            envelope = MessageEnvelope.model_validate_json(message["Body"])
        except ValidationError:
            logger.warning("invalid_message_envelope")
            continue

        sqs.delete_message(QueueUrl=queue_url, ReceiptHandle=message["ReceiptHandle"])
        logger.info(
            json.dumps({"event": "message_received", "tenant_id": envelope.tenant_id})
        )


async def consume(
    app: FastAPI, sqs: SQSClient, queue_url: str, stop: asyncio.Event
) -> None:
    while not stop.is_set():
        try:
            await asyncio.to_thread(poll_once, sqs, queue_url)
        except (BotoCoreError, ClientError) as error:
            app.state.ready = False
            logger.warning("sqs_poll_failed: %s", type(error).__name__)
            await asyncio.sleep(1)
        else:
            app.state.ready = True


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    sqs = create_sqs_client()
    try:
        queue = await asyncio.to_thread(
            sqs.create_queue,
            QueueName=os.environ.get("WORKER_QUEUE_NAME", "tastemate-dev-jobs"),
        )
        stop = asyncio.Event()
        app.state.ready = True
        task = asyncio.create_task(consume(app, sqs, queue["QueueUrl"], stop))
        logger.info("ready")
        try:
            yield
        finally:
            app.state.ready = False
            stop.set()
            await task
    finally:
        sqs.close()


app = FastAPI(title="TasteMate Worker", lifespan=lifespan)


@app.get("/health")
def health() -> dict[str, Literal["ok"]]:
    if not getattr(app.state, "ready", False):
        raise HTTPException(status_code=503, detail="SQS polling is unavailable")
    return {"status": "ok"}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("WORKER_PORT", "3003")))
