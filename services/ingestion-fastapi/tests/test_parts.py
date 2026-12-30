"""Workouts with several activities, from the phone to the stored result."""

import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.models import OutboxEvent
from app.parts import main_type, measure_parts
from app.schemas import ActivityPart, ActivityType, MeasuredPart, PartKind, RoutePoint
from app.xp import calculate_parts_xp
from tests.conftest import sign_up
from tests.test_sync_api import client, squad_id  # noqa: F401
from tests.test_territories import route, square

METRES = 1 / 111_194.93


def _way(*legs: tuple[float, float]) -> list[RoutePoint]:
    """Go north for each (seconds, metres per second), with a point every 5 seconds."""
    points: list[RoutePoint] = [(77.0, 0.0, 0.0)]
    for seconds, speed in legs:
        for _ in range(int(seconds / 5)):
            lon, lat, time = points[-1]
            points.append((lon, lat + 5 * speed * METRES, time + 5))
    return points


def _part(kind: str, start: float, end: float, **more: float) -> dict[str, Any]:
    return {"kind": kind, "start": start, "end": end, **more}


# A walk, 4 floors of stairs, a run, a ride by bike and one by bus.
ROUTE = _way((100, 1.4), (40, 0), (100, 3), (200, 6), (100, 15))
PARTS = [
    _part("walk", 0, 100),
    _part("stairs", 100, 140, climbed_meters=12.1),
    _part("run", 140, 240),
    _part("cycle", 240, 440, climbed_meters=8, descended_meters=3),
    _part("vehicle", 440, 540),
]
CLIMBS = [{"kind": "stairs", "points": [[100, 0], [120, 6], [140, 12.1]]}]


def _outing(squad: str, **overrides: object) -> dict[str, object]:
    return {
        "event_id": str(uuid.uuid4()),
        "squad_id": squad,
        "duration_seconds": 540,
        "occurred_at": "2026-12-20T10:00:00Z",
        "route": ROUTE,
        "parts": PARTS,
        "climbs": CLIMBS,
        **overrides,
    }


def _sync(client: TestClient, *workouts: object) -> list[dict[str, Any]]:  # noqa: F811
    response = client.post(
        "/api/v1/activities/sync", json={"activities": list(workouts)}
    )
    assert response.status_code == 200, response.text
    results: list[dict[str, Any]] = response.json()["results"]
    return results


def test_each_part_counts_by_its_own_rule(
    client: TestClient,  # noqa: F811
    squad_id: str,  # noqa: F811
    sqlite_session_factory: sessionmaker[Session],
) -> None:
    outing = _outing(squad_id)
    [result] = _sync(client, outing)
    [again] = _sync(client, outing)

    # 140 m walked, 300 m run and 1200 m by bike; the bus does not count.
    assert result["distance_meters"] == pytest.approx(1640, abs=1)
    # 14 + 30 + 40 by distance, and 4 floors of 5.
    assert result["xp_earned"] == 104
    assert again == result

    [record] = client.get("/api/v1/activities").json()
    assert record["activity_type"] == "CYCLING"
    assert record["floors_climbed"] is None
    assert [part["kind"] for part in record["parts"]] == [p["kind"] for p in PARTS]
    distances = [part["distance_meters"] for part in record["parts"]]
    assert distances == pytest.approx([140, 0, 300, 1200, 1500], abs=1)
    assert record["parts"][3]["climbed_meters"] == 8

    saved = client.get(f"/api/v1/activities/{outing['event_id']}/route").json()
    assert saved["climbs"] == CLIMBS
    assert len(saved["points"]) == len(ROUTE)

    # The scoring service knows nothing of parts, so its contract stays the same.
    with sqlite_session_factory() as db:
        [event] = db.scalars(select(OutboxEvent)).all()
    assert event.payload["activity_type"] == "CYCLING"
    assert event.payload["xp_earned"] == 104
    assert not {"parts", "climbs"} & set(event.payload)


