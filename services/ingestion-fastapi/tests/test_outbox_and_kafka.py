"""Tests for transactional outbox safety and Kafka broker failure recovery."""

import json
import uuid

from confluent_kafka import KafkaException
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.main import create_app
from app.models import OutboxEvent, OutboxStatus, RawActivity
from app.outbox_worker import OutboxWorker
from app.producer import KafkaProducerWrapper
from tests.conftest import InMemoryKafkaProducer


def test_outbox_retains_events_when_kafka_down_and_publishes_on_recovery(
    sqlite_session_factory: sessionmaker[Session],
) -> None:
    fake_producer = InMemoryKafkaProducer(
        fail_with=KafkaException("Kafka broker unavailable")
    )
    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        outbox_poll_interval_seconds=60.0,
    )
    app = create_app(
        settings=settings,
        producer=KafkaProducerWrapper(settings=settings, producer=fake_producer),
        session_factory=sqlite_session_factory,
    )

    squad_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())

    with TestClient(app) as client:
        resp_1 = client.post(
            "/api/v1/activities/complete",
            json={
                "user_id": user_id,
                "squad_id": squad_id,
                "activity_type": "RUN",
                "distance_meters": 3200.0,
                "duration_seconds": 960,
                "xp_earned": 320,
                "occurred_at": "2026-12-15T02:00:00Z",
            },
            headers={"X-Trace-Id": "trace-1", "X-Correlation-Id": "corr-1"},
        )
        resp_2 = client.post(
            "/api/v1/activities/complete",
            json={
                "user_id": user_id,
                "squad_id": squad_id,
                "activity_type": "WALK",
                "distance_meters": 1500.0,
                "duration_seconds": 900,
                "xp_earned": 150,
                "occurred_at": "2026-12-15T02:30:00Z",
            },
            headers={"X-Trace-Id": "trace-2", "X-Correlation-Id": "corr-2"},
        )
        assert resp_1.status_code == 202
        assert resp_2.status_code == 202

        worker: OutboxWorker = app.state.outbox_worker
        assert worker.process_pending_once() == 0
        assert fake_producer.produced == []

        with sqlite_session_factory() as session:
            activities = list(session.scalars(select(RawActivity)))
            outbox_rows = list(
                session.scalars(
                    select(OutboxEvent).order_by(OutboxEvent.created_at.asc())
                )
            )
            assert len(activities) == 2
            assert len(outbox_rows) == 2
            assert all(row.status == OutboxStatus.PENDING for row in outbox_rows)
            assert all(row.published_at is None for row in outbox_rows)

        # Simulate Kafka broker recovery
        fake_producer.fail_with = None
        assert worker.process_pending_once() == 2

    assert len(fake_producer.produced) == 2
    first_msg, second_msg = fake_producer.produced
    assert first_msg["topic"] == "fitquest.activities"
    assert first_msg["key"] == squad_id.encode("utf-8")
    assert second_msg["key"] == squad_id.encode("utf-8")

    first_payload = json.loads(first_msg["value"].decode("utf-8"))
    second_payload = json.loads(second_msg["value"].decode("utf-8"))
    assert first_payload["event_id"] == resp_1.json()["event_id"]
    assert second_payload["event_id"] == resp_2.json()["event_id"]

    first_headers = dict(first_msg["headers"])
    assert first_headers["trace_id"] == b"trace-1"
    assert first_headers["correlation_id"] == b"corr-1"
    assert first_headers["event_id"] == resp_1.json()["event_id"].encode("utf-8")
    assert bool(first_headers["timestamp"])

    with sqlite_session_factory() as session:
        rows = list(session.scalars(select(OutboxEvent)))
        assert all(row.status == OutboxStatus.PUBLISHED for row in rows)
        assert all(row.published_at is not None for row in rows)


def test_outbox_recovers_after_kafka_flush_timeout(
    sqlite_session_factory: sessionmaker[Session],
) -> None:
    fake_producer = InMemoryKafkaProducer()
    fake_producer.remaining_on_flush = 1
    fake_producer.skip_callback = True

    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        outbox_poll_interval_seconds=60.0,
    )
    app = create_app(
        settings=settings,
        producer=KafkaProducerWrapper(settings=settings, producer=fake_producer),
        session_factory=sqlite_session_factory,
    )

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/activities/complete",
            json={
                "user_id": str(uuid.uuid4()),
                "squad_id": str(uuid.uuid4()),
                "activity_type": "HIIT",
                "distance_meters": 0.0,
                "duration_seconds": 1200,
                "xp_earned": 400,
                "occurred_at": "2026-12-15T03:00:00Z",
            },
        )
        assert response.status_code == 202

        worker: OutboxWorker = app.state.outbox_worker
        assert worker.process_pending_once() == 0

        with sqlite_session_factory() as session:
            row = session.scalar(select(OutboxEvent))
            assert row is not None
            assert row.status == OutboxStatus.PENDING

        # Broker ACK returns on next poll
        fake_producer.remaining_on_flush = 0
        fake_producer.skip_callback = False
        assert worker.process_pending_once() == 1

    with sqlite_session_factory() as session:
        row = session.scalar(select(OutboxEvent))
        assert row is not None
        assert row.status == OutboxStatus.PUBLISHED
        assert row.published_at is not None
