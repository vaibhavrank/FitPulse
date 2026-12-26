"""API tests for activity ingestion and health endpoints."""

import uuid

import pytest
from confluent_kafka import KafkaException
from fastapi.testclient import TestClient
from sqlalchemy import event, select
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.main import create_app
from app.models import OutboxEvent, OutboxStatus, RawActivity
from app.producer import KafkaProducerWrapper
from tests.conftest import InMemoryKafkaProducer, create_squad, sign_up


def _build_test_client(
    session_factory: sessionmaker[Session],
    fake_producer: InMemoryKafkaProducer,
    *,
    poll_interval_seconds: float = 60.0,
) -> TestClient:
    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        outbox_poll_interval_seconds=poll_interval_seconds,
    )
    app = create_app(
        settings=settings,
        producer=KafkaProducerWrapper(settings=settings, producer=fake_producer),
        session_factory=session_factory,
    )
    return TestClient(app)


def _join_new_squad(client: TestClient) -> str:
    """Sign the client in as a new user and return the ID of their new squad."""
    client.headers.update(sign_up(client))
    return create_squad(client, {})["id"]


def test_complete_activity_persists_raw_and_outbox_with_generated_headers(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    payload: dict[str, object] = {
        "activity_type": "RUN",
        "distance_meters": 5240.5,
        "duration_seconds": 1680,
        "occurred_at": "2026-12-15T00:00:00Z",
    }

    with _build_test_client(sqlite_session_factory, fake_kafka_producer) as client:
        payload["squad_id"] = squad_id = _join_new_squad(client)
        user_id = client.get("/api/v1/auth/me").json()["id"]
        response = client.post("/api/v1/activities/complete", json=payload)

    assert response.status_code == 202
    body = response.json()
    assert body["status"] == "accepted"
    uuid.UUID(body["activity_id"])
    uuid.UUID(body["event_id"])
    uuid.UUID(body["trace_id"])
    uuid.UUID(body["correlation_id"])
    assert response.headers["X-Trace-Id"] == body["trace_id"]
    assert response.headers["X-Correlation-Id"] == body["correlation_id"]

    with sqlite_session_factory() as session:
        raw = session.scalar(
            select(RawActivity).where(
                RawActivity.event_id == uuid.UUID(body["event_id"])
            )
        )
        outbox = session.scalar(
            select(OutboxEvent).where(
                OutboxEvent.aggregate_id == uuid.UUID(body["activity_id"])
            )
        )
        assert raw is not None
        assert str(raw.user_id) == user_id
        assert str(raw.squad_id) == squad_id
        assert raw.xp_earned == 524
        assert raw.trace_id == body["trace_id"]
        assert raw.correlation_id == body["correlation_id"]

        assert outbox is not None
        assert outbox.topic == "fitquest.activities"
        assert outbox.partition_key == squad_id
        assert outbox.event_type == "activity.completed"
        assert outbox.payload["schema_version"] == "1.0.0"
        assert outbox.payload["event_id"] == body["event_id"]
        assert outbox.payload["user_id"] == user_id
        assert outbox.payload["xp_earned"] == 524
        assert outbox.headers["trace_id"] == body["trace_id"]
        assert outbox.headers["correlation_id"] == body["correlation_id"]
        assert outbox.headers["event_id"] == body["event_id"]
        assert outbox.status in {OutboxStatus.PENDING, OutboxStatus.PUBLISHED}


def test_complete_activity_propagates_incoming_trace_headers(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    payload: dict[str, object] = {
        "activity_type": "CYCLING",
        "distance_meters": 12000.0,
        "duration_seconds": 1800,
        "occurred_at": "2026-12-15T01:15:00+05:30",
    }
    headers = {
        "X-Trace-Id": "trace-upstream-001",
        "X-Correlation-Id": "corr-upstream-002",
    }

    with _build_test_client(sqlite_session_factory, fake_kafka_producer) as client:
        payload["squad_id"] = _join_new_squad(client)
        response = client.post(
            "/api/v1/activities/complete",
            json=payload,
            headers=headers,
        )

    assert response.status_code == 202
    body = response.json()
    assert body["trace_id"] == "trace-upstream-001"
    assert body["correlation_id"] == "corr-upstream-002"
    assert response.headers["X-Trace-Id"] == "trace-upstream-001"
    assert response.headers["X-Correlation-Id"] == "corr-upstream-002"


def test_complete_activity_returns_500_when_commit_fails(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    """A failed commit must never be acknowledged to the client as accepted."""

    def _fail_commit(_session: Session) -> None:
        raise RuntimeError("simulated commit failure")

    payload: dict[str, object] = {
        "activity_type": "RUN",
        "distance_meters": 1000.0,
        "duration_seconds": 300,
        "occurred_at": "2026-12-15T00:00:00Z",
    }
    app = _build_test_client(sqlite_session_factory, fake_kafka_producer).app
    with TestClient(app, raise_server_exceptions=False) as client:
        payload["squad_id"] = _join_new_squad(client)
        event.listen(sqlite_session_factory, "before_commit", _fail_commit)
        response = client.post("/api/v1/activities/complete", json=payload)

    assert response.status_code == 500
    with sqlite_session_factory() as session:
        assert session.scalar(select(RawActivity)) is None
        assert session.scalar(select(OutboxEvent)) is None


def test_complete_activity_rejects_invalid_pydantic_payloads(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    invalid_cases = [
        {
            "squad_id": "not-a-uuid",
            "activity_type": "RUN",
            "distance_meters": 100.0,
            "duration_seconds": 60,
            "occurred_at": "2026-12-15T00:00:00Z",
        },
        {
            "squad_id": str(uuid.uuid4()),
            "activity_type": "SWIM",
            "distance_meters": 100.0,
            "duration_seconds": 60,
            "occurred_at": "2026-12-15T00:00:00Z",
        },
        {
            "squad_id": str(uuid.uuid4()),
            "activity_type": "HIIT",
            "distance_meters": -5.0,
            "duration_seconds": 0,
            "occurred_at": "2026-12-15T00:00:00Z",
        },
    ]

    with _build_test_client(sqlite_session_factory, fake_kafka_producer) as client:
        _join_new_squad(client)
        for bad_payload in invalid_cases:
            response = client.post("/api/v1/activities/complete", json=bad_payload)
            assert response.status_code == 422

    with sqlite_session_factory() as session:
        assert list(session.scalars(select(RawActivity))) == []
        assert list(session.scalars(select(OutboxEvent))) == []


def test_health_endpoint_reports_ok_and_degraded(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    with _build_test_client(sqlite_session_factory, fake_kafka_producer) as client:
        ok_response = client.get("/health")
        assert ok_response.status_code == 200
        assert ok_response.json() == {
            "status": "ok",
            "service": "ingestion-fastapi",
            "checks": {
                "postgres": "up",
                "kafka": "up",
                "outbox_worker": "running",
            },
        }

        fake_kafka_producer.fail_with = KafkaException("broker unreachable")
        degraded_response = client.get("/health")
        assert degraded_response.status_code == 503
        assert degraded_response.json() == {
            "status": "degraded",
            "service": "ingestion-fastapi",
            "checks": {
                "postgres": "up",
                "kafka": "down",
                "outbox_worker": "running",
            },
        }


def _activity_payload(**overrides: object) -> dict[str, object]:
    return {
        "event_id": str(uuid.uuid4()),
        "activity_type": "RUN",
        "distance_meters": 5240.5,
        "duration_seconds": 1680,
        "occurred_at": "2026-12-15T00:00:00.123456Z",
        **overrides,
    }


def test_complete_activity_retry_with_same_event_id_is_idempotent(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    payload = _activity_payload()

    with _build_test_client(sqlite_session_factory, fake_kafka_producer) as client:
        payload["squad_id"] = _join_new_squad(client)
        first = client.post("/api/v1/activities/complete", json=payload)
        retry = client.post(
            "/api/v1/activities/complete",
            # Same instant expressed in another offset is still the same activity.
            json={**payload, "occurred_at": "2026-12-15T05:30:00.123456+05:30"},
        )

    assert first.status_code == retry.status_code == 202
    assert first.json()["event_id"] == payload["event_id"]
    assert retry.json() == first.json()
    assert retry.headers["X-Trace-Id"] == first.json()["trace_id"]
    with sqlite_session_factory() as session:
        assert len(session.scalars(select(RawActivity)).all()) == 1
        outbox = session.scalars(select(OutboxEvent)).all()
        assert len(outbox) == 1
        assert outbox[0].payload["event_id"] == payload["event_id"]
        assert outbox[0].headers["event_id"] == payload["event_id"]


def test_complete_activity_rejects_event_id_reused_for_different_activity(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    payload = _activity_payload()

    with _build_test_client(sqlite_session_factory, fake_kafka_producer) as client:
        payload["squad_id"] = _join_new_squad(client)
        first = client.post("/api/v1/activities/complete", json=payload)
        conflict = client.post(
            "/api/v1/activities/complete", json={**payload, "duration_seconds": 1700}
        )

    assert first.status_code == 202
    assert conflict.status_code == 409
    with sqlite_session_factory() as session:
        assert session.scalars(select(RawActivity)).one().duration_seconds == 1680
        assert len(session.scalars(select(OutboxEvent)).all()) == 1


def test_complete_activity_without_event_id_creates_distinct_activities(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    payload = _activity_payload()
    del payload["event_id"]

    with _build_test_client(sqlite_session_factory, fake_kafka_producer) as client:
        payload["squad_id"] = _join_new_squad(client)
        first = client.post("/api/v1/activities/complete", json=payload)
        second = client.post("/api/v1/activities/complete", json=payload)

    assert first.status_code == second.status_code == 202
    assert first.json()["event_id"] != second.json()["event_id"]


def test_complete_activity_requires_sign_in_and_squad_membership(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    with _build_test_client(sqlite_session_factory, fake_kafka_producer) as client:
        squad = create_squad(client, sign_up(client))
        payload = _activity_payload(squad_id=squad["id"])
        url = "/api/v1/activities/complete"

        assert client.post(url, json=payload).status_code == 401
        bad_token = {"Authorization": "Bearer nonsense"}
        assert client.post(url, json=payload, headers=bad_token).status_code == 401

        outsider = sign_up(client)
        assert client.post(url, json=payload, headers=outsider).status_code == 403

        client.post(
            "/api/v1/squads/join",
            json={"invite_code": squad["invite_code"]},
            headers=outsider,
        )
        assert client.post(url, json=payload, headers=outsider).status_code == 202


@pytest.mark.parametrize(
    "overrides",
    [
        {"user_id": "123e4567-e89b-42d3-a456-426614174001"},
        {"xp_earned": 9999},
        {"distance_meters": 20_000, "duration_seconds": 60},
        {"duration_seconds": 86_401},
        {"occurred_at": "2999-01-01T00:00:00Z"},
    ],
    ids=["other user", "own XP", "impossible speed", "over a day", "future"],
)
def test_complete_activity_rejects_cheating(
    overrides: dict[str, object],
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    with _build_test_client(sqlite_session_factory, fake_kafka_producer) as client:
        payload = _activity_payload(squad_id=_join_new_squad(client))
        valid = client.post("/api/v1/activities/complete", json=payload)
        cheat = client.post(
            "/api/v1/activities/complete",
            json={**payload, "event_id": str(uuid.uuid4()), **overrides},
        )

    assert valid.status_code == 202
    assert cheat.status_code == 422
