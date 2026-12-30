"""Measures the activities within one workout."""

from bisect import bisect_left
from collections.abc import Sequence
from itertools import pairwise

from app.geo import distance_between
from app.schemas import ActivityPart, ActivityType, MeasuredPart, PartKind, RoutePoint

# Metres per second that nobody exceeds, so that GPS jumps do not count. In the other
# kinds the user stays at one place, and what GPS says there is error.
_MAX_SPEED = {
    PartKind.WALK: 4.0,
    PartKind.RUN: 10.0,
    PartKind.CYCLE: 25.0,
    PartKind.VEHICLE: 70.0,
}
# Where the phone could not tell what the user did, they are taken to have walked.
_UNKNOWN = PartKind.WALK
_TYPES = {
    PartKind.WALK: ActivityType.WALK,
    PartKind.RUN: ActivityType.RUN,
    PartKind.CYCLE: ActivityType.CYCLING,
}


def _part_at(
    parts: Sequence[ActivityPart], starts: Sequence[float], time: float
) -> int:
    """Return the index of the part that reaches a time, or -1 between parts.

    At the moment of a change, the way there belongs to the part before.
    """
    index = bisect_left(starts, time) - 1
    return index if index >= 0 and time <= parts[index].end else -1


def measure_parts(
    parts: Sequence[ActivityPart],
    route: Sequence[RoutePoint],
    pauses: Sequence[float] = (),
) -> tuple[list[MeasuredPart], float]:
    """Return the parts with their distances, and the distance without vehicles.

    The way between parts goes to neither, but counts as walked, which has the lowest
    limit. The app measures in the same way (src/detect/measure.ts).
    """
    starts = [part.start for part in parts]
    metres = [0.0] * len(parts)
    between = 0.0
    ordered = sorted(pauses)
    reached = route[0] if route else None
    for before, point in pairwise(route):
        assert reached is not None
        index = _part_at(parts, starts, point[2])
        max_speed = _MAX_SPEED.get(parts[index].kind if index >= 0 else _UNKNOWN)
        paused = bisect_left(ordered, before[2]) < bisect_left(ordered, point[2])
        if paused or max_speed is None:
            reached = point
            continue
        step = distance_between(reached, point)
        if step > max_speed * (point[2] - reached[2]):
            continue
        reached = point
        if index >= 0:
            metres[index] += step
        else:
            between += step
    measured = [
        MeasuredPart(**part.model_dump(), distance_meters=round(distance, 1))
        for part, distance in zip(parts, metres, strict=True)
    ]
    own = sum(
        distance
        for part, distance in zip(parts, metres, strict=True)
        if part.kind is not PartKind.VEHICLE
    )
    return measured, round(own + between, 1)


def main_type(parts: Sequence[ActivityPart]) -> ActivityType:
    """Return the type that lasted longest, for the event and for old apps."""
    seconds = dict.fromkeys(_TYPES, 0.0)
    for part in parts:
        if part.kind in seconds:
            seconds[part.kind] += part.end - part.start
    return _TYPES[max(seconds, key=lambda kind: seconds[kind])]


def own_way(
    route: Sequence[RoutePoint],
    parts: Sequence[ActivityPart],
    pauses: Sequence[float],
) -> tuple[list[RoutePoint], list[float]]:
    """Leave out what was covered in a vehicle, as if the user had paused there."""
    rides = [part for part in parts if part.kind is PartKind.VEHICLE]
    kept = [
        point
        for point in route
        if not any(ride.start < point[2] < ride.end for ride in rides)
    ]
    return kept, [*pauses, *(ride.start for ride in rides)]
