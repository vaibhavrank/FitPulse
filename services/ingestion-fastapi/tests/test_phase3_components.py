"""Unit tests for Phase 3 schemas, Kafka producer, outbox worker, and lifespan."""

import json
import uuid
from datetime import UTC, datetime, timedelta, timezone

import pytest
from confluent_kafka import KafkaException
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.main import create_app
from app.models import OutboxEvent, OutboxStatus
from app.outbox_worker import OutboxWorker
from app.producer import KafkaProducerWrapper, KafkaPublishError
from app.schemas import (
    ActivityCompletedEvent,
    ActivityCompleteRequest,
    ActivityType,
)
from tests.conftest import InMemoryKafkaProducer


def test_schemas_validate_and_normalize_utc() -> None:
    ist = timezone(timedelta(hours=5, minutes=30))
    req = ActivityCompleteRequest(
        user_id=uuid.uuid4(),
        squad_id=uuid.uuid4(),
        activity_type=ActivityType.RUN,
        distance_meters=5240.5,
        duration_seconds=1680,
        xp_earned=524,
        occurred_at=datetime(2026, 12, 15, 5, 30, tzinfo=ist),
    )
    event = ActivityCompletedEvent.from_request(req)

    assert event.schema_version == "1.0.0"
    assert event.occurred_at.utcoffset() == timedelta(0)
    assert event.occurred_at == datetime(2026, 12, 15, 0, 0, tzinfo=UTC)


def test_schemas_reject_invalid_payloads() -> None:
    base = {
        "user_id": str(uuid.uuid4()),
        "squad_id": str(uuid.uuid4()),
        "activity_type": "RUN",
        "distance_meters": 100.0,
        "duration_seconds": 60,
        "xp_earned": 10,
        "occurred_at": "2026-12-15T00:00:00Z",
    }

    with pytest.raises(ValidationError):
        ActivityCompleteRequest.model_validate({**base, "duration_seconds": 0})

    with pytest.raises(ValidationError):
        ActivityCompleteRequest.model_validate({**base, "extra_field": "nope"})

    with pytest.raises(ValidationError):
        ActivityCompleteRequest.model_validate(
            {**base, "occurred_at": "2026-12-15T00:00:00"}
        )


def test_kafka_producer_serializes_key_payload_and_headers() -> None:
    fake = InMemoryKafkaProducer()
    wrapper = KafkaProducerWrapper(producer=fake)
    squad_id = str(uuid.uuid4())
    event_id = str(uuid.uuid4())

    wrapper.publish(
        topic="fitquest.activities",
        key=squad_id,
        payload={"event_id": event_id, "squad_id": squad_id, "xp_earned": 500},
        headers={
            "trace_id": "trace-abc",
            "correlation_id": "corr-xyz",
            "event_id": event_id,
            "timestamp": "2026-12-15T00:00:00+00:00",
        },
    )

    assert len(fake.produced) == 1
    record = fake.produced[0]
    assert record["topic"] == "fitquest.activities"
    assert record["key"] == squad_id.encode("utf-8")
    assert json.loads(record["value"].decode("utf-8")) == {
        "event_id": event_id,
        "squad_id": squad_id,
        "xp_earned": 500,
    }
    headers = dict(record["headers"])
    assert headers == {
        "trace_id": b"trace-abc",
        "correlation_id": b"corr-xyz",
        "event_id": event_id.encode("utf-8"),
        "timestamp": b"2026-12-15T00:00:00+00:00",
    }


def test_kafka_producer_raises_on_broker_failure_or_timeout() -> None:
    failing = InMemoryKafkaProducer(fail_with=KafkaException("broker down"))
    wrapper = KafkaProducerWrapper(producer=failing)

    with pytest.raises(KafkaPublishError, match="broker down"):
        wrapper.publish(
            topic="fitquest.activities",
            key=str(uuid.uuid4()),
            payload={"event_id": str(uuid.uuid4())},
            headers={"trace_id": "t", "correlation_id": "c"},
        )

    timed_out = InMemoryKafkaProducer()
    timed_out.remaining_on_flush = 1
    timed_out.skip_callback = True
    timeout_wrapper = KafkaProducerWrapper(producer=timed_out)

    with pytest.raises(KafkaPublishError, match="timed out"):
        timeout_wrapper.publish(
            topic="fitquest.activities",
            key=str(uuid.uuid4()),
            payload={"event_id": str(uuid.uuid4())},
            headers={"trace_id": "t", "correlation_id": "c"},
        )


def test_outbox_worker_orders_by_created_at_and_recovers_after_failure(
    sqlite_session_factory: sessionmaker[Session],
) -> None:
    squad_id = str(uuid.uuid4())
    first_id = uuid.uuid4()
    second_id = uuid.uuid4()
    t0 = datetime(2026, 12, 15, 0, 0, tzinfo=UTC)

    with sqlite_session_factory() as session:
        session.add(
            OutboxEvent(
                aggregate_type="activity",
                aggregate_id=second_id,
                event_type="activity.completed",
                topic="fitquest.activities",
                partition_key=squad_id,
                payload={"event_id": str(second_id), "seq": 2},
                headers={"trace_id": "t2", "correlation_id": "c2"},
                created_at=t0 + timedelta(seconds=10),
            )
        )
        session.add(
            OutboxEvent(
                aggregate_type="activity",
                aggregate_id=first_id,
                event_type="activity.completed",
                topic="fitquest.activities",
                partition_key=squad_id,
                payload={"event_id": str(first_id), "seq": 1},
                headers={"trace_id": "t1", "correlation_id": "c1"},
                created_at=t0,
            )
        )
        session.commit()

    fake = InMemoryKafkaProducer(fail_with=KafkaException("temporary outage"))
    worker = OutboxWorker(
        producer=KafkaProducerWrapper(producer=fake),
        session_factory=sqlite_session_factory,
    )

    assert worker.process_pending_once() == 0

    with sqlite_session_factory() as session:
        statuses = list(session.scalars(select(OutboxEvent.status)))
        assert statuses == [OutboxStatus.PENDING, OutboxStatus.PENDING]

    # Recover broker and verify FIFO order by created_at
    fake.fail_with = None
    assert worker.process_pending_once() == 2

    published_seqs = [
        json.loads(item["value"].decode("utf-8"))["seq"] for item in fake.produced
    ]
    assert published_seqs == [1, 2]

    with sqlite_session_factory() as session:
        rows = list(session.scalars(select(OutboxEvent)))
        assert all(r.status == OutboxStatus.PUBLISHED for r in rows)
        assert all(r.published_at is not None for r in rows)


def test_app_lifespan_starts_and_stops_worker_and_producer(
    sqlite_session_factory: sessionmaker[Session],
) -> None:
    fake = InMemoryKafkaProducer()
    producer = KafkaProducerWrapper(producer=fake)
    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        outbox_poll_interval_seconds=0.05,
    )
    app = create_app(
        settings=settings,
        producer=producer,
        session_factory=sqlite_session_factory,
    )

    with TestClient(app):
        worker: OutboxWorker = app.state.outbox_worker
        assert worker.is_running is True

    assert worker.is_running is False
    assert len(fake.flush_calls) >= 1
