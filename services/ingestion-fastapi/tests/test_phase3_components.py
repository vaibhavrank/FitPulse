"""Unit tests for Phase 3 schemas, Kafka producer, outbox worker, and lifespan."""

import json
import time
import uuid
from datetime import UTC, datetime, timedelta, timezone

import pytest
from confluent_kafka import KafkaError, KafkaException
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.main import create_app
from app.models import OutboxEvent, OutboxStatus
from app.outbox_worker import OutboxWorker
from app.producer import KafkaProducerWrapper, KafkaPublishError, OutboundEvent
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

    outcomes = wrapper.publish_batch(
        [
            OutboundEvent(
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
        ]
    )

    assert outcomes == [None]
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


def _event(seq: int, key: str = "squad-1") -> OutboundEvent:
    return OutboundEvent(
        topic="fitquest.activities",
        key=key,
        payload={"event_id": str(uuid.uuid4()), "seq": seq},
        headers={"trace_id": "t", "correlation_id": "c"},
    )


def test_kafka_producer_reports_broker_failure_and_timeout() -> None:
    failing = InMemoryKafkaProducer(fail_with=KafkaException("broker down"))
    rejected = InMemoryKafkaProducer(fail_with=KafkaError(KafkaError._MSG_TIMED_OUT))
    unconfirmed = InMemoryKafkaProducer()
    unconfirmed.remaining_on_flush = 1
    unconfirmed.skip_callback = True

    for fake in (failing, rejected, unconfirmed):
        outcomes = KafkaProducerWrapper(producer=fake).publish_batch(
            [_event(1), _event(2)]
        )
        assert [type(outcome) for outcome in outcomes] == [KafkaPublishError] * 2


def test_kafka_producer_sends_a_batch_in_order_with_one_flush() -> None:
    fake = InMemoryKafkaProducer()

    outcomes = KafkaProducerWrapper(producer=fake).publish_batch(
        [_event(1), _event(2, key=""), _event(3)]
    )

    assert outcomes[0] is None
    assert isinstance(outcomes[1], ValueError)
    assert outcomes[2] is None
    assert [json.loads(item["value"])["seq"] for item in fake.produced] == [1, 3]
    assert len(fake.flush_calls) == 1


def test_outbox_worker_sets_invalid_events_aside_without_blocking_others(
    sqlite_session_factory: sessionmaker[Session],
) -> None:
    with sqlite_session_factory() as session:
        for headers in ({}, {"trace_id": "t", "correlation_id": "c"}):
            session.add(
                OutboxEvent(
                    aggregate_type="activity",
                    aggregate_id=uuid.uuid4(),
                    event_type="activity.completed",
                    topic="fitquest.activities",
                    partition_key="squad-1",
                    payload={"event_id": str(uuid.uuid4())},
                    headers=headers,
                )
            )
            session.commit()

    fake = InMemoryKafkaProducer()
    worker = OutboxWorker(
        producer=KafkaProducerWrapper(producer=fake),
        session_factory=sqlite_session_factory,
    )

    assert worker.process_pending_once() == 1
    assert worker.process_pending_once() == 0
    assert len(fake.produced) == 1
    with sqlite_session_factory() as session:
        statuses = session.scalars(
            select(OutboxEvent.status).order_by(OutboxEvent.created_at)
        ).all()
    assert statuses == [OutboxStatus.FAILED, OutboxStatus.PUBLISHED]


def test_outbox_worker_does_not_sleep_while_full_batches_are_waiting(
    sqlite_session_factory: sessionmaker[Session],
) -> None:
    with sqlite_session_factory() as session:
        for seq in range(5):
            event = _event(seq)
            session.add(
                OutboxEvent(
                    aggregate_type="activity",
                    aggregate_id=uuid.uuid4(),
                    event_type="activity.completed",
                    topic=event.topic,
                    partition_key=event.key,
                    payload=dict(event.payload),
                    headers=dict(event.headers),
                )
            )
        session.commit()

    fake = InMemoryKafkaProducer()
    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        outbox_poll_interval_seconds=60.0,
        outbox_batch_size=2,
    )
    app = create_app(
        settings=settings,
        producer=KafkaProducerWrapper(settings=settings, producer=fake),
        session_factory=sqlite_session_factory,
    )
    with TestClient(app):
        deadline = time.monotonic() + 5
        while len(fake.produced) < 5 and time.monotonic() < deadline:
            time.sleep(0.01)

    assert len(fake.produced) == 5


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
