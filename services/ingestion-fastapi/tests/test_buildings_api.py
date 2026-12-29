"""API tests for sharing the number of floors of buildings."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.main import create_app
from app.models import BuildingFloors
from app.producer import KafkaProducerWrapper
from tests.conftest import InMemoryKafkaProducer, sign_up

URL = "/api/v1/buildings/floors"
BOX = {"west": 77.58, "south": 12.96, "east": 77.60, "north": 12.98}
TOWER = {"longitude": 77.5946, "latitude": 12.9716, "floors": 5}


@pytest.fixture
def client(
    sqlite_session_factory: sessionmaker[Session],
    fake_kafka_producer: InMemoryKafkaProducer,
) -> Iterator[TestClient]:
    settings = Settings(_env_file=None, outbox_poll_interval_seconds=60.0)
    app = create_app(
        settings=settings,
        producer=KafkaProducerWrapper(settings=settings, producer=fake_kafka_producer),
        session_factory=sqlite_session_factory,
    )
    with TestClient(app) as test_client:
        yield test_client


def test_one_users_count_reaches_another_user(client: TestClient) -> None:
    saved = client.post(URL, json=TOWER, headers=sign_up(client))
    assert saved.status_code == 204, saved.text

    found = client.get(URL, params=BOX, headers=sign_up(client))
    assert found.json() == [TOWER]
    elsewhere = BOX | {"west": 77.62, "east": 77.64}
    assert client.get(URL, params=elsewhere, headers=sign_up(client)).json() == []


def test_a_correction_replaces_the_count_but_not_a_neighbours(
    client: TestClient,
) -> None:
    auth = sign_up(client)
    neighbour = TOWER | {"longitude": 77.5947, "floors": 2}
    # The same building, whose outline moved by about a metre.
    corrected = TOWER | {"latitude": 12.97161, "floors": 9}
    for building in (TOWER, neighbour, corrected):
        assert client.post(URL, json=building, headers=auth).status_code == 204

    found = client.get(URL, params=BOX, headers=auth).json()
    assert sorted(b["floors"] for b in found) == [2, 9]


def test_who_gave_a_count_is_not_stored() -> None:
    columns = {column.name for column in BuildingFloors.__table__.columns}
    assert columns == {"latitude", "longitude", "floors"}


@pytest.mark.parametrize(
    "change", [{"floors": 0}, {"floors": 201}, {"latitude": 91}, {"user_id": "x"}]
)
def test_impossible_counts_are_refused(
    client: TestClient, change: dict[str, Any]
) -> None:
    response = client.post(URL, json=TOWER | change, headers=sign_up(client))
    assert response.status_code == 422


def test_large_areas_and_strangers_are_refused(client: TestClient) -> None:
    large = BOX | {"east": 78.0}
    assert client.get(URL, params=large, headers=sign_up(client)).status_code == 422
    assert client.get(URL, params=BOX).status_code == 401
    assert client.post(URL, json=TOWER).status_code == 401
