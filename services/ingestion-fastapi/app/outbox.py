"""Builds the outbox rows that publish events."""

import uuid
from datetime import UTC, datetime

from app.models import OutboxEvent, OutboxStatus
from app.schemas import (
    ActivityCompletedEvent,
    ChallengeCreatedEvent,
    MemberUpdatedEvent,
    TerritoryClaimedEvent,
)


def outbox_event(
    event: ActivityCompletedEvent
    | TerritoryClaimedEvent
    | ChallengeCreatedEvent
    | MemberUpdatedEvent,
    *,
    aggregate_id: uuid.UUID,
    aggregate_type: str,
    event_type: str,
    topic: str,
    trace_id: str,
    correlation_id: str,
) -> OutboxEvent:
    """Build the outbox row that publishes an event.

    Events are keyed by squad, except for news about a member, which has no one squad.
    """
    key = event.user_id if isinstance(event, MemberUpdatedEvent) else event.squad_id
    return OutboxEvent(
        aggregate_type=aggregate_type,
        aggregate_id=aggregate_id,
        event_type=event_type,
        topic=topic,
        partition_key=str(key),
        payload=event.model_dump(mode="json"),
        headers={
            "trace_id": trace_id,
            "correlation_id": correlation_id,
            "event_id": str(event.event_id),
            "event_type": event_type,
            "schema_version": event.schema_version,
            "occurred_at": event.occurred_at.isoformat(),
            "timestamp": datetime.now(UTC).isoformat(),
        },
        status=OutboxStatus.PENDING.value,
    )
