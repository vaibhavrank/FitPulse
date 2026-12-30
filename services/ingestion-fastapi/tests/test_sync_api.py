"""API tests for workouts synced after being finished offline."""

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
from app.geo import route_distance
from app.main import create_app
from app.models import ActivityRoute, OutboxEvent, RawActivity
from app.producer import KafkaProducerWrapper
from app.territories import claimed_cells
from tests.conftest import InMemoryKafkaProducer, create_squad, sign_up
from tests.test_territories import route, square

# 0.001 degrees of latitude is 111.2 m; 40 seconds apart is an easy run.
ROUTE = [[77.5946, 12.97 + step / 1000, step * 40] for step in range(11)]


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


def _workout(squad_id: str, **overrides: object) -> dict[str, object]:
    return {
        "event_id": str(uuid.uuid4()),
        "squad_id": squad_id,
        "activity_type": "RUN",
        "duration_seconds": 400,
        "occurred_at": "2026-12-20T10:00:00Z",
        "route": ROUTE,
        **overrides,
    }


def _sync(client: TestClient, *workouts: object) -> list[dict[str, Any]]:
    response = client.post(
        "/api/v1/activities/sync", json={"activities": list(workouts)}
    )
    assert response.status_code == 200, response.text
    results: list[dict[str, Any]] = response.json()["results"]
    return results


def test_sync_measures_and_stores_the_route(
    client: TestClient, squad_id: str, sqlite_session_factory: sessionmaker[Session]
) -> None:
    workout = _workout(squad_id)
    [result] = _sync(client, workout)

    assert result["status"] == "accepted"
    assert result["event_id"] == workout["event_id"]
    assert result["distance_meters"] == pytest.approx(1112, abs=1)
    assert result["xp_earned"] == 111
    with sqlite_session_factory() as session:
        activity = session.scalars(select(RawActivity)).one()
        route = session.scalars(select(ActivityRoute)).one()
        event = session.scalars(select(OutboxEvent)).one()
    assert route.activity_id == activity.id
    assert route.points == ROUTE
    assert event.payload["distance_meters"] == result["distance_meters"]
    assert event.payload["xp_earned"] == 111
    assert "route" not in event.payload


def test_sync_twice_counts_each_workout_once(
    client: TestClient, squad_id: str, sqlite_session_factory: sessionmaker[Session]
) -> None:
    first, second = _workout(squad_id), _workout(squad_id)

    before = _sync(client, first)
    # The phone lost the answer, and another workout has finished since.
    after = _sync(client, first, second, second)

    assert after[0] == before[0]
    assert [result["status"] for result in after] == ["accepted"] * 3
    with sqlite_session_factory() as session:
        assert len(session.scalars(select(RawActivity)).all()) == 2
        assert len(session.scalars(select(ActivityRoute)).all()) == 2
        assert len(session.scalars(select(OutboxEvent)).all()) == 2


def test_sync_reports_bad_workouts_without_blocking_good_ones(
    client: TestClient, squad_id: str, sqlite_session_factory: sessionmaker[Session]
) -> None:
    good = _workout(squad_id)
    bad: list[object] = [
        "not a workout",
        {},
        _workout(squad_id, event_id="not-a-uuid"),
        _workout(squad_id, distance_meters=5000),
        _workout(squad_id, route=None),
        _workout(squad_id, route=ROUTE[:1]),
        _workout(squad_id, route=ROUTE[::-1]),
        _workout(squad_id, route=[[200, 0, 0], [200, 0, 1]]),
        _workout(squad_id, duration_seconds=10),
        _workout(squad_id, route=None, distance_meters=50_000),
        _workout(squad_id, occurred_at="2999-01-01T00:00:00Z"),
        _workout(squad_id, xp_earned=9999),
    ]
    outsider = _workout(str(uuid.uuid4()))
    reused_id = _workout(squad_id, event_id=good["event_id"], activity_type="WALK")

    results = _sync(client, *bad, good, outsider, reused_id)

    assert [result["reason"] for result in results] == [
        *["invalid"] * len(bad),
        None,
        "not_a_member",
        "event_id_conflict",
    ]
    assert results[0]["event_id"] is None
    assert results[3]["event_id"] == bad[3]["event_id"]  # type: ignore[index]
    assert all(result["detail"] for result in results if result["reason"])
    with sqlite_session_factory() as session:
        assert len(session.scalars(select(RawActivity)).all()) == 1


