"""Finding the map areas that a route encloses."""

from itertools import pairwise
from math import hypot

import h3
import pytest

from app.schemas import RoutePoint
from app.territories import MAX_TERRITORIES, cell_boundary, claimed_cells

METERS_PER_DEGREE = 111_195


def route(
    *corners: tuple[float, float],
    origin: tuple[float, float] = (0.0, 0.0),
    spacing: float = 30,
) -> list[RoutePoint]:
    """Walk between corners given in metres east and north, at 5 m/s."""
    points: list[RoutePoint] = []
    seconds = 0.0
    for a, b in pairwise(corners):
        length = hypot(b[0] - a[0], b[1] - a[1])
        steps = max(1, round(length / spacing))
        for i in range(0 if not points else 1, steps + 1):
            east = a[0] + (b[0] - a[0]) * i / steps
            north = a[1] + (b[1] - a[1]) * i / steps
            lon = (origin[0] + east / METERS_PER_DEGREE + 180) % 360 - 180
            points.append(
                (
                    lon,
                    origin[1] + north / METERS_PER_DEGREE,
                    seconds + i * length / steps / 5,
                )
            )
        seconds += length / 5
    return points


def square(size: float, east: float = 0) -> list[tuple[float, float]]:
    return [(east, 0), (east + size, 0), (east + size, size), (east, size), (east, 0)]


def cells(points: list[RoutePoint]) -> set[str]:
    return set(claimed_cells(points, max_speed=10))


def test_a_loop_claims_the_cells_centred_inside_it() -> None:
    claims = claimed_cells(route(*square(1500)), max_speed=10)
    inside = {
        cell
        for cell in h3.grid_disk(h3.latlng_to_cell(0.0067, 0.0067, 9), 10)
        if all(0 < d * METERS_PER_DEGREE < 1500 for d in h3.cell_to_latlng(cell))
    }
    assert len(inside) > 10
    assert claims.keys() == inside
    # The loop closes when the route is back within 25 m of its start.
    assert all(1190 < closed_at <= 1200 for closed_at in claims.values())


@pytest.mark.parametrize(
    "corners",
    [
        [(0, 0), (3000, 0)],
        [(0, 0), (3000, 0), (3000, 15), (0, 15)],
        [(0, 0), (1500, 0), (1500, 1500), (0, 1500), (0, 60)],
        square(70),
    ],
    ids=["straight", "out and back", "not closed", "tiny"],
)
def test_routes_that_enclose_nothing(corners: list[tuple[float, float]]) -> None:
    assert cells(route(*corners)) == set()


def test_a_small_loop_claims_the_cell_it_is_in() -> None:
    assert cells(route(*square(120))) == {h3.latlng_to_cell(0.00054, 0.00054, 9)}


def test_a_detour_or_an_inner_loop_does_not_hide_the_large_loop() -> None:
    plain = cells(route(*square(1500)))
    detour = [(0, 0), (700, 0), (700, -600), (700, 0), *square(1500)[1:]]
    assert cells(route(*detour)) == plain
    inner = [(0, 0), (700, 0), (700, -300), (900, -300), (900, 0), (700, 0)]
    assert cells(route(*inner, *square(1500)[1:])) >= plain


def test_approach_path_and_second_lap() -> None:
    start = (-900.0, 0.0)
    once = claimed_cells(route(start, *square(1500)), max_speed=10)
    assert once.keys() == cells(route(*square(1500)))
    twice = claimed_cells(route(start, *square(1500), *square(1500)[1:]), max_speed=10)
    assert twice.keys() == once.keys()
    assert min(twice.values()) > max(once.values())


def test_a_loop_across_the_180th_meridian() -> None:
    claims = cells(route(*square(1500), origin=(179.995, 0)))
    longitudes = [h3.cell_to_latlng(cell)[1] for cell in claims]
    assert 10 < len(claims) < 30
    assert min(longitudes) < -179 and max(longitudes) > 179


def test_oversized_claims_are_ignored() -> None:
    assert cells(route(*square(9_000), spacing=50)) == set()
    assert 0 < len(cells(route(*square(5_500), spacing=50))) <= MAX_TERRITORIES


def test_cell_boundary_is_a_closed_longitude_latitude_ring() -> None:
    ring = cell_boundary(h3.latlng_to_cell(12.97, 77.59, 9))
    assert ring[0] == ring[-1]
    assert all(77 < lon < 78 and 12 < lat < 13.5 for lon, lat in ring)


def test_a_loop_with_a_pause_counts_only_if_resumed_at_the_same_place() -> None:
    points = route(*square(1500), spacing=20)
    middle = len(points) // 2
    paused_at = points[middle][2]
    assert claimed_cells(points, 10, [paused_at]).keys() == cells(points)
    # Resumed 300 m further on, after moving while paused.
    moved = [*points[: middle + 1], *points[middle + 15 :]]
    assert claimed_cells(moved, 10)
    assert claimed_cells(moved, 10, [paused_at]) == {}


def test_a_loop_after_a_pause_still_counts() -> None:
    before = route((9000, 0), (9300, 0))
    paused_at = before[-1][2]
    after = [(lon, lat, t + paused_at + 1) for lon, lat, t in route(*square(1500))]
    assert claimed_cells([*before, *after], 10, [paused_at]).keys() == cells(after)
