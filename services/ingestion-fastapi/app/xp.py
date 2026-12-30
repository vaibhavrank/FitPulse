"""Server-side XP rules for submitted activities."""

from collections.abc import Sequence
from math import floor

from app.schemas import (
    MIN_SECONDS_PER_FLOOR,
    ActivityType,
    MeasuredPart,
    PartKind,
)

METERS_PER_XP = {
    ActivityType.RUN: 10,
    ActivityType.WALK: 10,
    ActivityType.CYCLING: 30,
}
HIIT_SECONDS_PER_XP = 6
XP_PER_FLOOR = 5
METERS_PER_FLOOR = 3
# Counts a floor slightly early, because floors differ in height. The app does so too.
EARLY = 0.2

PART_METERS_PER_XP = {PartKind.WALK: 10, PartKind.RUN: 10, PartKind.CYCLE: 30}


def calculate_xp(
    activity_type: ActivityType,
    distance_meters: float,
    duration_seconds: int,
    floors_climbed: int | None = None,
) -> int:
    """Return base XP: by distance, by time for HIIT, or by floors for stairs."""
    if activity_type is ActivityType.STAIRS:
        return (floors_climbed or 0) * XP_PER_FLOOR
    if activity_type is ActivityType.HIIT:
        return duration_seconds // HIIT_SECONDS_PER_XP
    return int(distance_meters // METERS_PER_XP[activity_type])


def calculate_parts_xp(parts: Sequence[MeasuredPart]) -> int:
    """Return base XP for a workout of several activities, each by its own rule.

    Stairs count by floors climbed. Vehicles, lifts and standing still earn nothing.
    Fractions are added up first, so that many short parts lose nothing.
    """
    by_distance = sum(
        part.distance_meters / PART_METERS_PER_XP[part.kind]
        for part in parts
        if part.kind in PART_METERS_PER_XP
    )
    floors = sum(
        min(
            floor(part.climbed_meters / METERS_PER_FLOOR + EARLY),
            floor((part.end - part.start) / MIN_SECONDS_PER_FLOOR),
        )
        for part in parts
        if part.kind is PartKind.STAIRS
    )
    # Rounded first: sums such as 0.1 + 0.2 can end just below a whole number.
    return floor(round(by_distance, 6)) + floors * XP_PER_FLOOR


def floors_from_xp(activity_type: ActivityType, xp_earned: int) -> int | None:
    """Return the floors of a stored stair climb; only its XP is stored."""
    if activity_type is not ActivityType.STAIRS:
        return None
    return xp_earned // XP_PER_FLOOR
