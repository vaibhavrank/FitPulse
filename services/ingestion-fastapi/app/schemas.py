"""Pydantic v2 request, response, and domain event schemas."""

import uuid
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from itertools import pairwise
from typing import Annotated, Literal

from pydantic import (
    UUID4,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    SkipValidation,
    StringConstraints,
    field_validator,
    model_validator,
)


class ActivityType(StrEnum):
    """Supported physical activity categories from the event contract."""

    RUN = "RUN"
    WALK = "WALK"
    CYCLING = "CYCLING"
    HIIT = "HIIT"
    STAIRS = "STAIRS"


MAX_DURATION_SECONDS = 24 * 60 * 60
# Average speeds in metres per second that no genuine workout exceeds.
MAX_AVERAGE_SPEED = {
    ActivityType.RUN: 10.0,
    ActivityType.WALK: 4.0,
    ActivityType.CYCLING: 25.0,
    ActivityType.HIIT: 10.0,
    # Stairs count floors; covering ground is what the other types are for.
    ActivityType.STAIRS: 0.0,
}
# Tower-running records are about 7 seconds a floor over a whole building.
MIN_SECONDS_PER_FLOOR = 3
# How far a phone's clock may run ahead of the server's.
MAX_CLOCK_SKEW = timedelta(minutes=5)


class ActivityCompleteRequest(BaseModel):
    """Inbound payload for completing a single physical activity."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    # Client-generated idempotency key: reuse the same value when retrying.
    event_id: UUID4 | None = None
    squad_id: uuid.UUID
    activity_type: ActivityType
    distance_meters: float = Field(ge=0.0)
    duration_seconds: int = Field(ge=1, le=MAX_DURATION_SECONDS)
    occurred_at: AwareDatetime
    floors_climbed: int | None = Field(default=None, ge=0)

    @field_validator("occurred_at")
    @classmethod
    def normalize_occurred_at_to_utc(cls, value: datetime) -> datetime:
        """Normalize client timestamps to UTC and reject ones in the future."""
        if value > datetime.now(UTC) + MAX_CLOCK_SKEW:
            raise ValueError("occurred_at must not be in the future")
        return value.astimezone(UTC)

    @model_validator(mode="after")
    def reject_impossible_speed(self) -> "ActivityCompleteRequest":
        """Reject distances that nobody could cover in the given time."""
        limit = MAX_AVERAGE_SPEED[self.activity_type] * self.duration_seconds
        if self.distance_meters > limit:
            raise ValueError("distance_meters is too far for duration_seconds")
        return self

    @model_validator(mode="after")
    def check_floors(self) -> "ActivityCompleteRequest":
        """Require a believable number of floors for stairs, and only for stairs."""
        if (self.activity_type is ActivityType.STAIRS) != (
            self.floors_climbed is not None
        ):
            raise ValueError("send floors_climbed for STAIRS and for no other type")
        if (self.floors_climbed or 0) * MIN_SECONDS_PER_FLOOR > self.duration_seconds:
            raise ValueError("floors_climbed is too many for duration_seconds")
        return self


# Longitude, latitude, seconds since the start. Same axis order as GeoJSON.
RoutePoint = tuple[
    Annotated[float, Field(ge=-180, le=180)],
    Annotated[float, Field(ge=-90, le=90)],
    Annotated[float, Field(ge=0, le=MAX_DURATION_SECONDS)],
]


class PartKind(StrEnum):
    """What a user did in one part of a workout, as the phone worked it out."""

    STILL = "still"
    WALK = "walk"
    RUN = "run"
    CYCLE = "cycle"
    VEHICLE = "vehicle"
    STAIRS = "stairs"
    LIFT = "lift"


WorkoutSeconds = Annotated[float, Field(ge=0, le=MAX_DURATION_SECONDS)]
# Nobody climbs more than this in a day; Mount Everest is lower.
HeightChange = Annotated[float, Field(ge=0, le=10_000)]


class ActivityPart(BaseModel):
    """One activity within a workout, in seconds since its start without pauses."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    kind: PartKind
    start: WorkoutSeconds
    end: WorkoutSeconds
    climbed_meters: HeightChange = 0.0
    descended_meters: HeightChange = 0.0


