"""API tests for creating squad challenges."""

import json
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.main import create_app
from app.models import OutboxEvent
from app.producer import KafkaProducerWrapper
from tests.conftest import InMemoryKafkaProducer, create_squad, sign_up


@pytest.fixture
def client(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> Iterator[TestClient]:
    settings = Settings(
        _env_file=None,
        outbox_poll_interval_seconds=60.0,
    )
    app = create_app(
        settings=settings,
        producer=KafkaProducerWrapper(settings=settings, producer=fake_kafka_producer),
        session_factory=sqlite_session_factory,
    )
    with TestClient(app) as test_client:
        test_client.headers.update(sign_up(test_client))
        yield test_client


@pytest.fixture
def squad_id(client: TestClient) -> str:
    return create_squad(client, {})["id"]


def challenge(**changes: Any) -> dict[str, Any]:
    now = datetime.now(UTC)
    return {
        "challenge_id": str(uuid.uuid4()),
        "title": "100 km in a week",
        "goal_type": "DISTANCE",
        "target": 100_000,
        "starts_at": now.isoformat(),
        "ends_at": (now + timedelta(days=7)).isoformat(),
        **changes,
    }


def test_a_retried_challenge_is_published_once(
    client: TestClient, squad_id: str, sqlite_session_factory: sessionmaker[Session]
) -> None:
    url = f"/api/v1/squads/{squad_id}/challenges"
    body = challenge()
    for _ in range(2):
        response = client.post(url, json=body)
        assert response.status_code == 202, response.text
        assert response.json()["challenge_id"] == body["challenge_id"]
    assert client.post(url, json={**body, "target": 5}).status_code == 409

    with sqlite_session_factory() as db:
        [event] = db.scalars(select(OutboxEvent)).all()
    assert event.topic == "fitquest.challenges"
    assert event.partition_key == squad_id
    assert event.payload["event_id"] == body["challenge_id"]
    assert event.payload["target"] == 100_000
    contract = json.loads(
        (
            Path(__file__).parents[3]
            / "contracts/schemas/challenge-created.v1.schema.json"
        ).read_text()
    )
    assert set(event.payload) == set(contract["required"])


def test_only_members_can_create_challenges(client: TestClient, squad_id: str) -> None:
    outsider = sign_up(client)
    response = client.post(
        f"/api/v1/squads/{squad_id}/challenges", json=challenge(), headers=outsider
    )
    assert response.status_code == 403


@pytest.mark.parametrize(
    "changes",
    [
        {"target": 0},
        {"title": " "},
        {"goal_type": "CALORIES"},
        {"starts_at": (datetime.now(UTC) - timedelta(days=2)).isoformat()},
        {"ends_at": (datetime.now(UTC) - timedelta(minutes=1)).isoformat()},
        {"ends_at": (datetime.now(UTC) + timedelta(days=400)).isoformat()},
        {"challenge_id": None},
    ],
)
def test_invalid_challenges_are_refused(
    client: TestClient, squad_id: str, changes: dict[str, Any]
) -> None:
    response = client.post(
        f"/api/v1/squads/{squad_id}/challenges", json=challenge(**changes)
    )
    assert response.status_code == 422
