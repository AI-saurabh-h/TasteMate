from __future__ import annotations

import json
import logging
from time import monotonic, sleep
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from worker import app, create_sqs_client


def test_worker_receives_and_deletes_message(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    queue_name = f"tastemate-test-{uuid4().hex}"
    tenant_id = "dev-placeholder-tenant"
    monkeypatch.setenv("WORKER_QUEUE_NAME", queue_name)
    caplog.set_level(logging.INFO, logger="uvicorn.error")
    sqs = create_sqs_client()
    try:
        queue_url = sqs.create_queue(QueueName=queue_name)["QueueUrl"]
        try:
            with TestClient(app) as worker:
                response = worker.get("/health")
                assert response.status_code == 200
                assert response.json() == {"status": "ok"}
                assert any(record.getMessage() == "ready" for record in caplog.records)

                sqs.send_message(
                    QueueUrl=queue_url,
                    MessageBody=json.dumps({"tenant_id": tenant_id, "payload": {}}),
                )
                expected = json.dumps(
                    {"event": "message_received", "tenant_id": tenant_id}
                )
                deadline = monotonic() + 10
                while monotonic() < deadline:
                    if any(
                        record.getMessage() == expected for record in caplog.records
                    ):
                        break
                    sleep(0.05)
                else:
                    pytest.fail("Worker did not receive and acknowledge the message")

            attributes = sqs.get_queue_attributes(
                QueueUrl=queue_url,
                AttributeNames=[
                    "ApproximateNumberOfMessages",
                    "ApproximateNumberOfMessagesNotVisible",
                ],
            )["Attributes"]
            assert attributes["ApproximateNumberOfMessages"] == "0"
            assert attributes["ApproximateNumberOfMessagesNotVisible"] == "0"
        finally:
            sqs.delete_queue(QueueUrl=queue_url)
    finally:
        sqs.close()