def test_sync_publishes_oldest_workout_first(
    client: TestClient, squad_id: str, sqlite_session_factory: sessionmaker[Session]
) -> None:
    days = [22, 20, 21]
    workouts = [
        _workout(squad_id, occurred_at=f"2026-12-{day}T10:00:00Z") for day in days
    ]
    results = _sync(client, *workouts)

    assert [r["event_id"] for r in results] == [w["event_id"] for w in workouts]
    with sqlite_session_factory() as session:
        payloads = session.scalars(
            select(OutboxEvent.payload).order_by(OutboxEvent.created_at)
        ).all()
    assert [payload["occurred_at"][8:10] for payload in payloads] == ["20", "21", "22"]


def test_sync_limits_and_sign_in(client: TestClient, squad_id: str) -> None:
    url = "/api/v1/activities/sync"
    too_many = {"activities": [_workout(squad_id)] * 51}
    assert client.post(url, json=too_many).status_code == 422
    assert client.post(url, json={"activities": []}).status_code == 422
    del client.headers["Authorization"]
    one = {"activities": [_workout(squad_id)]}
    assert client.post(url, json=one).status_code == 401


def test_api_reference_describes_a_synced_workout(client: TestClient) -> None:
    schemas = client.get("/openapi.json").json()["components"]["schemas"]
    assert "route" in schemas["SyncedActivity"]["properties"]
    assert "SyncedActivity" in json.dumps(schemas["ActivitySyncRequest"])


def test_route_distance_skips_gps_jumps() -> None:
    clean = [(77.0, 12.0 + step / 1000, step * 40.0) for step in range(5)]
    jump = (78.0, 13.0, 100.0)
    with_jump = [*clean[:3], jump, *clean[3:]]

    assert route_distance(clean, 10) == pytest.approx(444.8, abs=0.1)
    assert route_distance(with_jump, 10) == route_distance(clean, 10)
    # Across the 180th meridian the short way round is measured.
    assert route_distance([(179.999, 0, 0), (-179.999, 0, 60)], 10) == pytest.approx(
        222.4, abs=0.1
    )


def test_synced_loop_publishes_one_contract_event_per_cell(
    client: TestClient, squad_id: str, sqlite_session_factory: sessionmaker[Session]
) -> None:
    finished_at = datetime.now(UTC).replace(microsecond=0) - timedelta(hours=1)
    points = route(*square(1500))
    workout = {
        "event_id": str(uuid.uuid4()),
        "squad_id": squad_id,
        "activity_type": "RUN",
        "duration_seconds": 1300,
        "occurred_at": finished_at.isoformat(),
        "route": points,
    }
    for _ in range(2):
        response = client.post(
            "/api/v1/activities/sync", json={"activities": [workout]}
        )
        assert response.json()["results"][0]["status"] == "accepted", response.text

    with sqlite_session_factory() as db:
        events = db.scalars(
            select(OutboxEvent).where(OutboxEvent.event_type == "territory.claimed")
        ).all()
    expected = claimed_cells(points, max_speed=10)
    assert {e.payload["territory_id"] for e in events} == {f"H3_{c}" for c in expected}
    assert len(events) == len(expected)

    contract = json.loads(
        (
            Path(__file__).parents[3]
            / "contracts/schemas/territory-claimed.v1.schema.json"
        ).read_text()
    )
    payload = events[0].payload
    assert set(payload) == set(contract["required"]) == set(contract["properties"])
    ring = payload["polygon_coordinates"]
    assert ring[0] == ring[-1] and len(ring) >= 7
    assert events[0].topic == "fitquest.territories"
    assert events[0].partition_key == squad_id
    claimed_at = datetime.fromisoformat(payload["occurred_at"])
    started_at = finished_at - timedelta(seconds=1300)
    assert (claimed_at - started_at).total_seconds() == pytest.approx(1200, abs=6)


