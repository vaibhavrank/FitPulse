"""Stores an activity together with the event that announces it."""

import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import ActivityParts, ActivityRoute, RawActivity, as_utc
from app.outbox import outbox_event
from app.schemas import (
    ActivityCompletedEvent,
    Climb,
    MeasuredPart,
    RoutePoint,
    TerritoryClaimedEvent,
)


class ActivityConflictError(Exception):
    """The event_id already belongs to a different activity."""


def _is_same_activity(existing: RawActivity, event: ActivityCompletedEvent) -> bool:
    """Return True when a stored activity matches a resubmitted event.

    XP is left out: the server derives it, so a retry sent after a change to the XP
    rules is still the same activity.
    """
    return (
        existing.user_id == event.user_id
        and existing.squad_id == event.squad_id
        and existing.activity_type == event.activity_type.value
        and existing.distance_meters == event.distance_meters
        and existing.duration_seconds == event.duration_seconds
        and as_utc(existing.occurred_at) == event.occurred_at
    )


def store_activity(
    db: Session,
    event: ActivityCompletedEvent,
    *,
    topic: str,
    trace_id: str,
    correlation_id: str,
    route: Sequence[RoutePoint] | None = None,
    pauses: Sequence[float] = (),
    parts: Sequence[MeasuredPart] | None = None,
    climbs: Sequence[Climb] = (),
    claims: Sequence[TerritoryClaimedEvent] = (),
    territories_topic: str = "",
) -> RawActivity:
    """Commit an activity, its route, parts and outbox events in one transaction.

    A repeat of a stored activity returns the original without publishing it again.
    """
    activity = RawActivity(
        id=uuid.uuid4(),
        event_id=event.event_id,
        user_id=event.user_id,
        squad_id=event.squad_id,
        activity_type=event.activity_type.value,
        distance_meters=event.distance_meters,
        duration_seconds=event.duration_seconds,
        xp_earned=event.xp_earned,
        occurred_at=event.occurred_at,
        trace_id=trace_id,
        correlation_id=correlation_id,
    )
    outbox_events = [
        outbox_event(
            event,
            aggregate_id=activity.id,
            aggregate_type="activity",
            event_type="activity.completed",
            topic=topic,
            trace_id=trace_id,
            correlation_id=correlation_id,
        ),
        *(
            outbox_event(
                claim,
                aggregate_id=activity.id,
                aggregate_type="territory",
                event_type="territory.claimed",
                topic=territories_topic,
                trace_id=trace_id,
                correlation_id=correlation_id,
            )
            for claim in claims
        ),
    ]
    # Commit before returning: FastAPI may run yield-dependency teardown after the
    # response is sent, which would acknowledge activities that failed to persist.
    # The unique constraint on event_id also arbitrates between concurrent retries.
    try:
        db.add_all([activity, *outbox_events])
        db.flush()
        if parts is not None:
            db.add(
                ActivityParts(
                    activity_id=activity.id,
                    parts=[part.model_dump(mode="json") for part in parts],
                    climbs=[climb.model_dump(mode="json") for climb in climbs],
                )
            )
        if route is not None:
            db.add(
                ActivityRoute(
                    activity_id=activity.id,
                    points=[list(point) for point in route],
                    pauses=list(pauses),
                )
            )
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(
            select(RawActivity).where(RawActivity.event_id == event.event_id)
        )
        if existing is None:
            raise
        if not _is_same_activity(existing, event):
            raise ActivityConflictError from None
        return existing
    return activity