class MeasuredPart(ActivityPart):
    """Part with the distance that the server measured."""

    distance_meters: float


class Climb(BaseModel):
    """Stairs or a lift: heights in metres by seconds since the start."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    kind: Literal["stairs", "lift"]
    points: list[
        tuple[WorkoutSeconds, Annotated[float, Field(ge=-10_000, le=10_000)]]
    ] = Field(min_length=1, max_length=20_000)


class SyncedActivity(BaseModel):
    """Workout finished offline.

    It is either of one type, with a GPS route or a distance, or has parts of any kind.
    """

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    # Required here: a phone cannot retry a batch safely without it.
    event_id: UUID4
    squad_id: uuid.UUID
    activity_type: ActivityType | None = None
    duration_seconds: int
    occurred_at: AwareDatetime
    distance_meters: float | None = None
    route: list[RoutePoint] | None = Field(
        default=None, min_length=2, max_length=20_000
    )
    # When the user paused, in the seconds of the route, which leave out paused time.
    pauses: list[Annotated[float, Field(ge=0, le=MAX_DURATION_SECONDS)]] = Field(
        default_factory=list, max_length=1000
    )
    floors_climbed: int | None = None
    # Empty if the phone could not tell what the user did.
    parts: list[ActivityPart] | None = Field(default=None, max_length=5000)
    climbs: list[Climb] = Field(default_factory=list, max_length=1000)

    @model_validator(mode="after")
    def check_parts(self) -> "SyncedActivity":
        """Require either a type or parts, and parts that follow each other."""
        if (self.activity_type is None) == (self.parts is None):
            raise ValueError("send either activity_type or parts")
        if self.parts is None:
            if self.climbs:
                raise ValueError("send climbs only with parts")
            return self
        if self.distance_meters is not None or self.floors_climbed is not None:
            raise ValueError("the server measures a workout with parts")
        if any(part.end < part.start for part in self.parts) or any(
            b.start < a.end for a, b in pairwise(self.parts)
        ):
            raise ValueError("parts must be in time order and not overlap")
        return self

    @model_validator(mode="after")
    def check_route(self) -> "SyncedActivity":
        """Require one source of distance and points in the order recorded."""
        if self.parts is None and (self.route is None) == (
            self.distance_meters is None
        ):
            raise ValueError("send either route or distance_meters")
        if self.route and any(b[2] < a[2] for a, b in pairwise(self.route)):
            raise ValueError("route points must be in time order")
        return self


class ActivitySyncRequest(BaseModel):
    """Batch of workouts; each is validated and stored on its own."""

    model_config = ConfigDict(extra="forbid")

    # Not validated here, where one bad workout would fail the whole batch.
    activities: list[Annotated[SyncedActivity, SkipValidation]] = Field(
        min_length=1, max_length=50
    )


class ActivitySyncResult(BaseModel):
    """Outcome of one workout, in the order sent.

    The phone can delete accepted and rejected workouts: sending a rejected one again
    gives the same answer, except not_a_member once the user has joined the squad.
    """

    event_id: uuid.UUID | None = Field(description="Null when it was unreadable.")
    status: Literal["accepted", "rejected"]
    distance_meters: float | None = None
    xp_earned: int | None = None
    reason: Literal["invalid", "not_a_member", "event_id_conflict"] | None = None
    detail: str | None = None


class ActivitySyncResponse(BaseModel):
    """One result for each workout sent."""

    results: list[ActivitySyncResult]


class ActivityRecord(BaseModel):
    """Stored activity, for showing a user their own history."""

    event_id: uuid.UUID
    squad_id: uuid.UUID
    activity_type: ActivityType
    distance_meters: float
    duration_seconds: int
    xp_earned: int
    occurred_at: AwareDatetime
    floors_climbed: int | None = Field(description="Null except for stairs.")
    parts: list[MeasuredPart] | None = Field(
        description="Null for a workout of one type."
    )


class ActivityRouteResponse(BaseModel):
    """Recorded route of an activity, for replaying it."""

    points: list[RoutePoint] = Field(description="Empty without a GPS signal.")
    pauses: list[float] = Field(description="Seconds since the start, as in points.")
    climbs: list[Climb] = Field(description="Stairs and lifts.")


class GoalType(StrEnum):
    """What a squad challenge counts."""

    DISTANCE = "DISTANCE"
    XP = "XP"
    ACTIVITIES = "ACTIVITIES"


class ActivityCompletedEvent(BaseModel):
    """Canonical ActivityCompletedEvent v1.0.0 matching the JSON Schema contract."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    event_id: uuid.UUID
    schema_version: Literal["1.0.0"] = "1.0.0"
    occurred_at: AwareDatetime
    user_id: uuid.UUID
    squad_id: uuid.UUID
    activity_type: ActivityType
    distance_meters: float = Field(ge=0.0)
    duration_seconds: int = Field(ge=1)
    xp_earned: int = Field(ge=0)

    @field_validator("occurred_at")
    @classmethod
    def normalize_occurred_at_to_utc(cls, value: datetime) -> datetime:
        """Ensure serialized event timestamps are normalized to UTC."""
        return value.astimezone(UTC)

    @classmethod
    def from_request(
        cls,
        request: ActivityCompleteRequest,
        *,
        user_id: uuid.UUID,
        xp_earned: int,
        event_id: uuid.UUID | None = None,
    ) -> "ActivityCompletedEvent":
        """Build an event from a request and the server's own user ID and XP."""
        return cls(
            event_id=event_id or uuid.uuid4(),
            occurred_at=request.occurred_at,
            user_id=user_id,
            squad_id=request.squad_id,
            activity_type=request.activity_type,
            distance_meters=request.distance_meters,
            duration_seconds=request.duration_seconds,
            xp_earned=xp_earned,
        )


