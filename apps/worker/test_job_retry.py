import json
from unittest.mock import MagicMock
from uuid import uuid4

import psycopg
import pytest
import worker


def test_scoped_retry_checks_the_current_grant_before_acknowledging(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    sqs = MagicMock()
    job_id, tenant_id = uuid4(), uuid4()
    authorized = MagicMock(side_effect=[psycopg.OperationalError(), None])
    monkeypatch.setattr(worker, "authorize_job", authorized)
    sqs.receive_message.side_effect = [
        {
            "Messages": [
                {
                    "Body": json.dumps(
                        {"job_id": str(job_id), "tenant_id": str(tenant_id)}
                    ),
                    "ReceiptHandle": receipt,
                }
            ]
        }
        for receipt in ("first-delivery", "retried-delivery")
    ]

    with pytest.raises(psycopg.OperationalError):
        worker.poll_once(sqs, "local-queue")
    sqs.delete_message.assert_not_called()
    worker.poll_once(sqs, "local-queue")

    assert authorized.call_count == 2
    authorized.assert_called_with(job_id, tenant_id)
    sqs.delete_message.assert_called_once_with(
        QueueUrl="local-queue", ReceiptHandle="retried-delivery"
    )
    assert "scoped_job_rejected" in caplog.messages
