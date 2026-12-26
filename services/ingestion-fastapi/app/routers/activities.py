"""Ingestion endpoints for completed physical activities."""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.dependencies import AppSettings, CurrentUserId, DbSession
from app.models import OutboxEvent, OutboxStatus, RawActivity, SquadMember, as_utc
from app.schemas import (
    ActivityAcceptedResponse,
    ActivityCompletedEvent,
    ActivityCompleteRequest,
)
from app.xp import calculate_xp

router = APIRouter(prefix="/api/v1/activities", tags=["activities"])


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


@router.post(
    "/complete",
    response_model=ActivityAcceptedResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def complete_activity(
    payload: ActivityCompleteRequest,
    response: Response,
    user_id: CurrentUserId,
    db: DbSession,
    settings: AppSettings,
    x_trace_id: Annotated[str | None, Header(alias="X-Trace-Id")] = None,
    x_correlation_id: Annotated[
        str | None, Header(alias="X-Correlation-Id")
    ] = None,
) -> ActivityAcceptedResponse:
    """Persist a raw activity and outbox event atomically in one transaction.

    The user comes from the access token and XP from the server's own rules.
    Retries carrying the same client-supplied event_id return the original result
    without storing or publishing the activity again.
    """
    if db.get(SquadMember, (user_id, payload.squad_id)) is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this squad.",
        )

    trace_id = (x_trace_id or "").strip() or str(uuid.uuid4())
    correlation_id = (x_correlation_id or "").strip() or str(uuid.uuid4())
    activity_id = uuid.uuid4()
    event_id = payload.event_id or uuid.uuid4()

    event = ActivityCompletedEvent.from_request(
        payload,
        user_id=user_id,
        xp_earned=calculate_xp(
            payload.activity_type, payload.distance_meters, payload.duration_seconds
        ),
        event_id=event_id,
    )
    event_payload = event.model_dump(mode="json")
    now_iso = datetime.now(UTC).isoformat()

    raw_activity = RawActivity(
        id=activity_id,
        event_id=event_id,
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
    outbox_event = OutboxEvent(
        aggregate_type="activity",
        aggregate_id=activity_id,
        event_type="activity.completed",
        topic=settings.kafka_topic,
        partition_key=str(event.squad_id),
        payload=event_payload,
        headers={
            "trace_id": trace_id,
            "correlation_id": correlation_id,
            "event_id": str(event_id),
            "event_type": "activity.completed",
            "schema_version": event.schema_version,
            "occurred_at": event.occurred_at.isoformat(),
            "timestamp": now_iso,
        },
        status=OutboxStatus.PENDING.value,
    )

    db.add(raw_activity)
    db.add(outbox_event)
    # Commit before returning: FastAPI may run yield-dependency teardown after the
    # response is sent, which would acknowledge activities that failed to persist.
    # The unique constraint on event_id also arbitrates between concurrent retries.
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(
            select(RawActivity).where(RawActivity.event_id == event_id)
        )
        if existing is None:
            raise
        if not _is_same_activity(existing, event):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="event_id was already used for a different activity.",
            ) from None
        activity_id = existing.id
        trace_id = existing.trace_id
        correlation_id = existing.correlation_id

    response.headers["X-Trace-Id"] = trace_id
    response.headers["X-Correlation-Id"] = correlation_id

    return ActivityAcceptedResponse(
        activity_id=activity_id,
        event_id=event_id,
        trace_id=trace_id,
        correlation_id=correlation_id,
        occurred_at=event.occurred_at,
    )
