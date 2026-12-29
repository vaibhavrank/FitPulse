"""Server-side XP rules for submitted activities."""

from app.schemas import ActivityType

METERS_PER_XP = {
    ActivityType.RUN: 10,
    ActivityType.WALK: 10,
    ActivityType.CYCLING: 30,
}
HIIT_SECONDS_PER_XP = 6
XP_PER_FLOOR = 5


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


def floors_from_xp(activity_type: ActivityType, xp_earned: int) -> int | None:
    """Return the floors of a stored stair climb; only its XP is stored."""
    if activity_type is not ActivityType.STAIRS:
        return None
    return xp_earned // XP_PER_FLOOR
