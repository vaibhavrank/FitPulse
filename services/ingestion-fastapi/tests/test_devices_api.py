"""API tests for registering phones for push notifications."""

import json
from collections.abc import Iterator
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


def announced(factory: sessionmaker[Session]) -> list[dict[str, Any]]:
    """Return the member events in the outbox, oldest first."""
    with factory() as db:
        rows = db.scalars(
            select(OutboxEvent).where(OutboxEvent.event_type == "member.updated")
        ).all()
    assert all(row.partition_key == row.payload["user_id"] for row in rows)
    return sorted((row.payload for row in rows), key=lambda p: p["occurred_at"])


def test_each_change_announces_all_squads_and_phones(
    client: TestClient, squad_id: str, sqlite_session_factory: sessionmaker[Session]
) -> None:
    assert announced(sqlite_session_factory) == []
    for token in ("phone-a", "phone-b", "phone-a"):
        response = client.post("/api/v1/devices/register", json={"token": token})
        assert response.status_code == 204, response.text
    second = create_squad(client, {})
    client.post("/api/v1/devices/unregister", json={"token": "phone-a"})

    events = announced(sqlite_session_factory)
    assert [sorted(e["device_tokens"]) for e in events] == [
        ["phone-a"],
        ["phone-a", "phone-b"],
        ["phone-a", "phone-b"],
        ["phone-a", "phone-b"],
        ["phone-b"],
    ]
    assert events[0]["squads"] == [{"squad_id": squad_id, "name": "Dawn Run"}]
    assert {s["squad_id"] for s in events[-1]["squads"]} == {squad_id, second["id"]}
    contract = json.loads(
        (
            Path(__file__).parents[3]
            / "contracts/schemas/member-updated.v1.schema.json"
        ).read_text()
    )
    assert set(events[0]) == set(contract["required"])


def test_a_phone_belongs_to_the_last_user_who_signed_in_on_it(
    client: TestClient, sqlite_session_factory: sessionmaker[Session]
) -> None:
    other = sign_up(client)
    phone = {"token": "shared-phone"}
    client.post("/api/v1/devices/register", json=phone)
    client.post("/api/v1/devices/register", json=phone, headers=other)
    # The first user can no longer remove it.
    client.post("/api/v1/devices/unregister", json=phone)

    events = announced(sqlite_session_factory)
    assert len(events) == 2
    assert events[1]["user_id"] != events[0]["user_id"]
    assert events[1]["device_tokens"] == ["shared-phone"]


def test_invalid_tokens_and_signed_out_requests_are_refused(client: TestClient) -> None:
    for token in ("", "with space", "x" * 1001):
        response = client.post("/api/v1/devices/register", json={"token": token})
        assert response.status_code == 422
    client.headers.pop("Authorization")
    response = client.post("/api/v1/devices/register", json={"token": "phone"})
    assert response.status_code == 401