class TerritoryClaimedEvent(BaseModel):
    """TerritoryClaimedEvent v1.0.0 matching the JSON Schema contract."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    event_id: uuid.UUID = Field(default_factory=uuid.uuid4)
    schema_version: Literal["1.0.0"] = "1.0.0"
    occurred_at: AwareDatetime
    user_id: uuid.UUID
    squad_id: uuid.UUID
    territory_id: str = Field(min_length=3, max_length=128)
    polygon_coordinates: list[tuple[float, float]] = Field(min_length=4)


class ChallengeCreatedEvent(BaseModel):
    """ChallengeCreatedEvent v1.0.0 matching the JSON Schema contract."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    # Also identifies the challenge.
    event_id: uuid.UUID
    schema_version: Literal["1.0.0"] = "1.0.0"
    occurred_at: AwareDatetime
    user_id: uuid.UUID
    squad_id: uuid.UUID
    title: str
    goal_type: GoalType
    target: float = Field(gt=0)
    starts_at: AwareDatetime
    ends_at: AwareDatetime


class ActivityAcceptedResponse(BaseModel):
    """API response returned after persisting an activity and outbox event."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["accepted"] = "accepted"
    activity_id: uuid.UUID
    event_id: uuid.UUID
    trace_id: str
    correlation_id: str
    occurred_at: AwareDatetime


Name = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=50,
        pattern=r"^[^\x00-\x1f]+$",
    ),
]


class _Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr

    @field_validator("email")
    @classmethod
    def lowercase_email(cls, value: str) -> str:
        """Treat addresses that differ only in case as the same account."""
        return value.lower()


class RegisterRequest(_Credentials):
    """New account details."""

    password: SecretStr = Field(min_length=8, max_length=128)
    display_name: Name


class LoginRequest(_Credentials):
    """Sign-in details."""

    password: SecretStr = Field(max_length=128)


class RefreshRequest(BaseModel):
    """Refresh token to exchange or end."""

    model_config = ConfigDict(extra="forbid")

    refresh_token: str = Field(max_length=200)


class TokenResponse(BaseModel):
    """Tokens for a signed-in user."""

    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int = Field(description="Access token lifetime in seconds.")


class UserResponse(BaseModel):
    """Profile of the signed-in user."""

    id: uuid.UUID
    email: str
    display_name: str


class SquadCreateRequest(BaseModel):
    """New squad details."""

    model_config = ConfigDict(extra="forbid")

    name: Name


class SquadJoinRequest(BaseModel):
    """Invite code shared by a squad member."""

    model_config = ConfigDict(extra="forbid")

    invite_code: str = Field(pattern=r"^[A-Za-z0-9]{1,16}$")


class SquadResponse(BaseModel):
    """Squad as seen by one of its members."""

    id: uuid.UUID
    name: str
    invite_code: str


class SquadMemberResponse(BaseModel):
    """Squad member as seen by the other members; leaves out the email address."""

    user_id: uuid.UUID
    display_name: str


# Lets a challenge count the whole of the day it is created on, in any time zone.
MAX_CHALLENGE_BACKDATING = timedelta(days=1)
MAX_CHALLENGE_LENGTH = timedelta(days=366)


class ChallengeCreateRequest(BaseModel):
    """Goal for a squad to reach together."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    # Client-generated, so that a retry does not create a second challenge.
    challenge_id: UUID4
    title: Name
    goal_type: GoalType
    target: float = Field(gt=0, le=1e9, description="In metres for DISTANCE.")
    starts_at: AwareDatetime
    ends_at: AwareDatetime

    @model_validator(mode="after")
    def check_period(self) -> "ChallengeCreateRequest":
        """Require a period that is not over and has not long begun."""
        now = datetime.now(UTC)
        if self.starts_at < now - MAX_CHALLENGE_BACKDATING:
            raise ValueError("starts_at must not be more than a day ago")
        if self.ends_at <= max(self.starts_at, now):
            raise ValueError("ends_at must be after starts_at and in the future")
        if self.ends_at - now > MAX_CHALLENGE_LENGTH:
            raise ValueError("ends_at must be within a year")
        return self


