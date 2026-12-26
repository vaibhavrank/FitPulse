"""Pydantic v2 request, response, and domain event schemas."""

import uuid
from datetime import UTC, datetime
from enum import StrEnum
from typing import Literal

from pydantic import (
    UUID4,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
)


class ActivityType(StrEnum):
    """Supported physical activity categories from the event contract."""

    RUN = "RUN"
    WALK = "WALK"
    CYCLING = "CYCLING"
    HIIT = "HIIT"


class ActivityCompleteRequest(BaseModel):
    """Inbound payload for completing a single physical activity."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    # Client-generated idempotency key: reuse the same value when retrying.
    event_id: UUID4 | None = None
    user_id: uuid.UUID
    squad_id: uuid.UUID
    activity_type: ActivityType
    distance_meters: float = Field(ge=0.0)
    duration_seconds: int = Field(ge=1)
    xp_earned: int = Field(ge=0)
    occurred_at: AwareDatetime

    @field_validator("occurred_at")
    @classmethod
    def normalize_occurred_at_to_utc(cls, value: datetime) -> datetime:
        """Normalize timezone-aware client timestamps to UTC."""
        return value.astimezone(UTC)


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
        event_id: uuid.UUID | None = None,
    ) -> "ActivityCompletedEvent":
        """Build a schema-valid ActivityCompletedEvent from an inbound request."""
        return cls(
            event_id=event_id or uuid.uuid4(),
            occurred_at=request.occurred_at,
            user_id=request.user_id,
            squad_id=request.squad_id,
            activity_type=request.activity_type,
            distance_meters=request.distance_meters,
            duration_seconds=request.duration_seconds,
            xp_earned=request.xp_earned,
        )


class ActivityAcceptedResponse(BaseModel):
    """API response returned after persisting an activity and outbox event."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["accepted"] = "accepted"
    activity_id: uuid.UUID
    event_id: uuid.UUID
    trace_id: str
    correlation_id: str
    occurred_at: AwareDatetime
