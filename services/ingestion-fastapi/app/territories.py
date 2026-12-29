"""Finds the map areas that a GPS route has enclosed.

The map is divided into H3 hexagons of about 0.1 square kilometres. A route claims the
hexagons whose centre lies inside a loop that it closed.
"""

from collections import defaultdict
from collections.abc import Iterator, Sequence
from itertools import pairwise
from math import ceil, cos, hypot, radians

import h3

from app.geo import (
    EARTH_RADIUS_METERS,
    distance_between,
    reachable_points,
    route_distance,
    split_at_pauses,
)
from app.schemas import RoutePoint

H3_RESOLUTION = 9
# A loop is closed when the route comes back this close to an earlier point.
CLOSING_DISTANCE_METERS = 25.0
# Shorter returns are pauses and GPS noise, not loops.
MIN_LOOP_LENGTH_METERS = 200.0
# Smaller loops, such as both sides of one street, claim nothing.
MIN_LOOP_AREA_SQUARE_METERS = 10_000.0
# Limits on what one workout can claim and on the work needed to find it.
MAX_TERRITORIES = 500
MAX_ROUTE_LENGTH_METERS = 200_000.0
_STEP_METERS = 15.0

# East and north of the start in metres, and seconds since the start.
_Position = tuple[float, float, float]


def claimed_cells(
    route: Sequence[RoutePoint], max_speed: float, pauses: Sequence[float] = ()
) -> dict[str, float]:
    """Return the H3 cells enclosed by the route's loops.

    Each cell maps to the time its last loop was closed, in seconds since the start.
    A loop can include a pause only if the user resumed where they had paused.
    """
    if route_distance(route, max_speed, pauses) > MAX_ROUTE_LENGTH_METERS:
        return {}
    parts: list[list[RoutePoint]] = []
    for part in split_at_pauses(route, pauses):
        gap = distance_between(parts[-1][-1], part[0]) if parts else None
        if gap is not None and gap <= CLOSING_DISTANCE_METERS:
            parts[-1].extend(part)
        else:
            parts.append(part)

    claims: dict[str, float] = {}
    for part in parts:
        _claim_loops(part, max_speed, claims)
    return claims


def _claim_loops(
    route: Sequence[RoutePoint], max_speed: float, claims: dict[str, float]
) -> None:
    """Add the cells enclosed by the loops of a route without breaks."""
    origin_lon, origin_lat, _ = route[0]
    meters_per_degree = radians(1) * EARTH_RADIUS_METERS
    # At the poles all longitudes meet, so avoid dividing by zero there.
    east_scale = meters_per_degree * max(cos(radians(origin_lat)), 1e-6)

    def to_meters(point: RoutePoint) -> _Position:
        # Measure across the 180th meridian, not around the world.
        lon = (point[0] - origin_lon + 180) % 360 - 180
        return lon * east_scale, (point[1] - origin_lat) * meters_per_degree, point[2]

    def to_lat_lng(east: float, north: float) -> tuple[float, float]:
        lon = (east / east_scale + origin_lon + 180) % 360 - 180
        return north / meters_per_degree + origin_lat, lon

    positions = [to_meters(point) for point in reachable_points(route, max_speed)]
    for loop in _closed_loops(positions):
        # The shoelace formula gives the area and the centre.
        area = east = north = 0.0
        for a, b in pairwise([*loop, loop[0]]):
            cross = a[0] * b[1] - b[0] * a[1]
            area += cross / 2
            east += (a[0] + b[0]) * cross / 6
            north += (a[1] + b[1]) * cross / 6
        if abs(area) < MIN_LOOP_AREA_SQUARE_METERS:
            continue
        shape = h3.LatLngPoly([to_lat_lng(p[0], p[1]) for p in loop])
        cells = set(h3.h3shape_to_cells(shape, H3_RESOLUTION))
        # A loop can fit between the centres; it then claims the cell it is in.
        cells = cells or {
            h3.latlng_to_cell(*to_lat_lng(east / area, north / area), H3_RESOLUTION)
        }
        if len(claims.keys() | cells) <= MAX_TERRITORIES:
            claims.update(dict.fromkeys(cells, loop[-1][2]))


def cell_boundary(cell: str) -> list[tuple[float, float]]:
    """Return a cell's outline as a closed ring of longitude and latitude."""
    ring = [(round(lon, 6), round(lat, 6)) for lat, lon in h3.cell_to_boundary(cell)]
    return [*ring, ring[0]]


def _closed_loops(positions: Sequence[_Position]) -> Iterator[list[_Position]]:
    """Yield each loop as it is closed, then continue as if it had not been run.

    Removing finished loops lets a larger loop around them still be found, and makes a
    second lap a loop of its own.
    """
    path: list[_Position] = []
    travelled: list[float] = []
    # Positions in the path by grid square, so that only nearby ones are compared.
    nearby: defaultdict[tuple[int, int], list[int]] = defaultdict(list)

    def square(position: _Position) -> tuple[int, int]:
        return (
            int(position[0] // CLOSING_DISTANCE_METERS),
            int(position[1] // CLOSING_DISTANCE_METERS),
        )

    def append(position: _Position) -> None:
        step = (
            hypot(position[0] - path[-1][0], position[1] - path[-1][1]) if path else 0.0
        )
        travelled.append(travelled[-1] + step if travelled else 0.0)
        nearby[square(position)].append(len(path))
        path.append(position)

    for position in _evenly_spaced(positions):
        append(position)
        column, row = square(position)
        start = min(
            (
                index
                for x in (column - 1, column, column + 1)
                for y in (row - 1, row, row + 1)
                for index in nearby.get((x, y), ())
                if travelled[-1] - travelled[index] >= MIN_LOOP_LENGTH_METERS
                and hypot(position[0] - path[index][0], position[1] - path[index][1])
                <= CLOSING_DISTANCE_METERS
            ),
            default=None,
        )
        if start is None:
            continue
        yield path[start:]
        while len(path) > start + 1:
            nearby[square(path.pop())].pop()
            travelled.pop()
        append(position)


def _evenly_spaced(positions: Sequence[_Position]) -> Iterator[_Position]:
    """Yield positions about one step apart, filling gaps and skipping crowded ones."""
    last = positions[0]
    yield last
    for position in positions[1:]:
        distance = hypot(position[0] - last[0], position[1] - last[1])
        if distance < _STEP_METERS / 2:
            continue
        steps = ceil(distance / _STEP_METERS)
        for i in range(1, steps + 1):
            share = i / steps
            yield (
                last[0] + (position[0] - last[0]) * share,
                last[1] + (position[1] - last[1]) * share,
                last[2] + (position[2] - last[2]) * share,
            )
        last = position
