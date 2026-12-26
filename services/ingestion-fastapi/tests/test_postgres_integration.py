"""Integration tests against real PostgreSQL using the production init scripts."""

import uuid
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.community.postgres import PostgresContainer

from app.config import Settings
from app.db import create_db_engine
from app.main import create_app
from app.models import ActivityRoute, OutboxEvent, OutboxStatus, RawActivity
from app.outbox_worker import OUTBOX_LOCK_ID, OutboxWorker
from app.producer import KafkaProducerWrapper
from tests.conftest import InMemoryKafkaProducer, create_squad, sign_up

pytestmark = pytest.mark.integration

INIT_SCRIPTS = Path(__file__).parents[3] / "infra" / "postgres" / "init"


@pytest.fixture(scope="module")
def settings() -> Iterator[Settings]:
    container = PostgresContainer(
        "postgres:16-alpine",
        username="fitquest_user",
        password="fitquest_pass",
        dbname="fitquest",
    ).with_volume_mapping(str(INIT_SCRIPTS), "/docker-entrypoint-initdb.d", "ro")
    with container as postgres:
        yield Settings(
            _env_file=None,  # type: ignore[call-arg]
            postgres_host=postgres.get_container_host_ip(),
            postgres_port=int(postgres.get_exposed_port(5432)),
            outbox_poll_interval_seconds=60.0,
        )


@pytest.fixture
def session_factory(settings: Settings) -> Iterator[sessionmaker[Session]]:
    engine = create_db_engine(settings)
    yield sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    engine.dispose()


def test_concurrent_retries_store_and_publish_activity_once(
    settings: Settings,
    session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    producer = KafkaProducerWrapper(settings=settings, producer=fake_kafka_producer)
    app = create_app(
        settings=settings, producer=producer, session_factory=session_factory
    )
    event_ids = [str(uuid.uuid4()) for _ in range(5)]

    with TestClient(app) as client, ThreadPoolExecutor(10) as pool:
        client.headers.update(sign_up(client))
        for event_id in event_ids:
            payload = {
                "event_id": event_id,
                "squad_id": create_squad(client, {})["id"],
                "activity_type": "RUN",
                "distance_meters": 5240.1,
                "duration_seconds": 1680,
                "occurred_at": "2026-12-10T12:30:00.123456+05:30",
            }
            responses = list(
                pool.map(
                    lambda body: client.post("/api/v1/activities/complete", json=body),
                    [payload] * 10,
                )
            )
            assert {response.status_code for response in responses} == {202}
            assert len({response.text for response in responses}) == 1

    worker = OutboxWorker(producer, session_factory, settings)
    while worker.process_pending_once():
        pass

    with session_factory() as session:
        assert session.scalar(select(func.count(RawActivity.id))) == len(event_ids)
        statuses = session.scalars(select(OutboxEvent.status)).all()
        assert statuses == [OutboxStatus.PUBLISHED.value] * len(event_ids)
    assert len(fake_kafka_producer.produced) == len(event_ids)


def test_simultaneous_syncs_store_each_workout_once(
    settings: Settings,
    session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    producer = KafkaProducerWrapper(settings=settings, producer=fake_kafka_producer)
    app = create_app(
        settings=settings, producer=producer, session_factory=session_factory
    )
    with TestClient(app) as client, ThreadPoolExecutor(6) as pool:
        client.headers.update(sign_up(client))
        squad_id = create_squad(client, {})["id"]
        workouts = [
            {
                "event_id": str(uuid.uuid4()),
                "squad_id": squad_id,
                "activity_type": "RUN",
                "duration_seconds": 60,
                "occurred_at": "2026-12-20T10:00:00Z",
                "route": [[77.5946, 12.97, 0], [77.5946, 12.971, 60]],
            }
            for _ in range(5)
        ]
        batches = [workouts, workouts[::-1]] * 3
        responses = pool.map(
            lambda batch: client.post(
                "/api/v1/activities/sync", json={"activities": batch}
            ),
            batches,
        )
        for response in responses:
            assert response.status_code == 200
            results = response.json()["results"]
            assert [result["status"] for result in results] == ["accepted"] * 5

    with session_factory() as session:
        in_squad = RawActivity.squad_id == uuid.UUID(squad_id)
        assert len(session.scalars(select(RawActivity).where(in_squad)).all()) == 5
        routes = select(ActivityRoute).join(RawActivity).where(in_squad)
        assert len(session.scalars(routes).all()) == 5


def test_simultaneous_sign_ups_and_refreshes(
    settings: Settings,
    session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    producer = KafkaProducerWrapper(settings=settings, producer=fake_kafka_producer)
    app = create_app(
        settings=settings, producer=producer, session_factory=session_factory
    )
    account = {
        "email": f"{uuid.uuid4()}@example.com",
        "password": "correct horse",
        "display_name": "Asha",
    }

    with TestClient(app) as client, ThreadPoolExecutor(5) as pool:

        def post_five_times(path: str, body: dict[str, str]) -> list[Response]:
            return list(pool.map(lambda _: client.post(path, json=body), range(5)))

        sign_ups = post_five_times("/api/v1/auth/register", account)
        assert sorted(r.status_code for r in sign_ups) == [201, 409, 409, 409, 409]
        tokens = next(r.json() for r in sign_ups if r.status_code == 201)

        refreshes = post_five_times(
            "/api/v1/auth/refresh", {"refresh_token": tokens["refresh_token"]}
        )
        assert {r.status_code for r in refreshes} == {200}

        auth = {"Authorization": f"Bearer {tokens['access_token']}"}
        squad = create_squad(client, sign_up(client))
        joins = pool.map(
            lambda _: client.post(
                "/api/v1/squads/join",
                json={"invite_code": squad["invite_code"]},
                headers=auth,
            ),
            range(5),
        )
        assert {r.status_code for r in joins} == {200}
        assert client.get("/api/v1/squads", headers=auth).json() == [squad]


def test_only_one_worker_publishes_at_a_time(
    settings: Settings,
    session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> None:
    with session_factory() as session:
        session.add(
            OutboxEvent(
                aggregate_type="activity",
                aggregate_id=uuid.uuid4(),
                event_type="activity.completed",
                topic="fitquest.activities",
                partition_key=str(uuid.uuid4()),
                payload={"event_id": str(uuid.uuid4())},
                headers={"trace_id": "t", "correlation_id": "c"},
            )
        )
        session.commit()
    producer = KafkaProducerWrapper(settings=settings, producer=fake_kafka_producer)
    worker = OutboxWorker(producer, session_factory, settings)

    with session_factory() as other_worker:
        other_worker.execute(select(func.pg_advisory_xact_lock(OUTBOX_LOCK_ID)))
        assert worker.process_pending_once() == 0

    assert worker.process_pending_once() == 1
