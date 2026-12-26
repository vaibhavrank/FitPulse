"""Distance along a recorded GPS route."""

from collections.abc import Sequence
from math import asin, cos, radians, sin, sqrt

from app.schemas import RoutePoint

EARTH_RADIUS_METERS = 6_371_000


def _distance_between(a: RoutePoint, b: RoutePoint) -> float:
    """Great-circle distance in metres (haversine formula)."""
    lon_a, lat_a, lon_b, lat_b = map(radians, (a[0], a[1], b[0], b[1]))
    h = (
        sin((lat_b - lat_a) / 2) ** 2
        + cos(lat_a) * cos(lat_b) * sin((lon_b - lon_a) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_METERS * asin(min(1.0, sqrt(h)))


def route_distance(route: Sequence[RoutePoint], max_speed: float) -> float:
    """Return a route's length in metres, to the nearest 10 cm.

    Points that would need more than max_speed (m/s) to reach are GPS jumps and are
    skipped, so one bad reading does not add kilometres.
    """
    total = 0.0
    previous = route[0]
    for point in route[1:]:
        step = _distance_between(previous, point)
        if step <= max_speed * (point[2] - previous[2]):
            total += step
            previous = point
    return round(total, 1)