def test_stairs_indoors_need_no_route(client: TestClient, squad_id: str) -> None:  # noqa: F811
    outing = _outing(
        squad_id, parts=[_part("stairs", 0, 40, climbed_meters=12)], route=None
    )
    [result] = _sync(client, outing)
    assert (result["distance_meters"], result["xp_earned"]) == (0, 20)
    path = f"/api/v1/activities/{outing['event_id']}/route"
    assert client.get(path).json() == {"points": [], "pauses": [], "climbs": CLIMBS}
    assert client.get(path, headers=sign_up(client)).status_code == 404

    nothing = _outing(squad_id, parts=[], climbs=[], route=None)
    [result] = _sync(client, nothing)
    assert (result["status"], result["xp_earned"]) == ("accepted", 0)
    path = f"/api/v1/activities/{nothing['event_id']}/route"
    assert client.get(path).status_code == 404


@pytest.mark.parametrize(
    "overrides",
    [
        {"activity_type": "RUN"},
        {"parts": None},
        {"distance_meters": 5},
        {"floors_climbed": 3},
        {"parts": [_part("swim", 0, 10)]},
        {"parts": [_part("walk", 10, 0)]},
        {"parts": [_part("walk", 0, 10), _part("run", 5, 20)]},
        {"parts": [_part("stairs", 0, 10, climbed_meters=-1)]},
        {"climbs": [{"kind": "stairs", "points": []}]},
        {"parts": None, "activity_type": "RUN"},
    ],
)
def test_parts_that_make_no_sense_are_rejected(
    client: TestClient,  # noqa: F811
    squad_id: str,  # noqa: F811
    overrides: dict[str, object],
) -> None:
    [result] = _sync(client, _outing(squad_id, **overrides))
    assert (result["status"], result["reason"]) == ("rejected", "invalid")


def test_only_loops_under_own_power_claim_areas(
    client: TestClient,  # noqa: F811
    squad_id: str,  # noqa: F811
    sqlite_session_factory: sessionmaker[Session],
) -> None:
    loop = route(*square(1500))
    end = loop[-1][2]
    by = {
        kind: _outing(
            squad_id,
            route=loop,
            duration_seconds=int(end) + 1,
            parts=[_part(kind, 0, end)],
            climbs=[],
        )
        for kind in ("vehicle", "cycle")
    }

    def claimed() -> int:
        with sqlite_session_factory() as db:
            events = db.scalars(select(OutboxEvent)).all()
        return sum(event.event_type == "territory.claimed" for event in events)

    [result] = _sync(client, by["vehicle"])
    assert (result["status"], result["distance_meters"]) == ("accepted", 0)
    assert claimed() == 0
    _sync(client, by["cycle"])
    assert claimed() > 0


def _parts(*parts: dict[str, Any]) -> list[ActivityPart]:
    return [ActivityPart.model_validate(part) for part in parts]


def test_gps_jumps_pauses_and_gaps_are_measured_as_in_the_app() -> None:
    way = _way((60, 1.4))
    jump = [*way[:5], (77.0, 1.0, 22.0), *way[5:]]
    walk = _parts(_part("walk", 0, 60))
    assert measure_parts(walk, jump)[1] == pytest.approx(84, abs=0.2)
    assert measure_parts(walk, way, [20])[1] == pytest.approx(77, abs=0.2)
    # Where the phone could not tell, the way counts at walking speed only.
    late = _parts(_part("walk", 30, 60))
    [part], total = measure_parts(late, way)
    assert (part.distance_meters, total) == pytest.approx((42, 84), abs=0.2)
    assert measure_parts([], _way((60, 12)))[1] == 0
    assert measure_parts([], []) == ([], 0)


def test_xp_of_many_short_parts_and_impossible_stairs() -> None:
    def part(kind: str, seconds: float, metres: float, up: float = 0) -> MeasuredPart:
        return MeasuredPart(
            kind=PartKind(kind),
            start=0,
            end=seconds,
            distance_meters=metres,
            climbed_meters=up,
        )

    assert calculate_parts_xp([part("walk", 5, 7)] * 10) == 7
    assert calculate_parts_xp([part("cycle", 5, 10)] * 3) == 1
    assert calculate_parts_xp([part("stairs", 9, 0, up=300)]) == 15
    assert calculate_parts_xp([part("lift", 9, 0, up=30)]) == 0
    assert main_type([]) is ActivityType.WALK
    assert main_type([part("run", 9, 0), part("stairs", 99, 0)]) is ActivityType.RUN