class ChallengeAcceptedResponse(BaseModel):
    """The challenge was saved and will appear on the scoring service shortly."""

    status: Literal["accepted"] = "accepted"
    challenge_id: uuid.UUID


DeviceTokenString = Annotated[
    str, StringConstraints(min_length=1, max_length=1000, pattern=r"^[\x21-\x7e]+$")
]


class DeviceRequest(BaseModel):
    """Firebase registration token of a phone."""

    model_config = ConfigDict(extra="forbid")

    token: DeviceTokenString


class BuildingFloorsBody(BaseModel):
    """Building, by the middle of its outline, and how many floors it has."""

    model_config = ConfigDict(extra="forbid")

    longitude: float = Field(ge=-180, le=180)
    latitude: float = Field(ge=-90, le=90)
    floors: int = Field(ge=1, le=200)


class MapBox(BaseModel):
    """Part of the map, in degrees."""

    west: float = Field(ge=-180, le=180)
    south: float = Field(ge=-90, le=90)
    east: float = Field(ge=-180, le=180)
    north: float = Field(ge=-90, le=90)


class MemberSquad(BaseModel):
    """Squad that a member belongs to."""

    squad_id: uuid.UUID
    name: str


class MemberUpdatedEvent(BaseModel):
    """MemberUpdatedEvent v1.0.0 matching the JSON Schema contract."""

    model_config = ConfigDict(extra="forbid")

    event_id: uuid.UUID = Field(default_factory=uuid.uuid4)
    schema_version: Literal["1.0.0"] = "1.0.0"
    occurred_at: AwareDatetime
    user_id: uuid.UUID
    squads: list[MemberSquad]
    device_tokens: list[str]
