from __future__ import annotations

import asyncio
import json
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING, Literal
from uuid import UUID

import boto3
import psycopg
import uvicorn
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from botocore.session import Session
from fastapi import FastAPI, HTTPException
from menu_import import process_import
from pydantic import BaseModel, Field, ValidationError
from voice_alerts import deliver_voice_alert

if TYPE_CHECKING:
    from mypy_boto3_sqs import SQSClient

logger = logging.getLogger("uvicorn.error")


class MessageEnvelope(BaseModel):
    tenant_id: str = Field(min_length=1, max_length=128)
    job_id: UUID | None = None
    kind: Literal["menu_import", "pos_sales"] | None = None


class JobAuthorizationUnavailable(Exception):
    pass


def authorize_job(job_id: UUID, tenant_id: UUID) -> tuple[str, str] | None:
    connection = os.environ.get("WORKER_DATABASE_URL")
    if not connection:
        raise JobAuthorizationUnavailable(
            "Scoped delivery requires WORKER_DATABASE_URL"
        )
    with psycopg.connect(connection, connect_timeout=2) as db:
        row = db.execute(
            "SELECT tenant_id::text, outlet_id::text FROM identity.authorize_worker_job(%s, %s)",
            (job_id, tenant_id),
        ).fetchone()
    if row is None:
        return None
    tenant, outlet = row
    if not isinstance(tenant, str) or not isinstance(outlet, str):
        raise JobAuthorizationUnavailable("Invalid scope from the job authority")
    return tenant, outlet


def create_sqs_client() -> SQSClient:
    if os.environ.get("WORKER_QUEUE_URL"):
        return boto3.client(
            "sqs",
            config=Config(
                connect_timeout=2, read_timeout=8, retries={"total_max_attempts": 2}
            ),
        )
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
        QueueUrl=queue_url,
        MaxNumberOfMessages=1,
        WaitTimeSeconds=2,
        VisibilityTimeout=120,
    )
    for message in response.get("Messages", []):
        try:
            envelope = MessageEnvelope.model_validate_json(message["Body"])
        except ValidationError:
            logger.warning("invalid_message_envelope")
            continue

        event = {"event": "message_received"}
        if envelope.job_id is None and os.environ.get("WORKER_DATABASE_URL"):
            sqs.delete_message(
                QueueUrl=queue_url, ReceiptHandle=message["ReceiptHandle"]
            )
            logger.warning("scoped_job_rejected")
            continue
        if envelope.job_id is not None:
            try:
                claimed_tenant = UUID(envelope.tenant_id)
            except ValueError:
                scope = None
            else:
                # Every delivery, including SQS retries, rechecks the current grant.
                scope = authorize_job(envelope.job_id, claimed_tenant)

            if scope is None:
                sqs.delete_message(
                    QueueUrl=queue_url, ReceiptHandle=message["ReceiptHandle"]
                )
                logger.warning("scoped_job_rejected")
                continue
            event["tenant_id"], event["outlet_id"] = scope
            if envelope.kind == "menu_import":
                process_import(
                    os.environ["WORKER_DATABASE_URL"], envelope.job_id, claimed_tenant
                )
            if envelope.kind == "pos_sales":
                with psycopg.connect(
                    os.environ["WORKER_DATABASE_URL"], connect_timeout=2
                ) as db:
                    db.execute(
                        "SELECT sales.apply_import(%s, %s)",
                        (envelope.job_id, claimed_tenant),
                    )

        sqs.delete_message(QueueUrl=queue_url, ReceiptHandle=message["ReceiptHandle"])
        logger.info(json.dumps(event))


async def consume(
    app: FastAPI, sqs: SQSClient, queue_url: str, stop: asyncio.Event
) -> None:
    while not stop.is_set():
        try:
            await asyncio.to_thread(poll_once, sqs, queue_url)
        except (
            BotoCoreError,
            ClientError,
            psycopg.Error,
            JobAuthorizationUnavailable,
            OSError,
        ) as error:
            app.state.ready = False
            logger.warning("worker_poll_failed: %s", type(error).__name__)
            await asyncio.sleep(1)
        else:
            app.state.ready = True


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    sqs = create_sqs_client()
    try:
        queue_url = os.environ.get("WORKER_QUEUE_URL")
        if not queue_url:
            queue = await asyncio.to_thread(
                sqs.create_queue,
                QueueName=os.environ.get("WORKER_QUEUE_NAME", "tastemate-dev-jobs"),
            )
            queue_url = queue["QueueUrl"]
        stop = asyncio.Event()
        app.state.ready = True
        task = asyncio.create_task(consume(app, sqs, queue_url, stop))
        email_task = (
            asyncio.create_task(alert_loop(stop))
            if os.environ.get("VOICE_ALERT_EMAIL_MODE", "off") != "off"
            else None
        )
        logger.info("ready")
        try:
            yield
        finally:
            app.state.ready = False
            stop.set()
            await task
            if email_task:
                await email_task
    finally:
        sqs.close()


async def alert_loop(stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            await asyncio.to_thread(deliver_voice_alert)
        except (psycopg.Error, OSError, ValueError) as error:
            logger.warning("voice_alert_check_failed: %s", type(error).__name__)
        try:
            await asyncio.wait_for(stop.wait(), timeout=15)
        except TimeoutError:
            pass


app = FastAPI(title="TasteMate Worker", lifespan=lifespan)


@app.get("/health")
def health() -> dict[str, Literal["ok"]]:
    if not getattr(app.state, "ready", False):
        raise HTTPException(status_code=503, detail="SQS polling is unavailable")
    return {"status": "ok"}


if __name__ == "__main__":
    uvicorn.run(
        app,
        host="127.0.0.1",
        port=int(os.environ.get("WORKER_PORT", "3003")),
        access_log=False,
    )