def _climb(squad_id: str, **overrides: object) -> dict[str, object]:
    workout = _workout(squad_id, activity_type="STAIRS", distance_meters=0)
    del workout["route"]
    return {**workout, "duration_seconds": 156, "floors_climbed": 6, **overrides}


def test_a_stair_climb_earns_xp_by_floor(client: TestClient, squad_id: str) -> None:
    response = client.post(
        "/api/v1/activities/sync", json={"activities": [_climb(squad_id)]}
    )
    [result] = response.json()["results"]
    assert (result["status"], result["xp_earned"], result["distance_meters"]) == (
        "accepted",
        30,
        0,
    )


@pytest.mark.parametrize(
    "overrides",
    [
        {"floors_climbed": None},
        {"floors_climbed": -1},
        {"floors_climbed": 53},  # Under 3 seconds a floor.
        {"distance_meters": 100},
        {"activity_type": "RUN"},
    ],
)
def test_unbelievable_climbs_are_rejected(
    client: TestClient, squad_id: str, overrides: dict[str, object]
) -> None:
    response = client.post(
        "/api/v1/activities/sync",
        json={"activities": [_climb(squad_id, **overrides)]},
    )
    [result] = response.json()["results"]
    assert (result["status"], result["reason"]) == ("rejected", "invalid")


def test_history_lists_own_activities_newest_first(
    client: TestClient, squad_id: str
) -> None:
    run = _workout(squad_id)
    climb = _workout(
        squad_id,
        activity_type="STAIRS",
        occurred_at="2026-12-21T10:00:00Z",
        distance_meters=0,
        floors_climbed=6,
    )
    del climb["route"]
    results = _sync(client, run, climb)

    history = client.get("/api/v1/activities")
    assert history.status_code == 200, history.text
    assert [item["event_id"] for item in history.json()] == [
        climb["event_id"],
        run["event_id"],
    ]
    assert history.json()[0]["floors_climbed"] == 6
    assert history.json()[1] == {
        "event_id": run["event_id"],
        "squad_id": squad_id,
        "activity_type": "RUN",
        "distance_meters": results[0]["distance_meters"],
        "duration_seconds": 400,
        "xp_earned": 111,
        "occurred_at": "2026-12-20T10:00:00Z",
        "floors_climbed": None,
        "parts": None,
    }
    latest = client.get("/api/v1/activities", params={"limit": 1}).json()
    assert [item["event_id"] for item in latest] == [climb["event_id"]]


def test_history_needs_sign_in_and_hides_other_users(
    client: TestClient, squad_id: str
) -> None:
    _sync(client, _workout(squad_id))
    other = client.get("/api/v1/activities", headers=sign_up(client))
    assert other.json() == []
    del client.headers["Authorization"]
    assert client.get("/api/v1/activities").status_code == 401


def test_sync_leaves_out_the_way_covered_during_a_pause(
    client: TestClient, squad_id: str, sqlite_session_factory: sessionmaker[Session]
) -> None:
    # Paused at the fifth point, for as long as it took to get to the seventh.
    moved = [*ROUTE[:5], *([lon, lat, t - 79] for lon, lat, t in ROUTE[6:])]
    paused_at = ROUTE[4][2]
    [result, bad] = _sync(
        client,
        _workout(squad_id, route=moved, pauses=[paused_at]),
        _workout(squad_id, pauses=[-1]),
    )

    assert result["distance_meters"] == pytest.approx(8 * 111.2, abs=1)
    assert bad["reason"] == "invalid"
    with sqlite_session_factory() as session:
        stored = session.scalars(select(ActivityRoute)).one()
    assert stored.pauses == [paused_at]


def test_the_route_of_a_past_activity_can_be_read_by_its_user_only(
    client: TestClient, squad_id: str
) -> None:
    run = _workout(squad_id, pauses=[160])
    without_gps = _workout(squad_id, distance_meters=1000)
    del without_gps["route"]
    _sync(client, run, without_gps)

    url = "/api/v1/activities/{}/route"
    own = client.get(url.format(run["event_id"]))
    assert own.json() == {"points": ROUTE, "pauses": [160], "climbs": []}
    assert client.get(url.format(without_gps["event_id"])).status_code == 404
    other = client.get(url.format(run["event_id"]), headers=sign_up(client))
    assert other.status_code == 404
