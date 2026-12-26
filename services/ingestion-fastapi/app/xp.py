"""Server-side XP rules for submitted activities."""

from app.schemas import ActivityType

METERS_PER_XP = {
    ActivityType.RUN: 10,
    ActivityType.WALK: 10,
    ActivityType.CYCLING: 30,
}
HIIT_SECONDS_PER_XP = 6


def calculate_xp(
    activity_type: ActivityType, distance_meters: float, duration_seconds: int
) -> int:
    """Return base XP: by distance, or by time for stationary HIIT workouts."""
    if activity_type is ActivityType.HIIT:
        return duration_seconds // HIIT_SECONDS_PER_XP
    return int(distance_meters // METERS_PER_XP[activity_type])
