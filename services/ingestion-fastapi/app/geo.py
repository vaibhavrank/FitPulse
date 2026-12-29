"""Distance along a recorded GPS route."""

from bisect import bisect_left
from collections.abc import Sequence
from itertools import pairwise
from math import asin, cos, radians, sin, sqrt

from app.schemas import RoutePoint

EARTH_RADIUS_METERS = 6_371_000


def distance_between(a: RoutePoint, b: RoutePoint) -> float:
    """Great-circle distance in metres (haversine formula)."""
    lon_a, lat_a, lon_b, lat_b = map(radians, (a[0], a[1], b[0], b[1]))
    h = (
        sin((lat_b - lat_a) / 2) ** 2
        + cos(lat_a) * cos(lat_b) * sin((lon_b - lon_a) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_METERS * asin(min(1.0, sqrt(h)))


def reachable_points(
    route: Sequence[RoutePoint], max_speed: float
) -> list[RoutePoint]:
    """Drop GPS jumps: points that need more than max_speed (m/s) to reach."""
    points = [route[0]]
    for point in route[1:]:
        step = distance_between(points[-1], point)
        if step <= max_speed * (point[2] - points[-1][2]):
            points.append(point)
    return points


def split_at_pauses(
    route: Sequence[RoutePoint], pauses: Sequence[float]
) -> list[list[RoutePoint]]:
    """Return the parts of a route that were recorded without a pause.

    The clock stands still during a pause, so each pause is one moment in seconds since
    the start. A point at that moment was recorded before the pause.
    """
    parts: dict[int, list[RoutePoint]] = {}
    ordered = sorted(pauses)
    for point in route:
        parts.setdefault(bisect_left(ordered, point[2]), []).append(point)
    return list(parts.values())


def route_distance(
    route: Sequence[RoutePoint], max_speed: float, pauses: Sequence[float] = ()
) -> float:
    """Return a route's length in metres, to the nearest 10 cm.

    GPS jumps are skipped, so one bad reading does not add kilometres. The way from
    where the user paused to where they resumed does not count either.
    """
    return round(
        sum(
            distance_between(a, b)
            for part in split_at_pauses(route, pauses)
            for a, b in pairwise(reachable_points(part, max_speed))
        ),
        1,
    )
